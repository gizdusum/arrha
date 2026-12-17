/**
 * Running user actions (approve, capture, release, send) so that no failure is ever dropped.
 * Pure TypeScript, no React, so it can be unit tested with the node test runner.
 */
import { HoldError } from "./types.ts";

/** Outcome of an action. Never a rejected promise: the caller always gets one of these. */
export type ActionOutcome<T> = { ok: true; value: T } | { ok: false; error: string };

const FALLBACK = "Something went wrong. Nothing was changed; please try again.";

/** The message to show a person for any thrown value. Never empty, never "[object Object]". */
export function errorText(e: unknown): string {
  if (e instanceof HoldError) return e.message;
  if (e instanceof Error && e.message.trim() !== "") return e.message;
  if (typeof e === "string" && e.trim() !== "") return e;
  return FALLBACK;
}

/** Runs `fn` and turns a throw or rejection into `{ ok: false, error }`. */
export async function runAction<T>(fn: () => Promise<T> | T): Promise<ActionOutcome<T>> {
  try {
    return { ok: true, value: await fn() };
  } catch (e) {
    return { ok: false, error: errorText(e) };
  }
}
