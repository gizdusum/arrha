/**
 * An action whose answer was lost on the way (Android test, 24 Dec: airplane mode just after the
 * approval left the phone; the page said "Nothing moved" and the hold was on chain). It may have
 * been sent, so nothing may say that it was not, and nothing may invite a second one until the
 * chain had time to show it.
 */
import { msg } from "../i18n/translate.ts";
import { HoldError } from "./types.ts";

/**
 * The relay builds a transaction within 25 s and it lands within 60 s of that or never
 * (packages/relay/src/sponsor.ts, SUBMIT_WAIT_MS and TX_TIMEOUT_S); the rest is for the read.
 * A chain read after this long that does not show the action proves that it never landed.
 */
export const SETTLE_MS = 100_000;

export const LOST_ANSWER = msg(
  "The answer was lost on the way, so it may have been sent. It may still land within a minute.",
);
/** Under either: what the page does about it, and what the reader should not do. */
export const WAIT_LINE = msg("This page checks again by itself, so wait before you try again.");
export const EARLIER_TRY = msg(
  "An earlier try may have been sent and may still land. Nothing new was sent.",
);

/** The chain's figure is not the one the screen showed when the merchant decided. */
export const HOLD_CHANGED = msg(
  "This hold changed since this page last showed it, so nothing new was sent. Look at it again.",
);

/** True for an action of unknown fate: sent, or maybe sent, and not seen on chain yet. */
export function mayHaveBeenSent(e: unknown): e is HoldError {
  return e instanceof HoldError && e.code === "PENDING";
}

/**
 * Relay outcomes that do not say whether anything was sent: the line or the answer broke on the
 * way here, or between the relay and the network after it signed (packages/relay sponsor.ts).
 */
const NO_ANSWER = new Set(["NETWORK", "BAD_RESPONSE", "NETWORK_UNAVAILABLE", "INTERNAL"]);

/** True for a relay refusal (`RelayRefusal`, by its `reason`) that is no answer at all. */
export function unanswered(e: unknown): boolean {
  return e instanceof Error && "reason" in e && NO_ANSWER.has(String(e.reason));
}

/** Whether a read of the chain at `readAt` is late enough to settle an action lost at `lostAt`. */
export function settledBy(lostAt: number, readAt: number | null): boolean {
  return readAt !== null && readAt - lostAt >= SETTLE_MS;
}
