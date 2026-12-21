/**
 * The hold bar's maths and words: free, held, captured and released funds as segments of one bar.
 * Pure TypeScript for unit tests; `HoldBar` (hold-bar.tsx) renders it. docs/brand.md, "HoldBar".
 *
 * Two uses share the model:
 * - wallet balances: `free` and `held` (captured and released are 0 or left out);
 * - a single hold: `held`, `captured` and `released` out of the authorized amount.
 */
import { formatMoney } from "../../lib/arrha/amount.ts";
import type { Amount } from "../../lib/arrha/types.ts";

export type SegmentKind = "free" | "held" | "captured" | "released";

export interface HoldBarInput {
  free?: Amount | undefined;
  held?: Amount | undefined;
  captured?: Amount | undefined;
  released?: Amount | undefined;
}

export interface Segment {
  kind: SegmentKind;
  amount: Amount;
  /** Share of the bar in percent (0 to 100), after the minimum width rule. */
  percent: number;
  /** Where the segment starts, in percent from the left. */
  offset: number;
  label: string;
}

/** Order on the bar, left to right: what the payer can use, then what is reserved, then outcomes. */
const ORDER: SegmentKind[] = ["free", "held", "captured", "released"];

export const SEGMENT_LABEL: Record<SegmentKind, string> = {
  free: "Free",
  held: "Held",
  captured: "Charged",
  released: "Released",
};

/** A non-zero segment never renders thinner than this, so a small hold stays visible. */
export const MIN_PERCENT = 3;

/**
 * Segments with a non-zero amount, sized by share. Tiny segments are raised to MIN_PERCENT and the
 * extra is taken from the largest segment, so the bar always sums to 100.
 */
export function holdBarSegments(input: HoldBarInput): Segment[] {
  const present = ORDER.map((kind) => ({ kind, amount: input[kind] ?? 0n })).filter(
    (s) => s.amount > 0n,
  );
  const total = present.reduce((sum, s) => sum + s.amount, 0n);
  if (total === 0n) return [];
  // Basis points keep bigint maths exact before turning into a percent.
  const raw = present.map((s) => Number((s.amount * 10_000n) / total) / 100);
  const boosted = raw.map((p) => Math.max(p, MIN_PERCENT));
  const extra = boosted.reduce((a, b) => a + b, 0) - 100;
  const largest = boosted.indexOf(Math.max(...boosted));
  if (largest >= 0) boosted[largest] = (boosted[largest] ?? 0) - extra;
  let offset = 0;
  return present.map((s, i) => {
    const percent = Math.round((boosted[i] ?? 0) * 100) / 100;
    const segment = {
      kind: s.kind,
      amount: s.amount,
      percent,
      offset,
      label: SEGMENT_LABEL[s.kind],
    };
    offset = Math.round((offset + percent) * 100) / 100;
    return segment;
  });
}

/** The legend entries: every kind the bar is about, including zero ones the caller asks for. */
export function holdBarLegend(
  input: HoldBarInput,
  kinds: readonly SegmentKind[] = ORDER.filter((k) => input[k] !== undefined),
): { kind: SegmentKind; label: string; value: string }[] {
  return kinds.map((kind) => ({
    kind,
    label: SEGMENT_LABEL[kind],
    value: formatMoney(input[kind] ?? 0n),
  }));
}

/** One sentence for screen readers, the bar's accessible name. */
export function holdBarSummary(input: HoldBarInput, unit = "test USDC"): string {
  const parts = ORDER.filter((k) => input[k] !== undefined).map(
    (k) => `${formatMoney(input[k] ?? 0n)} ${SEGMENT_LABEL[k].toLowerCase()}`,
  );
  return parts.length === 0 ? `No ${unit}` : `${parts.join(", ")} (${unit})`;
}
