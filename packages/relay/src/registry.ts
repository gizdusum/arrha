/**
 * Which wallets this relay deployed. The faucet serves only those, so free test USDC
 * cannot be farmed with wallets deployed elsewhere.
 */

/** Record of wallets the relay deployed. Replace the in-memory default to persist it. */
export interface WalletRegistry {
  /** Record a confirmed deployment. False if it could not be recorded (e.g. full). */
  add(account: string): Promise<boolean>;
  /** Whether the relay deployed `account`. */
  has(account: string): Promise<boolean>;
}

/**
 * Largest number of wallets the in-memory registry holds. Deployments are capped per
 * hour (default 20), so this is years of use; past it, new wallets are reported as not
 * recorded rather than silently dropped.
 */
export const DEFAULT_MAX_WALLETS = 500_000;

/**
 * In-process registry. Lost on restart and not shared between instances
 * (see docs/LIMITATIONS.md).
 *
 * @example
 * ```ts
 * const registry = new MemoryWalletRegistry();
 * await registry.add("C…"); // true
 * await registry.has("C…"); // true
 * ```
 */
export class MemoryWalletRegistry implements WalletRegistry {
  private readonly wallets = new Set<string>();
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
}
