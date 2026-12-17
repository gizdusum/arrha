/**
 * Fixed-window rate limits. The store is an interface so the in-memory default
 * can be swapped for Redis, Postgres or similar without touching callers.
 */
export interface RateLimitStore {
  /**
   * Count one hit for `key` in a window of `windowMs`. Returns whether the hit
   * is within `limit` (the hit is recorded only when it is).
   */
  hit(key: string, limit: number, windowMs: number, now: number): Promise<RateLimitResult>;
  /** Undo the last recorded hit for `key` (e.g. the request failed before doing anything). */
  undo(key: string, now: number): Promise<void>;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

export class MemoryRateLimitStore implements RateLimitStore {
  private buckets = new Map<string, Bucket>();
  private readonly maxKeys: number;

  constructor(maxKeys = 100_000) {
    this.maxKeys = maxKeys;
  }

  async hit(key: string, limit: number, windowMs: number, now: number): Promise<RateLimitResult> {
    let b = this.buckets.get(key);
    if (!b || b.resetAt <= now) {
      if (this.buckets.size >= this.maxKeys) this.sweep(now);
      // Fail closed when the table is still full of live buckets.
      if (this.buckets.size >= this.maxKeys) return { allowed: false, remaining: 0, retryAfterMs: windowMs };
      b = { count: 0, resetAt: now + windowMs };
      this.buckets.set(key, b);
    }
    if (b.count >= limit) return { allowed: false, remaining: 0, retryAfterMs: b.resetAt - now };
    b.count += 1;
    return { allowed: true, remaining: limit - b.count, retryAfterMs: 0 };
  }

  async undo(key: string, now: number): Promise<void> {
    const b = this.buckets.get(key);
    if (b && b.resetAt > now && b.count > 0) b.count -= 1;
  }

  private sweep(now: number) {
    for (const [k, b] of this.buckets) if (b.resetAt <= now) this.buckets.delete(k);
  }
}

export interface LimitRule {
  key: string;
  limit: number;
  windowMs: number;
}

/**
 * Apply several limits together: either all are counted or none.
 * Returns the first rule that blocked, or null.
 */
export async function hitAll(
  store: RateLimitStore,
  rules: LimitRule[],
  now: number,
): Promise<{ rule: LimitRule; retryAfterMs: number } | null> {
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

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
