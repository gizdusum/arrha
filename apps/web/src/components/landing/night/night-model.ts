/**
 * "One night with Arri", as numbers: five scenes from the promise at dusk to the
 * final amount at sunrise, where each sits on the
 * scroll, when the gold ring opens the next one, and what the clock and the figures show. Pure, so
 * it is unit tested (night-model.test.ts); night.tsx only turns a scroll position into pixels.
 */
import { msg } from "../../../lib/i18n/translate.ts";

export const SCENE_IDS = ["arrive", "promise", "guard", "ledger", "morning"] as const;
export type SceneId = (typeof SCENE_IDS)[number];

export interface Scene {
  id: SceneId;
  /** Minutes since the first midnight, so the night runs on past 24:00. */
  clock: number;
  phase: string;
  line: string;
  sub: string;
  /** Where Arri (or the globe) is in the picture, in shares of its width and height: the ring
      opens and closes there. Wide and tall pictures are framed separately. */
  wide: readonly [number, number];
  tall: readonly [number, number];
}

export const SCENES: readonly Scene[] = [
  {
    id: "arrive",
    clock: 19 * 60 + 40,
    phase: msg("The promise"),
    line: msg("It starts with a promise."),
    sub: msg("A stay, a rental, a charge, a basket: the final amount comes later."),
    wide: [0.664, 0.49],
    tall: [0.385, 0.383],
  },
  {
    id: "promise",
    clock: 19 * 60 + 52,
    phase: msg("The limit"),
    line: msg("Secure the promise."),
    sub: msg("You approve a limit. The money stays in your own wallet."),
    wide: [0.535, 0.56],
    tall: [0.31, 0.34],
  },
  {
    id: "guard",
    clock: 26 * 60 + 10,
    phase: msg("The guard"),
    line: msg("200 promised. 201 refused."),
    sub: msg("The contract itself checks every charge."),
    wide: [0.583, 0.73],
    tall: [0.37, 0.48],
  },
  {
    id: "ledger",
    clock: 27 * 60 + 58,
    phase: msg("The record"),
    line: msg("Every promise is on record."),
    sub: msg("Each one is a public testnet record that anyone can open."),
    wide: [0.81, 0.68],
    tall: [0.58, 0.41],
  },
  {
    id: "morning",
    clock: 32 * 60 + 30,
    phase: msg("The final amount"),
    line: msg("Morning. Pay only for what you used."),
    sub: msg("The merchant takes the real amount. The rest is free again."),
    wide: [0.577, 0.67],
    tall: [0.31, 0.42],
  },
];

export const LIMIT = 200;
export const OVER = 201;
export const USED = 140;

export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
/** Gentle at both ends. */
export const smooth = (x: number): number => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
const span = (x: number, a: number, b: number) => smooth((x - a) / Math.max(1e-6, b - a));

const SHARE = 1 / SCENES.length;
/** The ring opens scene `i` (1 and up) over this stretch of the scroll. */
const OPEN = 0.084;

/** How far the ring has opened scene `i`, 0 to 1. The first scene has the section's own opening. */
export function opened(p: number, i: number): number {
  if (i <= 0) return 1;
  const mid = i * SHARE;
  return span(p, mid - OPEN / 2, mid + OPEN / 2);
}

export interface Frame {
  /** The scene underneath, and the one the ring is opening over it. */
  base: number;
  next: number;
  ring: number;
  /** The camera's way into each scene, 0 to 1. */
  dolly: number[];
  /** Each scene's words, 0 to 1. */
  copy: number[];
  /** Each scene's figure, 0 to 1: played once the words stand. */
  figure: number[];
  /** Minutes since the first midnight. */
  clock: number;
  /** The scene being read. */
  active: number;
}

export function frameAt(p: number): Frame {
  const n = SCENES.length;
  let base = 0;
  for (let i = 1; i < n; i++) if (opened(p, i) >= 1) base = i;
  const next = Math.min(n - 1, base + 1);
  const ring = next === base ? 0 : opened(p, next);
  const local = (i: number) => (p - i * SHARE) / SHARE;
  const clock = SCENES.reduce((at, s, i) => {
    const prev = SCENES[i - 1];
    return prev ? at + (s.clock - prev.clock) * opened(p, i) : s.clock;
  }, 0);
  return {
    base,
    next,
    ring,
    dolly: SCENES.map((_, i) => clamp01((local(i) + 0.25) / 1.5)),
    copy: SCENES.map((_, i) => {
      const l = local(i);
      const into = i === 0 ? 1 : span(l, 0.15, 0.27);
      const out = i === n - 1 ? 1 : 1 - span(l, 0.76, 0.87);
      return Math.min(into, out);
    }),
    figure: SCENES.map((_, i) => span(local(i), 0.22, 0.52)),
    clock,
    active: ring >= 0.5 ? next : base,
  };
}

/** Where each scene is read best, as a share of the scroll (keyboard focus goes there). */
export const readAt = (i: number): number => (i + 0.5) * SHARE;

export function clockText(minutes: number): string {
  const m = Math.round(minutes) % (24 * 60);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** The guard's figure: it reaches 201, is refused, and stands at 200 again. */
export function guardFigure(f: number): { value: number; refused: boolean } {
  return { value: f > 0.3 && f < 0.72 ? OVER : LIMIT, refused: f >= 0.5 };
}

/** The ring's radius (px) that covers the whole `w` by `h` stage from (`x`, `y`). */
export function reach(x: number, y: number, w: number, h: number): number {
  return Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
}

/** A picture point (shares) on a stage the picture covers, in px. */
export function onStage(
  [u, v]: readonly [number, number],
  ratio: number,
  w: number,
  h: number,
): [number, number] {
  const pw = Math.max(w, h * ratio);
  const ph = pw / ratio;
  return [w / 2 + (u - 0.5) * pw, h / 2 + (v - 0.5) * ph];
}
