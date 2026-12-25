/**
 * Which wallets this relay deployed. The faucet serves only those, so free test USDC
 * cannot be farmed with wallets deployed elsewhere.
 *
 * A deployment is recorded in two steps: `claim` when the relay is about to submit it
 * (pending, and in flight until its time bound), then `add` once the wallet is known to
 * exist. A pending deployment whose confirmation the relay missed is still the relay's own:
 * `add` it as soon as the factory vouches for the wallet (`sentByRelay`).
 */

/** Result of {@link WalletRegistry.claim}. */
export type DeployClaim =
  /** The caller may submit the deployment now. */
  | { readonly kind: "claimed" }
  /** The relay already submitted this deployment and it may still land. */
  | { readonly kind: "inFlight"; readonly hash: string | null }
  /** No room to record it: refuse rather than deploy a wallet the faucet would not know. */
  | { readonly kind: "full" };

/** Record of wallets the relay deployed. Replace the in-memory default to persist it. */
export interface WalletRegistry {
  /** Record a deployed wallet (and drop its pending record). False if it could not be recorded (e.g. full). */
  add(account: string): Promise<boolean>;
  /** Whether the relay deployed `account` and the deployment is known to have landed. */
  has(account: string): Promise<boolean>;
  /**
   * Claim a deployment before submitting it: in flight until `until` (ms). Refused while an
   * earlier submission for the same address may still land.
   */
  claim(account: string, now: number, until: number): Promise<DeployClaim>;
  /** Remember the claimed deployment's transaction and its time bound (ms). */
  submitted(account: string, hash: string, until: number): Promise<void>;
  /** The claimed deployment did not and will not land (rejected or failed): forget it. */
  release(account: string): Promise<void>;
  /**
   * The claimed deployment is not on its way any more, but whether the wallet exists could not be
   * read: keep the record and let the next try claim it at once.
   */
  settled(account: string): Promise<void>;
  /** Whether the relay submitted a deployment for `account` (landed or not). */
  sentByRelay(account: string): Promise<boolean>;
}

/**
 * Largest number of wallets (and, separately, pending deployments) the in-memory registry
 * holds. Deployments are capped per hour (default 20), so this is years of use; past it,
 * new wallets are reported as not recorded rather than silently dropped.
 */
export const DEFAULT_MAX_WALLETS = 500_000;

interface Pending {
  until: number;
  hash: string | null;
}

/**
 * In-process registry. Lost on restart and not shared between instances
 * (see docs/LIMITATIONS.md).
 *
 * @example
 * ```ts
 * const registry = new MemoryWalletRegistry();
 * await registry.claim("C…", Date.now(), Date.now() + 60_000); // { kind: "claimed" }
 * await registry.add("C…"); // true
 * await registry.has("C…"); // true
 * ```
 */
export class MemoryWalletRegistry implements WalletRegistry {
  private readonly wallets = new Set<string>();
  private readonly pending = new Map<string, Pending>();
  private readonly max: number;

  /**
   * @example
   * ```ts
   * new MemoryWalletRegistry(1_000);
   * ```
   */
  constructor(max = DEFAULT_MAX_WALLETS) {
    this.max = max;
  }

  /**
   * @example
   * ```ts
   * if (!(await registry.add(account))) console.warn("wallet not recorded");
   * ```
   */
  add(account: string): Promise<boolean> {
    if (!this.wallets.has(account) && this.wallets.size >= this.max) return Promise.resolve(false);
    this.wallets.add(account);
    this.pending.delete(account);
    return Promise.resolve(true);
  }

  /**
   * @example
   * ```ts
   * await registry.has("C…"); // false unless the relay deployed it
   * ```
   */
  has(account: string): Promise<boolean> {
    return Promise.resolve(this.wallets.has(account));
  }

  /**
   * @example
   * ```ts
   * const c = await registry.claim(account, now, now + 60_000);
   * if (c.kind === "inFlight") return c.hash; // the earlier submission
   * ```
   */
  claim(account: string, now: number, until: number): Promise<DeployClaim> {
    const p = this.pending.get(account);
    if (p !== undefined && p.until > now)
      return Promise.resolve({ kind: "inFlight", hash: p.hash });
    if (p === undefined && this.pending.size >= this.max) return Promise.resolve({ kind: "full" });
    this.pending.set(account, { until, hash: null });
    return Promise.resolve({ kind: "claimed" });
  }

  /**
   * @example
   * ```ts
   * await registry.submitted(account, sent.hash, Date.now() + 60_000);
   * ```
   */
  submitted(account: string, hash: string, until: number): Promise<void> {
    const p = this.pending.get(account);
    if (p !== undefined) {
      p.hash = hash;
      p.until = Math.max(p.until, until);
    }
    return Promise.resolve();
  }

  /**
   * @example
   * ```ts
   * await registry.release(account); // the submission was rejected
   * ```
   */
  release(account: string): Promise<void> {
    this.pending.delete(account);
    return Promise.resolve();
  }

  /**
   * @example
   * ```ts
   * await registry.settled(account); // still sentByRelay, no longer in flight
   * ```
   */
  settled(account: string): Promise<void> {
    const p = this.pending.get(account);
    if (p !== undefined) p.until = 0;
    return Promise.resolve();
  }

  /**
   * @example
   * ```ts
   * if (await registry.sentByRelay(account)) await registry.add(account);
   * ```
   */
  sentByRelay(account: string): Promise<boolean> {
    return Promise.resolve(this.wallets.has(account) || this.pending.has(account));
  }

  /** Pending deployments held (for tests and monitoring). */
  get pendingCount(): number {
    return this.pending.size;
  }
}
