/**
 * Running user actions (approve, capture, release, send) so that no failure is ever dropped.
 * Pure TypeScript, no React, so it can be unit tested with the node test runner.
 */
import { isNetworkTrouble } from "../passkey/network-trouble.ts";
import { STALE_WALLET_LINE, isStaleWalletError } from "../passkey/stale-wallet.ts";
import { HoldError } from "./types.ts";
import { msg } from "../i18n/translate.ts";

/** Outcome of an action. Never a rejected promise: the caller always gets one of these. */
export type ActionOutcome<T> = { ok: true; value: T } | { ok: false; error: string };

export const UNANSWERED = msg("The test network did not answer. Try again in a moment.");
const FALLBACK = msg("Something went wrong. Nothing was changed; please try again.");

/** The message to show a person for any thrown value. Never empty, never "[object Object]". */
export function errorText(e: unknown): string {
  if (isStaleWalletError(e)) return STALE_WALLET_LINE;
  if (e instanceof HoldError) return e.message;
  // The browser's own words for a dead line ("Failed to fetch") are English in every language.
  if (e instanceof Error && isNetworkTrouble(e)) return UNANSWERED;
  if (e instanceof Error && e.message.trim() !== "") return withoutReason(e);
  if (typeof e === "string" && e.trim() !== "") return e;
  return FALLBACK;
}

/**
 * A relay refusal carries its stable reason in brackets ("No such hold. (HOLD_NOT_FOUND)") for
 * logs and the retry rule; people get the message without it.
 */
function withoutReason(e: Error): string {
  const reason = "reason" in e ? (e as { reason: unknown }).reason : undefined;
  if (typeof reason !== "string") return e.message;
  const plain = e.message.replace(` (${reason})`, "").trim();
  return plain === "" ? e.message : plain;
}

/** Runs `fn` and turns a throw or rejection into `{ ok: false, error }`. */
export async function runAction<T>(fn: () => Promise<T> | T): Promise<ActionOutcome<T>> {
  try {
    return { ok: true, value: await fn() };
  } catch (e) {
    return { ok: false, error: errorText(e) };
  }
}
