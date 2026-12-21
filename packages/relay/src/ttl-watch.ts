/**
 * TTL watch: does every contract entry the live app needs outlive the next two weeks?
 *
 * On 22 Dec 2026 the arrha-policy instance and code had 6 days left: when they are archived,
 * every hold, capture and send fails. Nothing warned. `pnpm check:fees` now reads the TTL of
 * each global entry (instances and wasm code of the policy, factory, WebAuthn verifier and
 * USDC contract, and the wallet code) and judges it here. Pure, so the node test runner can
 * check it.
 */

/** Ledgers in one day at a 5-second close time. */
export const LEDGERS_PER_DAY = 17_280;

/** Warn when an entry has fewer days left than this. */
export const TTL_WARN_DAYS = 14;

export interface TtlLine {
  readonly name: string;
  /** Last ledger the entry is live in; null when the entry is missing (archived). */
  readonly liveUntil: number | null;
  readonly daysLeft: number;
  readonly ok: boolean;
}

/**
 * Judges each entry's remaining TTL from the latest ledger.
 *
 * @example
 * ```ts
 * ttlWatch([{ name: "policy code", liveUntil: 6_476_554 }], 6_373_589);
 * // [{ name: "policy code", liveUntil: 6476554, daysLeft: 5.96, ok: false }]
 * ```
 */
export function ttlWatch(
  entries: readonly { name: string; liveUntil: number | null }[],
  latestLedger: number,
  warnDays: number = TTL_WARN_DAYS,
): TtlLine[] {
  return entries.map(({ name, liveUntil }) => {
    const daysLeft =
      liveUntil === null ? 0 : Math.max(0, (liveUntil - latestLedger) / LEDGERS_PER_DAY);
    return { name, liveUntil, daysLeft, ok: liveUntil !== null && daysLeft >= warnDays };
  });
}

/** One plain line per entry, for the script's output and the smoke test's warning. */
export function ttlText(line: TtlLine, warnDays: number = TTL_WARN_DAYS): string {
  if (line.liveUntil === null) {
    return `ttl: ${line.name}: MISSING (archived?): restore it before anything else`;
  }
  const left = `${line.daysLeft.toFixed(1)} days left`;
  return line.ok
    ? `ttl: ${line.name}: ${left} ok`
    : `ttl: ${line.name}: ${left}, UNDER ${String(warnDays)} days: extend it now (pnpm --filter @arrha/relay ttl:extend)`;
}
