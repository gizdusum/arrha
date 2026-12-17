/**
 * In-process limits, on top of nginx `limit_req`: attempts per client IP in a sliding window, and
 * attempts from everyone per hour. Memory stays bounded: at most `maxKeys` IPs are tracked.
 */
export interface Limits {
  ipLimit: number;
  ipWindowMs: number;
  globalHourly: number;
  maxKeys?: number;
}

const HOUR = 3_600_000;

export class RateLimiter {
  private readonly perIp = new Map<string, number[]>();
  private global: number[] = [];

  private readonly l: Limits;

  constructor(limits: Limits) {
    this.l = limits;
  }

  /** Records an attempt and says whether it may go ahead. */
  take(ip: string, now: number): "ok" | "ip" | "global" {
    this.global = this.global.filter((t) => now - t < HOUR);
    const mine = (this.perIp.get(ip) ?? []).filter((t) => now - t < this.l.ipWindowMs);
    if (mine.length >= this.l.ipLimit) {
      this.perIp.set(ip, mine);
      return "ip";
    }
    if (this.global.length >= this.l.globalHourly) return "global";
    mine.push(now);
    this.global.push(now);
    this.perIp.delete(ip); // re-insert: Map order is then least recently used first
    this.perIp.set(ip, mine);
    this.evict();
    return "ok";
  }

  /** Drops the least recently used IPs beyond `maxKeys`. */
  private evict(): void {
    const max = this.l.maxKeys ?? 10_000;
    for (const ip of this.perIp.keys()) {
      if (this.perIp.size <= max) break;
      this.perIp.delete(ip);
    }
  }

  get trackedIps(): number {
    return this.perIp.size;
  }
}
