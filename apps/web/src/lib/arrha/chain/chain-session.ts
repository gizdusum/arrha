/** Confirmation of sent transactions and a cached ledger clock, shared by payer and merchant. */
import { HoldError } from "../types.ts";
import type { BackendReads } from "./backend-deps.ts";
import { ChainError } from "./errors.ts";
import type { LedgerClock } from "./ledger-time.ts";
import type { RelayResult } from "./relay-client.ts";

/** How long a measured ledger pace is reused for display. */
const CLOCK_TTL_MS = 30_000;

export class ChainSession {
  private readonly reads: BackendReads;
  private readonly now: () => Date;
  private cache: { at: number; clock: LedgerClock } | null = null;

  constructor(reads: BackendReads, now: () => Date) {
    this.reads = reads;
    this.now = now;
  }

  /**
   * Waits for a sent transaction. A relay `SUCCESS` is already confirmed; anything else is
   * polled. Unknown fate becomes `PENDING`, never a silent success; a failure is thrown.
   */
  async confirm(hash: string, status?: RelayResult["status"]): Promise<void> {
    if (status === "SUCCESS") return;
    try {
      await this.reads.confirmTransaction(hash);
    } catch (e) {
      if (e instanceof ChainError && e.code === "NOT_CONFIRMED") {
        throw new HoldError("PENDING", e.message, hash);
      }
      throw e;
    }
  }

  /** The ledger clock; `fresh` skips the cache (before a decision, not for display). */
  async clock(fresh = false): Promise<LedgerClock> {
    const at = this.now().getTime();
    if (!fresh && this.cache && at - this.cache.at < CLOCK_TTL_MS) return this.cache.clock;
    const clock = await this.reads.ledgerClock();
    this.cache = { at, clock };
    return clock;
  }
}
