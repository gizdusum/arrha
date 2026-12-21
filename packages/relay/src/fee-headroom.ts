/**
 * Fee headroom: is each sponsored action's simulated fee far enough under its ceiling?
 *
 * On 22 Dec 2026 the 21 Dec contracts made wallet creation cost more than its ceiling, and the
 * live app refused every new wallet (`FEE_OVER_CEILING`). `scripts/testnet-e2e/fee-headroom.ts`
 * (`pnpm check:fees`) simulates the actions on testnet and judges them here, so a ceiling that
 * is getting tight shows up before users hit it. Pure, so the node test runner can check it.
 */

/** The actions the check measures, by the relay's own action names. */
export type MeasuredAction = "createWallet" | "addHold" | "capture" | "execute" | "release";

/** Warn once a fee uses more than this share of its ceiling. */
export const HEADROOM_SHARE = 0.6;

export interface HeadroomLine {
  readonly action: MeasuredAction;
  /** The fee the sponsor would offer: simulated resource fee plus the 100-stroop bid. */
  readonly fee: number;
  readonly ceiling: number;
  /** fee / ceiling, rounded to whole percent. */
  readonly percent: number;
  readonly ok: boolean;
}

/**
 * Judges each measured fee against its ceiling.
 *
 * @example
 * ```ts
 * headroom({ capture: 2_000_412 }, { capture: 2_500_000 });
 * // [{ action: "capture", fee: 2000412, ceiling: 2500000, percent: 80, ok: false }]
 * ```
 */
export function headroom(
  fees: Partial<Record<MeasuredAction, number>>,
  ceilings: Record<MeasuredAction, number>,
  share: number = HEADROOM_SHARE,
): HeadroomLine[] {
  return (Object.entries(fees) as [MeasuredAction, number][]).map(([action, fee]) => {
    const ceiling = ceilings[action];
    return {
      action,
      fee,
      ceiling,
      percent: Math.round((fee / ceiling) * 100),
      ok: fee <= ceiling * share,
    };
  });
}

/** One plain line per action, for the script's output and the smoke test's warning. */
export function headroomText(line: HeadroomLine, share: number = HEADROOM_SHARE): string {
  const xlm = (stroops: number) => (stroops / 10_000_000).toFixed(3);
  const verdict = line.ok
    ? "ok"
    : `OVER ${String(Math.round(share * 100))} %: raise its ceiling before users hit it`;
  return `${line.action}: ${xlm(line.fee)} XLM of ${xlm(line.ceiling)} XLM (${String(line.percent)} %) ${verdict}`;
}
