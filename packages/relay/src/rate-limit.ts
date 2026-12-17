/**
 * Fixed-window rate limits and budgets. The store is an interface so the in-memory
 * default can be replaced by Redis, Postgres or similar without touching callers.
 */

/**
 * Proof of one recorded hit. Giving it back ({@link RateLimitStore.undo}) takes the cost
 * out of the window the hit was recorded in, never out of a later one.
 */
export interface HitReceipt {
  readonly key: string;
  /** End of the window the hit was counted in (ms). */
  readonly windowEnd: number;
  readonly cost: number;
}

/** Outcome of one hit: recorded (with a receipt) or refused. */
export type RateLimitResult =
  | { readonly allowed: true; readonly remaining: number; readonly receipt: HitReceipt }
  | { readonly allowed: false; readonly remaining: number; readonly retryAfterMs: number };

/**
 * Storage for fixed-window counters. Implementations must fail closed (refuse) when unsure.
 * A hit has a `cost` (default 1), so the same store also meters budgets such as fee stroops.
 */
export interface RateLimitStore {
  /** Add `cost` to `key` in a window of `windowMs`; recorded only if the total stays within `limit`. */
  hit(
    key: string,
    limit: number,
    windowMs: number,
    now: number,
    cost?: number,
  ): Promise<RateLimitResult>;
  /**
   * Give a recorded hit back (the request failed before spending anything). A no-op if
   * the hit's window has already ended. A key whose count drops to zero is removed.
   */
  undo(receipt: HitReceipt): Promise<void>;
  /** Current total for `key` in its live window (0 if none). Never creates a key. */
  count(key: string, now: number): Promise<number>;
}

interface Bucket {
  count: number;
  readonly resetAt: number;
}

/**
 * Default number of live keys before the in-memory store refuses new keys (bounded memory).
 * Callers put global limits first in {@link hitAll} and give hits back when a request
 * fails, so new keys only appear at the global rate and an attacker cannot fill the table;
 * existing keys keep working even when it is full.
 */
export const DEFAULT_MAX_KEYS = 100_000;

/**
 * In-process store. Resets on restart and is not shared between instances
 * (see docs/LIMITATIONS.md).
 *
 * @example
 * ```ts
 * const limits = new MemoryRateLimitStore();
 * await limits.hit("relay:ip:1.2.3.4", 60, HOUR_MS, Date.now()); // { allowed: true, remaining: 59, receipt }
 * ```
 */
export class MemoryRateLimitStore implements RateLimitStore {
  private readonly buckets = new Map<string, Bucket>();
  private readonly maxKeys: number;

  /**
   * @example
   * ```ts
   * new MemoryRateLimitStore(10_000);
   * ```
   */
  constructor(maxKeys = DEFAULT_MAX_KEYS) {
    this.maxKeys = maxKeys;
  }

  /**
   * @example
   * ```ts
   * const r = await store.hit("k", 2, 1000, now);
   * if (!r.allowed) console.log(`retry in ${String(r.retryAfterMs)} ms`);
   * ```
   */
  hit(
    key: string,
    limit: number,
    windowMs: number,
    now: number,
    cost = 1,
  ): Promise<RateLimitResult> {
    let b = this.buckets.get(key);
    if (b === undefined || b.resetAt <= now) {
      if (b === undefined && this.buckets.size >= this.maxKeys) this.sweep(now);
      // Fail closed when the table is still full of live buckets.
      if (!this.buckets.has(key) && this.buckets.size >= this.maxKeys) {
        return Promise.resolve({ allowed: false, remaining: 0, retryAfterMs: windowMs });
      }
      b = { count: 0, resetAt: now + windowMs };
      this.buckets.set(key, b);
    }
    if (b.count + cost > limit) {
      if (b.count === 0) this.buckets.delete(key);
      return Promise.resolve({
        allowed: false,
        remaining: Math.max(0, limit - b.count),
        retryAfterMs: b.resetAt - now,
      });
    }
    b.count += cost;
    return Promise.resolve({
      allowed: true,
      remaining: limit - b.count,
      receipt: { key, windowEnd: b.resetAt, cost },
    });
  }

  /**
   * @example
   * ```ts
   * const r = await store.hit("faucet:wallet:C…", 1, DAY_MS, now);
   * if (r.allowed) await store.undo(r.receipt);
   * ```
   */
  undo(receipt: HitReceipt): Promise<void> {
    const b = this.buckets.get(receipt.key);
    if (b?.resetAt === receipt.windowEnd) {
      b.count = Math.max(0, b.count - receipt.cost);
      if (b.count === 0) this.buckets.delete(receipt.key);
    }
    return Promise.resolve();
  }

  /**
   * @example
   * ```ts
   * await store.count("relay:fail:1.2.3.4", now); // failures in the current window
   * ```
   */
  count(key: string, now: number): Promise<number> {
    const b = this.buckets.get(key);
    return Promise.resolve(b !== undefined && b.resetAt > now ? b.count : 0);
  }

  /** Number of keys held (live or not yet swept). */
  get size(): number {
    return this.buckets.size;
  }

  private sweep(now: number): void {
    for (const [k, b] of this.buckets) if (b.resetAt <= now) this.buckets.delete(k);
  }
}

/** One limit to apply. */
export interface LimitRule {
  readonly key: string;
  readonly limit: number;
  readonly windowMs: number;
  /** Weight of this hit (default 1). */
  readonly cost?: number;
}

/** Outcome of {@link hitAll}. */
export type HitAllResult<R extends LimitRule> =
  | { readonly ok: true; readonly receipts: readonly HitReceipt[] }
  | { readonly ok: false; readonly rule: R; readonly retryAfterMs: number };

/**
 * Apply several limits as one: either all are counted or none (rolled back). On success
 * returns the receipts to give back if the request later fails; otherwise the first rule
 * that blocked. Put global limits first so a refused request creates no per-client keys.
 *
 * @example
 * ```ts
 * const r = await hitAll(store, [
 *   { key: "relay:global", limit: 120, windowMs: HOUR_MS },
 *   { key: "relay:ip:1.2.3.4", limit: 60, windowMs: HOUR_MS },
 * ], Date.now());
 * if (!r.ok) console.log(r.rule.key);
 * ```
 */
export async function hitAll<R extends LimitRule>(
  store: RateLimitStore,
  rules: readonly R[],
  now: number,
): Promise<HitAllResult<R>> {
  const receipts: HitReceipt[] = [];
  for (const r of rules) {
    const res = await store.hit(r.key, r.limit, r.windowMs, now, r.cost ?? 1);
    if (!res.allowed) {
      await undoAll(store, receipts);
      return { ok: false, rule: r, retryAfterMs: res.retryAfterMs };
    }
    receipts.push(res.receipt);
  }
  return { ok: true, receipts };
}

/**
 * Give back every hit in `receipts` (the request failed before spending anything).
 *
 * @example
 * ```ts
 * await undoAll(store, counted.receipts);
 * ```
 */
export async function undoAll(
  store: RateLimitStore,
  receipts: readonly HitReceipt[],
): Promise<void> {
  for (const r of receipts) await store.undo(r);
}

/** One minute in milliseconds. */
export const MINUTE_MS = 60_000;
/** One hour in milliseconds. */
export const HOUR_MS = 3_600_000;
/** One day in milliseconds. */
export const DAY_MS = 24 * HOUR_MS;
