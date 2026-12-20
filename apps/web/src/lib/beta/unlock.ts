/**
 * One beta code attempt: rate limited per client address, compared in constant time, and on
 * success a signed 30-day pass. Kept apart from the route so the limit can be unit tested.
 */
import { MINUTE_MS, hitAll, undoAll, type RateLimitStore } from "@arrha/relay";
import { PASS_TTL_S, makePass, matchCode, type GateConfig } from "./gate.ts";

/** Tries per client address in one window; a right code gives its try back. */
export const UNLOCK_TRIES = 10;
export const UNLOCK_WINDOW_MS = 10 * MINUTE_MS;

export type UnlockResult =
  | { readonly ok: true; readonly token: string; readonly expS: number; readonly kid: string }
  | { readonly ok: false; readonly status: 401 }
  | { readonly ok: false; readonly status: 429; readonly retryAfterS: number };

export async function tryUnlock(
  code: string,
  deps: { store: RateLimitStore; ip: string; config: GateConfig; nowMs: number },
): Promise<UnlockResult> {
  const counted = await hitAll(
    deps.store,
    [{ key: `beta:unlock:ip:${deps.ip}`, limit: UNLOCK_TRIES, windowMs: UNLOCK_WINDOW_MS }],
    deps.nowMs,
  );
  if (!counted.ok) {
    return { ok: false, status: 429, retryAfterS: Math.ceil(counted.retryAfterMs / 1000) };
  }
  const kid = await matchCode(code, deps.config.hashes);
  if (kid === null) return { ok: false, status: 401 };
  await undoAll(deps.store, counted.receipts);
  const expS = Math.floor(deps.nowMs / 1000) + PASS_TTL_S;
  return { ok: true, token: await makePass(deps.config.secret, "full", kid, expS), expS, kid };
}
