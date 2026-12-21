"use client";

import { useEffect, useRef } from "react";
import { useMounted } from "@/components/ui";

/**
 * The yellow and black tokens, read live from the CSS custom properties in globals.css (audit
 * A2-42), so this page can never disagree with the stylesheet. Swatches, sizes and shadows are
 * applied through the CSSOM after mount: the app's CSP allows no `style` attributes.
 */

const COLOURS = [
  ["--bg", "Page"],
  ["--surface", "Cards"],
  ["--raised", "Inputs, rows"],
  ["--control", "Control borders"],
  ["--text", "Text"],
  ["--muted", "Secondary text"],
  ["--yellow", "Accent, primary, focus"],
  ["--sea", "Success: captured, verified"],
  ["--info", "Waiting for guest"],
  ["--danger", "Errors"],
  ["--expired", "Expired"],
  ["--mock", "Mock only"],
] as const;

const SURFACES = new Set(["--bg", "--surface", "--raised"]);
const TYPE = ["--fs-display", "--fs-2xl", "--fs-xl", "--fs-lg", "--fs-md", "--fs-sm", "--fs-xs"];
const SPACE = [
  "--sp-1",
  "--sp-2",
  "--sp-3",
  "--sp-4",
  "--sp-5",
  "--sp-6",
  "--sp-8",
  "--sp-10",
  "--sp-12",
  "--sp-16",
];
const RADII = ["--r-chip", "--r-control", "--r-row", "--r-card", "--r-pill"];
const ELEVATION = ["--elev-1", "--elev-2", "--elev-3"];
const MOTION = [
  "--dur-press",
  "--dur-state",
  "--dur-sheet",
  "--dur-bar",
  "--ease-out",
  "--ease-in-out",
];

type Rgb = [number, number, number];

function parse(colour: string): Rgb | null {
  const hex = /^#([0-9a-f]{6})$/i.exec(colour.trim());
  if (hex?.[1]) {
    const n = parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  return null;
}

function luminance([r, g, b]: Rgb): number {
  const c = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/** WCAG contrast of a token against --surface, "8.9:1", or "" when it is not a plain hex. */
function ratio(colour: string, surface: string): string {
  const a = parse(colour);
  const b = parse(surface);
  if (!a || !b) return "";
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return `${((hi + 0.05) / (lo + 0.05)).toFixed(1)}:1`;
}

const ALL = [...COLOURS.map(([t]) => t), ...TYPE, ...SPACE, ...RADII, ...ELEVATION, ...MOTION];

/** The minifier writes ".24s" and ".875rem"; show durations in ms and restore the zero. */
function tidy(v: string): string {
  const s = /^(\d*\.?\d+)s$/.exec(v);
  if (s?.[1]) return `${String(Math.round(Number(s[1]) * 1000))}ms`;
  return v.replace(/(^|[\s(,])\./g, "$10.");
}

function readTokens(): Record<string, string> {
  const css = getComputedStyle(document.documentElement);
  return Object.fromEntries(ALL.map((t) => [t, tidy(css.getPropertyValue(t).trim())]));
}

export function Tokens() {
  const root = useRef<HTMLDivElement>(null);
  const mounted = useMounted();
  const values = mounted ? readTokens() : {};

  useEffect(() => {
    root.current?.querySelectorAll<HTMLElement>("[data-paint]").forEach((el) => {
      const [prop, token] = (el.dataset.paint ?? "").split(":");
      if (prop && token) el.style.setProperty(prop, `var(${token})`);
    });
  }, []);

  const surface = values["--surface"] ?? "";

  return (
    <div className="ds-tokens" ref={root}>
      <h3>Colour</h3>
      <p className="muted small">Contrast is WCAG 2.1 against --surface.</p>
      <ul className="ds-swatches">
        {COLOURS.map(([t, role]) => (
          <li key={t}>
            <span className="ds-swatch" data-paint={`background:${t}`} />
            <code>{t}</code>
            <span className="muted small">{role}</span>
            <span className="ds-meta">
              {values[t]} {SURFACES.has(t) ? "" : ratio(values[t] ?? "", surface)}
            </span>
          </li>
        ))}
      </ul>

      <h3>Type</h3>
      <ul className="ds-type">
        {TYPE.map((t) => (
          <li key={t}>
            <code>
              {t} <span className="muted">{values[t]}</span>
            </code>
            <span className="ds-type-sample" data-paint={`font-size:${t}`}>
              Hold 200.00 USDC
            </span>
          </li>
        ))}
      </ul>

      <h3>Space</h3>
      <ul className="ds-space">
        {SPACE.map((t) => (
          <li key={t}>
            <code>{t}</code>
            <span className="ds-space-bar" data-paint={`width:${t}`} />
            <span className="ds-meta">{values[t]}</span>
          </li>
        ))}
      </ul>

      <h3>Radius and elevation</h3>
      <div className="ds-row">
        {RADII.map((t) => (
          <span key={t} className="ds-box" data-paint={`border-radius:${t}`}>
            <code>{t}</code>
          </span>
        ))}
        {ELEVATION.map((t) => (
          <span key={t} className="ds-box ds-box-raised" data-paint={`box-shadow:${t}`}>
            <code>{t}</code>
          </span>
        ))}
      </div>

      <h3>Motion</h3>
      <dl className="ds-motion">
        {MOTION.map((t) => (
          <div key={t}>
            <dt>
              <code>{t}</code>
            </dt>
            <dd className="ds-meta">{values[t]}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
