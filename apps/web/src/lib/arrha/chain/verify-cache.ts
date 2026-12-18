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
 * - Some changes leave the hold itself untouched (a change to the account's rules, say), so a
 *   stored result is also dropped after {@link VERIFY_MAX_AGE_MS}.
 * - Near its end a hold is checked on every read ({@link mayReuseCheck}): `verifyHold` refuses a
 *   hold with too few ledgers left (`HOLD_EXPIRES_TOO_SOON`), and the ledger count moves on
 *   while the hold itself stays the same.
 * - Checks of one hold can overlap (a poll and the row's own read). Each check takes a number
 *   when it starts ({@link VerificationCache.begin}); a pass is kept only if no later check of
 *   that hold started, so a slow pass cannot land over a newer failure.
 * - The cache lives in memory only: reloading the page checks every hold again.
 *
 * A capture never reads this cache: it always runs `verifyHold` first (`merchant-ops.ts`).
 */
import { DEFAULT_MIN_LEDGERS_LEFT } from "@arrha/sdk";
import type { HoldVerification } from "../types.ts";
import type { ChainHold, ChainHoldStatus } from "./reader.ts";

/** Longest a passed check is reused while the hold looks unchanged. */
export const VERIFY_MAX_AGE_MS = 120_000;

/**
 * Ledgers left below which a hold is checked on every read: the SDK's own margin
 * (`minLedgersLeft`, a hold with no more than that left is refused) plus about 2.5 minutes at
 * 5 s a ledger, more than {@link VERIFY_MAX_AGE_MS}.
 */
export const RECHECK_NEAR_END_LEDGERS = DEFAULT_MIN_LEDGERS_LEFT + 30;

/** Whether a passed check of this hold may be reused at ledger `latest`. */
export function mayReuseCheck(hold: ChainHold, latest: number): boolean {
  return hold.valid_until - latest > RECHECK_NEAR_END_LEDGERS;
}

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
  /** The number of the latest check started for each hold. */
  private readonly started = new Map<string, number>();
  private next = 0;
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

  /** Call when a check of the hold starts; pass the number to {@link put}. */
  begin(holdId: string): number {
    const n = ++this.next;
    this.started.set(holdId, n);
    return n;
  }

  /**
   * Keeps a passed check, unless a later check of the hold started after `check` began. Any
   * other result drops what was kept for the hold, whenever it arrives.
   */
  put(holdId: string, stateKey: string, result: HoldVerification, check: number): void {
    if (result.state !== "verified") {
      this.entries.delete(holdId);
      return;
    }
    if (this.started.get(holdId) !== check) return;
    this.entries.set(holdId, { stateKey, at: this.now(), result });
  }

  /**
   * Drops the hold's result, and any pass still on its way, for example right before a capture
   * or release changes the hold.
   */
  forget(holdId: string): void {
    this.entries.delete(holdId);
    this.started.set(holdId, ++this.next);
  }
}
