"use client";

import { useId } from "react";
import { useT } from "@/lib/i18n/client";
import {
  holdBarLegend,
  holdBarSegments,
  holdBarSummary,
  type HoldBarInput,
  type SegmentKind,
} from "./hold-bar-model";

export interface HoldBarProps extends HoldBarInput {
  /** Show the legend with figures. `true` lists every kind passed in; an array picks them. */
  legend?: boolean | readonly SegmentKind[];
  /** md: rows and balances (12px). lg: the signature size (landing, approval sheet, 28px). */
  size?: "md" | "lg";
  /** Visible caption above the bar, for example "Your USDC". */
  caption?: string;
}

const HEIGHT = { md: 12, lg: 28 } as const;

/**
 * The signature visual: free, held, captured and released funds as one bar (audit L-01, W-07).
 * Drawn as SVG so segment widths are attributes, not inline styles: the app's CSP allows no
 * `style` attributes, and the bar still renders on the server. Colours come from CSS classes.
 */
export function HoldBar({ legend = false, size = "md", caption, ...input }: HoldBarProps) {
  const t = useT();
  const id = useId();
  const segments = holdBarSegments(input, t);
  const summary = holdBarSummary(input, undefined, t);
  const h = HEIGHT[size];
  const radius = size === "lg" ? 8 : 6;
  const boundaries = segments.slice(1).map((s) => s.offset);
  const entries =
    legend === false ? [] : holdBarLegend(input, legend === true ? undefined : legend, t);

  return (
    <figure className={`hold-bar hold-bar-${size}`} data-testid="hold-bar">
      {caption && <figcaption className="hold-bar-caption">{caption}</figcaption>}
      <svg
        className="hold-bar-track"
        width="100%"
        height={h}
        role="img"
        aria-label={summary}
        preserveAspectRatio="none"
      >
        <defs>
          <pattern
            id={`${id}-hatch`}
            width="12"
            height="12"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect className="hold-bar-hatch-a" width="6" height="12" />
            <rect className="hold-bar-hatch-b" x="6" width="6" height="12" />
          </pattern>
          <clipPath id={`${id}-clip`}>
            <rect width="100%" height={h} rx={radius} />
          </clipPath>
        </defs>
        <g clipPath={`url(#${id}-clip)`}>
          <rect className="hold-bar-empty" width="100%" height={h} />
          {segments.map((s) => (
            <rect
              key={s.kind}
              className={`hold-bar-seg hold-bar-${s.kind}`}
              x={`${String(s.offset)}%`}
              width={`${String(s.percent)}%`}
              height={h}
              fill={s.kind === "held" ? `url(#${id}-hatch)` : undefined}
            />
          ))}
          {boundaries.map((b) => (
            <rect
              key={b}
              className="hold-bar-gap"
              x={`${String(b)}%`}
              width="3"
              height={h}
              transform="translate(-1.5 0)"
            />
          ))}
        </g>
      </svg>
      {entries.length > 0 && (
        <ul className="hold-bar-legend">
          {entries.map((e) => (
            <li key={e.kind}>
              <span className={`hold-bar-swatch hold-bar-swatch-${e.kind}`} aria-hidden="true" />
              <span className="hold-bar-label">{e.label}</span>
              <span className="hold-bar-value">{e.value}</span>
            </li>
          ))}
        </ul>
      )}
    </figure>
  );
}
