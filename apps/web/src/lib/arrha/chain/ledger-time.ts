/**
 * Wall-clock time ↔ ledger numbers for hold expiry.
 *
 * The policy enforces expiry by ledger (`valid_until`): a hold can be captured up to and
 * including that ledger. Ledgers close about every 5 s on testnet, but not exactly: when they
 * close slower, a hold sized with 5 s per ledger outlives the time the payer was shown (24 h at
 * 5.8 s a ledger is about 27.8 h). So the ledger count assumes **slow** ledgers: the recent
 * measured close time, never below 5 s, plus a 25 % margin. The hold then ends at or before the
 * time shown, unless the network slows down by more than that margin after approval (a residual
 * risk stated in docs/LIMITATIONS.md; the app also stops capturing at the shown time).
 */
import { HoldError } from "../types.ts";
import { msg } from "../../i18n/translate.ts";

/** Nominal testnet close time; the assumption never goes below it. */
export const NOMINAL_SECONDS_PER_LEDGER = 5;
/** Margin over the measured close time. */
export const SLOW_LEDGER_MARGIN = 1.25;
/** The policy refuses holds longer than 31 days of ledgers (`MAX_HOLD_LEDGERS`). */
export const MAX_HOLD_LEDGERS = 31 * 17_280;
/** Requests can ask for at most 31 days; longer ones are refused, never silently capped. */
export const MAX_HOLD_MS = 31 * 86_400_000;

/** The latest ledger and how fast recent ledgers closed. */
export interface LedgerClock {
  latest: number;
  /** Average close time of recent ledgers, in seconds (measured; may be below 5). */
  secondsPerLedger: number;
}

/** Seconds per ledger to plan with: slow on purpose, so expiry errs early. */
export function plannedSecondsPerLedger(clock: LedgerClock): number {
  const measured = Number.isFinite(clock.secondsPerLedger) ? clock.secondsPerLedger : 0;
  return Math.max(NOMINAL_SECONDS_PER_LEDGER, measured) * SLOW_LEDGER_MARGIN;
}

export interface HoldWindow {
  /** Last ledger the hold can be captured in. */
  validUntil: number;
  /** When that ledger will have closed at the latest (planned pace); never after `expiresAt`. */
  endsBy: Date;
}

/**
 * The hold's `valid_until` for a wall-clock expiry. Rounds down at the planned (slow) pace, so
 * the ledger closes by `expiresAt` even if ledgers are 25 % slower than measured.
 */
export function holdWindow(expiresAt: Date, now: Date, clock: LedgerClock): HoldWindow {
  const ms = expiresAt.getTime() - now.getTime();
  if (ms > MAX_HOLD_MS) throw new HoldError("BAD_STATE", msg("A hold can last at most 31 days"));
  const pace = plannedSecondsPerLedger(clock);
  const ledgers = Math.min(Math.floor(ms / 1000 / pace), MAX_HOLD_LEDGERS);
  if (ledgers < 1) throw new HoldError("EXPIRED", msg("The hold expiry is already past"));
  return {
    validUntil: clock.latest + ledgers,
    endsBy: new Date(now.getTime() + ledgers * pace * 1000),
  };
}

/**
 * When ledger `validUntil` will have closed at the latest, at the planned pace: an upper bound
 * for when captures stop, recomputed from the current ledger.
 */
export function ledgerEndsBy(validUntil: number, clock: LedgerClock, now: Date): Date {
  const left = Math.max(0, validUntil - clock.latest);
  return new Date(now.getTime() + left * plannedSecondsPerLedger(clock) * 1000);
}
