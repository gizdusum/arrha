/**
 * A small in-process cache for the public chain reads: one value per key, a fresh period, a
 * timeout, and one request in flight at a time. A failed read is cached briefly too, so a
 * slow RPC cannot be hammered through the public pages.
 */

export interface CacheOptions {
  /** How long a good value is served without asking the chain again. */
  freshMs: number;
  /** How long a failure is served before trying again. */
  failMs: number;
  /** Give up on a read after this long. */
  timeoutMs: number;
  now?: () => number;
}

interface Entry<T> {
  value: T;
  until: number;
}

export function makeCache<T>(
  read: () => Promise<T>,
  fallback: (reason: string) => T,
  isOk: (v: T) => boolean,
  opts: CacheOptions,
) {
  const now = opts.now ?? Date.now;
  let entry: Entry<T> | null = null;
  let inFlight: Promise<T> | null = null;

  async function load(): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), opts.timeoutMs);
    });
    try {
      return await Promise.race([read(), timeout]);
    } catch (e) {
      return fallback(e instanceof Error && e.message === "timeout" ? "timeout" : "unavailable");
    } finally {
      clearTimeout(timer);
    }
  }

  return async function get(): Promise<T> {
    if (entry && entry.until > now()) return entry.value;
    inFlight ??= load().then((value) => {
      entry = { value, until: now() + (isOk(value) ? opts.freshMs : opts.failMs) };
      inFlight = null;
      return value;
    });
    return inFlight;
  };
}
