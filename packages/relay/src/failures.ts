/**
 * A short-window counter of rejected requests per client, kept apart from the hourly
 * and daily quotas. A rejected request gives its quota back and is counted here instead,
 * so junk (random contracts, bad signatures) cannot spend what real users are allowed;
 * a client that keeps sending junk is refused without network lookups for at most a minute.
 */
import type { RateLimitStore } from "./rate-limit.ts";
import { MINUTE_MS } from "./rate-limit.ts";
import type { DenyReason } from "./errors.ts";

/** Which endpoint a failure counter belongs to. */
export type FailureScope = "relay" | "faucet";

/**
 * Refusals that are the client's doing. Our own trouble (network down, budget used up)
 * still gives the quota back but is not held against the client.
 */
const NOT_CLIENT_FAULT: ReadonlySet<DenyReason> = new Set<DenyReason>([
  "NETWORK_UNAVAILABLE",
  "NETWORK_BUSY",
  "NOT_LANDED",
  "CHAIN_STATE_UNAVAILABLE",
  "FEE_BUDGET_EXHAUSTED",
  "FAUCET_XLM_BUDGET",
  "FAUCET_PRICE_TOO_HIGH",
  "FAUCET_REFILL_FAILED",
  "INTERNAL",
  "FACTORY_UNTRUSTED",
]);

/** Failure counter for one client on one endpoint. */
export interface FailureCounter {
  /** True once the client reached the limit in the current minute. */
  readonly blocked: () => Promise<boolean>;
  /** Count one refusal (if it is the client's doing). */
  readonly record: (reason: DenyReason) => Promise<void>;
}

/**
 * The failure counter for `ip` on `scope`. `perMinute` null: never blocks and counts nothing.
 *
 * @example
 * ```ts
 * const fails = failureCounter(limits, "relay", ip, 30, Date.now());
 * if (await fails.blocked()) return deny("RATE_LIMIT_FAILURES");
 * // … later, when a lookup refuses the request:
 * await fails.record("NOT_ARRHA_WALLET");
 * ```
 */
export function failureCounter(
  limits: RateLimitStore,
  scope: FailureScope,
  ip: string,
  perMinute: number | null,
  now: number,
): FailureCounter {
  if (perMinute === null) {
    return { blocked: () => Promise.resolve(false), record: () => Promise.resolve() };
  }
  const key = `${scope}:fail:${ip}`;
  return {
    blocked: async () => (await limits.count(key, now)) >= perMinute,
    record: async (reason) => {
      if (!NOT_CLIENT_FAULT.has(reason)) await limits.hit(key, perMinute, MINUTE_MS, now);
    },
  };
}
