/**
 * What a guest pass may spend on the relay and faucet: a budget per request link, shared by
 * everyone who opened that link and counted in the relay's rate-limit store. A link pasted
 * in a group chat then costs at most this budget, not 48 hours of open APIs. The relay's own
 * per-address and per-wallet limits still apply on top.
 */
import { hitAll, type RateLimitStore } from "@arrha/relay";
import { GUEST_TTL_MAX_S, type Pass } from "./gate.ts";

/**
 * Enough for one guest's approval flow with retries: deploy the wallet, the faucet's test
 * USDC, approve the hold, a decline or a send, and a few failed attempts.
 */
export const GUEST_BUDGET = { relay: 30, faucet: 2 } as const;
export type GuestApi = keyof typeof GUEST_BUDGET;

export type BudgetResult =
  { readonly ok: true } | { readonly ok: false; readonly retryAfterS: number };

/** Spends one call of a guest pass's budget for `api`; full passes are not counted here. */
export async function spendGuestBudget(
  store: RateLimitStore,
  pass: Pass,
  api: GuestApi,
  nowMs: number,
): Promise<BudgetResult> {
  if (pass.scope !== "guest" || pass.requestId === null) return { ok: true };
  const res = await hitAll(
    store,
    [
      {
        key: `beta:guest:${pass.kid}:${pass.requestId}:${api}`,
        limit: GUEST_BUDGET[api],
        windowMs: GUEST_TTL_MAX_S * 1000,
      },
    ],
    nowMs,
  );
  return res.ok ? { ok: true } : { ok: false, retryAfterS: Math.ceil(res.retryAfterMs / 1000) };
}
