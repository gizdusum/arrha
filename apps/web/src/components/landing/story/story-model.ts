/**
 * The landing story v3, as numbers: where each beat sits on the scroll, and how the camera, Arri
 * and the money move between key frames. Pure, so it is unit tested (story-model.test.ts) and the
 * component only turns a scroll position into CSS custom properties.
 *
 * The story: the wordmark, a tiny star in the air, the star grows into Arri, then one hold plays
 * out in full-bleed motion: authorize 200 of 500, capture 140, a try at 141 more is refused, the
 * last 60 is released. Arri ends as the small star again, back over the wordmark. The money moves
 * between the wallet and the hotel only; it never goes to Arri.
 */

export const BEATS = ["mark", "arri", "hold", "capture", "refuse", "release", "return"] as const;
export type Beat = (typeof BEATS)[number];

/** Where each beat starts, as a share of the story's scroll. The last one ends at 1. */
export const BEAT_STARTS: readonly number[] = [0, 0.05, 0.21, 0.39, 0.55, 0.7, 0.85];

export function beatAt(p: number): number {
  let b = 0;
  for (let i = 0; i < BEAT_STARTS.length; i++) if (p >= (BEAT_STARTS[i] ?? 1)) b = i;
  return b;
}

/** 0 to 1 inside beat `i` (0 before it starts, 1 once it is over). */
export function local(p: number, i: number): number {
  const start = BEAT_STARTS[i] ?? 1;
  const end = BEAT_STARTS[i + 1] ?? 1;
  return clamp01((p - start) / Math.max(1e-6, end - start));
}

export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/** Ease in and out, gentle at both ends (smootherstep). */
export function ease(x: number): number {
  const t = clamp01(x);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** The part of `x` (0 to 1) between `a` and `b`, eased: for a move inside a beat. */
export function span(x: number, a: number, b: number): number {
  return ease((x - a) / Math.max(1e-6, b - a));
}

/** A key frame: a scroll share and a value for each channel. */
export type Key = readonly [at: number, ...values: number[]];

/**
 * Interpolates key frames (sorted by `at`) with easing between neighbours, so a move starts
 * and ends at rest and a held value stays still. Returns one value per channel.
 */
export function track(keys: readonly Key[], p: number): number[] {
  const first = keys[0];
  const last = keys[keys.length - 1];
  if (!first || !last) return [];
  if (p <= first[0]) return first.slice(1);
  if (p >= last[0]) return last.slice(1);
  for (let i = 1; i < keys.length; i++) {
    const b = keys[i];
    const a = keys[i - 1];
    if (!a || !b || p > b[0]) continue;
    const t = ease((p - a[0]) / Math.max(1e-6, b[0] - a[0]));
    return a.slice(1).map((v, k) => v + ((b[k + 1] ?? v) - v) * t);
  }
  return last.slice(1);
}

/** The amounts on screen. Whole units of test USDC; they change only at beat edges. */
export const WALLET = 500;
export const HOLD = 200;
export const CAPTURE = 140;
export const TRY = 141;
export const RELEASE = HOLD - CAPTURE;

export interface Amounts {
  /** Shown in the wallet: what the guest owns. A hold does not take anything out. */
  wallet: number;
  /** Free to spend in the wallet. */
  free: number;
  /** Still under the hold. */
  held: number;
  /** Received by the hotel. */
  hotel: number;
}

/** The amounts at scroll share `p`, counted smoothly inside the beat that changes them. */
export function amountsAt(p: number): Amounts {
  const hold = Math.round(HOLD * span(local(p, 2), 0.15, 0.6));
  const cap = Math.round(CAPTURE * span(local(p, 3), 0.25, 0.75));
  const rel = Math.round(RELEASE * span(local(p, 5), 0.2, 0.7));
  const held = hold - cap - rel;
  return { wallet: WALLET - cap, free: WALLET - hold + rel, held, hotel: cap };
}

/**
 * Camera, Arri and star key frames. Channels:
 * camera: x (vw), y (vh), scale. arri: x (vw), y (vh), scale. star: share of the way from its
 * place over the wordmark to Arri's place (0 to 1), its size as a share of Arri's.
 */
export interface Layout {
  camera: readonly Key[];
  arri: readonly Key[];
}

const S = BEAT_STARTS;
const at = (i: number, x: number) => (S[i] ?? 1) + ((S[i + 1] ?? 1) - (S[i] ?? 1)) * x;

/** Wide screens: Arri stands at the wallet's left end while the money plays out beside it. */
export const WIDE: Layout = {
  camera: [
    [0, 0, 0, 1],
    [at(1, 1), 0, 0, 1],
    [at(2, 0.35), 0, 0, 1.07],
    [at(2, 1), 0, 0, 1.04],
    [at(3, 0.6), -5, 0, 1.06],
    [at(4, 0.4), -3, 0, 1.1],
    [at(4, 1), -1, 0, 1.05],
    [at(5, 0.7), 0, 0, 0.98],
    [at(6, 0.4), 0, 0, 1],
  ],
  arri: [
    [at(1, 0), 0, -4, 0.15],
    [at(1, 0.75), 0, -4, 1],
    [at(2, 0.3), -33, 2, 0.9],
    [at(3, 0.5), -33, 2, 0.9],
    [at(4, 0.3), -31, 0, 1],
    [at(5, 0.5), -33, 2, 0.9],
    [at(6, 0.1), -33, 2, 0.9],
    [at(6, 0.35), 0, -4, 0.9],
    [at(6, 0.65), 0, -4, 0.15],
  ],
};

/** Phones: Arri sits above the wallet, smaller, and the camera moves less. */
export const NARROW: Layout = {
  camera: [
    [0, 0, 0, 1],
    [at(1, 1), 0, 0, 1],
    [at(2, 0.35), 0, 0, 1.04],
    [at(4, 0.4), 0, 0, 1.04],
    [at(5, 0.7), 0, 0, 1],
  ],
  arri: [
    [at(1, 0), 0, -6, 0.15],
    [at(1, 0.75), 0, -6, 1],
    [at(2, 0.3), 0, -27, 0.62],
    [at(5, 0.5), 0, -27, 0.62],
    [at(6, 0.25), 0, -6, 0.9],
    [at(6, 0.65), 0, -6, 0.15],
  ],
};

/** Arri's pose for each beat (the `<Arri state>` names). The wordmark beat shows the star. */
export const POSES = [
  "idle",
  "greeting",
  "sealing",
  "pointing",
  "refusing",
  "releasing",
  "waving",
] as const;

/**
 * One short line per beat: the motion carries the rest. The first and the last beats show the
 * slogan under the wordmark instead.
 */
export const LINES: readonly (string | null)[] = [
  null,
  "Meet Arri, keeper of the hold.",
  "Hold 200. It never leaves your wallet.",
  "Checkout. The hotel takes 140.",
  "141 more? Refused. Never past the 200.",
  "The last 60 is yours again, at once.",
  null,
];

/** The giant word behind each money beat. */
export const WORDS: readonly (string | null)[] = [
  null,
  null,
  "Held.",
  "140.",
  "No.",
  "Free.",
  null,
];
