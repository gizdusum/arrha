/**
 * Reuse of a passed merchant-side hold check (audit C-05), so the desk's 15 s poll does not
 * run `verifyHold` against the RPC again while nothing about the hold has changed.
 *
 * Fail-closed by construction:
 * - Only a "verified" result is ever stored. A failed or unknown check is never kept, so the
 *   next read checks again, and nothing in the cache can turn it into "verified".
 * - A stored result counts only for the exact hold state it was made for: amount, captured,
 *   released, end ledger, merchant, status at the latest ledger and the request's amount. A
 *   capture, a release or the expiry changes that state, so the hold is checked again.
 * - Some changes leave the hold itself untouched (the payer turning the guard off, say), so a
 *   stored result is also dropped after {@link VERIFY_MAX_AGE_MS}.
 * - The cache lives in memory only: reloading the page checks every hold again.
 *
 * A capture never reads this cache: it always runs `verifyHold` first (`merchant-ops.ts`).
 */
import type { HoldVerification } from "../types.ts";
import type { ChainHold, ChainHoldStatus } from "./reader.ts";

/** Longest a passed check is reused while the hold looks unchanged. */
export const VERIFY_MAX_AGE_MS = 120_000;

/** Everything about a hold that a passed check depends on, as one string. */
export function holdStateKey(
  hold: ChainHold,
  status: ChainHoldStatus,
  requestAmount: bigint | null,
): string {
  return [
    hold.rule_id,
    hold.merchant,
    hold.token,
    hold.authorized,
    hold.captured,
    hold.released ? "released" : "open",
    hold.valid_until,
    status,
    requestAmount ?? "-",
  ].join("|");
}

interface Entry {
  stateKey: string;
  at: number;
  result: Extract<HoldVerification, { state: "verified" }>;
}

export class VerificationCache {
  private readonly entries = new Map<string, Entry>();
  private readonly now: () => number;
  private readonly maxAgeMs: number;

  constructor(now: () => number, maxAgeMs = VERIFY_MAX_AGE_MS) {
    this.now = now;
    this.maxAgeMs = maxAgeMs;
  }

  /** The passed check for this hold in this exact state, or null: then check the chain. */
  get(holdId: string, stateKey: string): HoldVerification | null {
    const e = this.entries.get(holdId);
    if (!e) return null;
    if (e.stateKey !== stateKey || this.now() - e.at >= this.maxAgeMs) {
      this.entries.delete(holdId);
      return null;
    }
    return e.result;
  }

  /** Keeps a passed check; any other result drops what was kept for the hold. */
  put(holdId: string, stateKey: string, result: HoldVerification): void {
    if (result.state === "verified") {
      this.entries.set(holdId, { stateKey, at: this.now(), result });
    } else {
      this.entries.delete(holdId);
    }
  }

  /** Drops the hold's result, for example right before a capture or release changes it. */
  forget(holdId: string): void {
    this.entries.delete(holdId);
  }
}
