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

/**
 * How long a release is tried before the desk is asked to press again. The rest can only go back
 * once, so a release is safe to repeat, unlike a charge, which never is.
 */
export const RELEASE_WITHIN_MS = 25_000;
export const RELEASE_AGAIN = msg("The test network has not confirmed the release yet.");
export const RELEASE_AGAIN_NEXT = msg(
  "You can release it again now. That is safe: the rest can only go back once.",
);

const charged = new WeakMap<Error, string | null>();

/**
 * Marks an error of a final charge as one of its release: the charge itself is on chain. Without
 * the mark, a rise of the hold's charged figure may be somebody else's charge. `hash`: the
 * charge's own transaction, when known.
 */
export function afterCharge(e: unknown, hash: string | null = null): unknown {
  if (e instanceof Error) charged.set(e, hash);
  return e;
}
/** The transaction of the charge that was done before `e`; null when it is not known. */
export const chargeHash = (e: unknown): string | null =>
  e instanceof Error ? (charged.get(e) ?? null) : null;
export const chargeWasDone = (e: unknown): boolean => e instanceof Error && charged.has(e);

/** True for an action of unknown fate: sent, or maybe sent, and not seen on chain yet. */
export function mayHaveBeenSent(e: unknown): e is HoldError {
  return e instanceof HoldError && e.code === "PENDING";
}

/**
 * Relay outcomes that do not say whether anything was sent: the line or the answer broke on the
 * way here. When the relay itself gets no answer to a send, it says PENDING with the hash; its
 * NETWORK_UNAVAILABLE always comes before anything is signed (packages/relay sponsor.ts).
 */
const NO_ANSWER = new Set(["NETWORK", "BAD_RESPONSE", "INTERNAL"]);
/** Relay refusals of the moment: certainly nothing was sent, or what was sent can never land. */
const NOT_SENT = new Set([
  "NETWORK_UNAVAILABLE",
  "NETWORK_BUSY",
  "CHAIN_STATE_UNAVAILABLE",
  "NOT_LANDED",
]);

const reasonOf = (e: unknown): string | null =>
  e instanceof Error && "reason" in e ? String(e.reason) : null;

/** True for a relay refusal after which the same action may simply be tried again. */
export function notSent(e: unknown): boolean {
  return NOT_SENT.has(reasonOf(e) ?? "");
}

/** True for a relay refusal (`RelayRefusal`, by its `reason`) that is no answer at all. */
export function unanswered(e: unknown): boolean {
  return NO_ANSWER.has(reasonOf(e) ?? "");
}

/** Whether a read of the chain at `readAt` is late enough to settle an action lost at `lostAt`. */
export function settledBy(lostAt: number, readAt: number | null): boolean {
  return readAt !== null && readAt - lostAt >= SETTLE_MS;
}
