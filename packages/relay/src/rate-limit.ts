/**
 * Fixed-window rate limits. The store is an interface so the in-memory default
 * can be replaced by Redis, Postgres or similar without touching callers.
 */

/** Outcome of one counted hit. */
export interface RateLimitResult {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly retryAfterMs: number;
}

/** Storage for fixed-window counters. Implementations must fail closed (refuse) when unsure. */
export interface RateLimitStore {
  /** Count one hit for `key` in a window of `windowMs`; the hit is recorded only if it is within `limit`. */
  hit(key: string, limit: number, windowMs: number, now: number): Promise<RateLimitResult>;
  /** Undo the last recorded hit for `key` (the request was refused or failed before doing anything). */
  undo(key: string, now: number): Promise<void>;
}

interface Bucket {
  count: number;
  readonly resetAt: number;
}

/** Default number of live keys before the in-memory store starts refusing (bounded memory). */
export const DEFAULT_MAX_KEYS = 100_000;

/**
 * In-process store. Resets on restart and is not shared between instances
 * (see docs/LIMITATIONS.md).
 *
 * @example
 * ```ts
 * const limits = new MemoryRateLimitStore();
 * await limits.hit("relay:ip:1.2.3.4", 60, HOUR_MS, Date.now()); // { allowed: true, remaining: 59, … }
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
  hit(key: string, limit: number, windowMs: number, now: number): Promise<RateLimitResult> {
    let b = this.buckets.get(key);
    if (b === undefined || b.resetAt <= now) {
      if (this.buckets.size >= this.maxKeys) this.sweep(now);
      // Fail closed when the table is still full of live buckets.
      if (this.buckets.size >= this.maxKeys) {
        return Promise.resolve({ allowed: false, remaining: 0, retryAfterMs: windowMs });
      }
      b = { count: 0, resetAt: now + windowMs };
      this.buckets.set(key, b);
    }
    if (b.count >= limit)
      return Promise.resolve({ allowed: false, remaining: 0, retryAfterMs: b.resetAt - now });
    b.count += 1;
    return Promise.resolve({ allowed: true, remaining: limit - b.count, retryAfterMs: 0 });
  }

  /**
   * @example
   * ```ts
   * await store.undo("faucet:wallet:C…", now);
   * ```
   */
  undo(key: string, now: number): Promise<void> {
    const b = this.buckets.get(key);
    if (b !== undefined && b.resetAt > now && b.count > 0) b.count -= 1;
    return Promise.resolve();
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
}

/**
 * Apply several limits as one: either all are counted or none (rolled back).
 * Returns the first rule that blocked, or null when every limit had room.
 *
 * @example
 * ```ts
 * const blocked = await hitAll(store, [
 *   { key: "relay:ip:1.2.3.4", limit: 60, windowMs: HOUR_MS },
 *   { key: "relay:wallet:C…", limit: 30, windowMs: HOUR_MS },
 * ], Date.now());
 * if (blocked) console.log(blocked.rule.key);
 * ```
 */
export async function hitAll(
  store: RateLimitStore,
  rules: readonly LimitRule[],
  now: number,
): Promise<{ readonly rule: LimitRule; readonly retryAfterMs: number } | null> {
  const done: LimitRule[] = [];
  for (const r of rules) {
    const res = await store.hit(r.key, r.limit, r.windowMs, now);
    if (!res.allowed) {
      for (const d of done) await store.undo(d.key, now);
      return { rule: r, retryAfterMs: res.retryAfterMs };
    }
    done.push(r);
  }
  return null;
}

/**
 * Undo one counted hit for each rule (the request failed after counting).
 *
 * @example
 * ```ts
 * await undoAll(store, rules, now);
 * ```
 */
export async function undoAll(
  store: RateLimitStore,
  rules: readonly LimitRule[],
  now: number,
): Promise<void> {
  for (const r of rules) await store.undo(r.key, now);
}

/** One hour in milliseconds. */
export const HOUR_MS = 3_600_000;
/** One day in milliseconds. */
export const DAY_MS = 24 * HOUR_MS;
