/**
 * The landing's opening, as numbers: where each beat sits on the scroll, and how the camera, Arri
 * and the money move between key frames. Pure, so it is unit tested (story-model.test.ts) and the
 * component only turns a scroll position into CSS custom properties.
 *
 * Four beats, three short moves (owner, 23 Dec: "at most 3 or 4 transitions, then the night"):
 * the wordmark; the tiny star grows into Arri beside a bill that is a question mark until the end;
 * a limit of 200 approved once with a passkey, the money still in the customer's own wallet; the
 * merchant takes the real 140 and the last 60 is free again. There it stands still, and the night
 * (components/landing/night) opens over it in a gold ring from where Arri stands. The night tells
 * the rest: the refused 201, the public record, the morning. The money moves between the wallet
 * and the merchant only; it never goes to Arri.
 */

import { msg } from "../../../lib/i18n/translate.ts";

export const BEATS = ["mark", "bill", "hold", "pay"] as const;
export type Beat = (typeof BEATS)[number];

/** Screens of scroll at the end in which the finished story stands still while the night
    (components/landing/night) opens over it. story.css and night.css hold the same number. */
export const STORY_TAIL = 0.6;

/** Where each beat starts, as a share of the story's scroll. The last one ends at 1. */
export const BEAT_STARTS: readonly number[] = [0, 0.11, 0.46, 0.74];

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
export const RELEASE = HOLD - CAPTURE;

/** Inside the last beat: when the 140 has landed at the merchant, and when the rest frees itself. */
const CAP_LANDS = 0.46;
const REST_FROM = 0.58;
const REST_TO = 0.9;

export interface Amounts {
  /** Shown in the wallet: what the guest owns. A hold does not take anything out. */
  wallet: number;
  /** Free to spend in the wallet. */
  free: number;
  /** Still under the hold. */
  held: number;
  /** Received by the merchant. */
  hotel: number;
}

/** The amounts at scroll share `p`, counted smoothly inside the beat that changes them. */
/** A counted amount `n` that would show `base - n` (or `n`) as 404 moves one step on. */
function skip404(n: number, base: number): number {
  return n === 404 || base - n === 404 ? n + 1 : n;
}

export function amountsAt(p: number): Amounts {
  // Counted figures skip 404, which reads as an error page; a count steps one over it.
  const hold = skip404(Math.round(HOLD * span(local(p, 2), 0.36, 0.72)), WALLET);
  // The capture is one move, not a count: the 140 flies to the merchant and every figure changes
  // once, as it lands. (A counted wallet total would pass through figures like 404.)
  const cap = local(p, 3) >= CAP_LANDS ? CAPTURE : 0;
  const rel = Math.round(RELEASE * span(local(p, 3), REST_FROM, REST_TO));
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

/**
 * Wide screens. Beat 1 pushes the camera in while the star flies from the wordmark to the
 * middle and grows to hero size; Arri then stands at the wallet's left end while the money plays
 * out beside it, and stays there while the night opens from that place.
 */
export const WIDE: Layout = {
  // In the money beats the camera stays close to still, so Arri and the wallet both keep a safe
  // inset from the screen's edges at every width from 1024 up.
  camera: [
    [0, 0, 0, 1],
    [at(1, 0.42), 0, -2, 1.14],
    [at(1, 0.8), 0, 0, 1.05],
    [at(2, 0.35), 0, 0, 1.02],
    [at(3, 0.5), 0, 0, 1.03],
    [at(3, 1), 0, 0, 1],
  ],
  arri: [
    [0, 0, 3, 1],
    [at(1, 0.94), 0, 3, 1],
    [at(2, 0.34), -29, 4, 0.52],
  ],
};

/** Phones: Arri sits above the wallet, and the camera moves less. */
export const NARROW: Layout = {
  camera: [
    [0, 0, 0, 1],
    [at(1, 0.42), 0, -2, 1.1],
    [at(1, 0.8), 0, 0, 1.03],
    [at(2, 0.35), 0, 0, 1.04],
    [at(3, 1), 0, 0, 1],
  ],
  arri: [
    [0, 0, -6, 1],
    [at(1, 0.94), 0, -6, 1],
    [at(2, 0.34), 0, -26, 0.56],
  ],
};

/** An ease out with a spring's overshoot (easeOutBack), for the moment Arri pops into being. */
export function pop(x: number, overshoot = 1.9): number {
  const t = clamp01(x);
  const u = t - 1;
  return 1 + (overshoot + 1) * u * u * u + overshoot * u * u;
}

/**
 * Everything the stage shows at scroll share `p`, as the custom properties story.css reads
 * (0 to 1 unless the name says otherwise). Pure: the live stage and the stills use the same.
 */
export function frameVars(p: number, layout: Layout): Record<string, number> {
  const [cx = 0, cy = 0, cs = 1] = track(layout.camera, p);
  const [ax = 0, ay = 0, as = 1] = track(layout.arri, p);
  const b1 = local(p, 1);
  const b2 = local(p, 2);
  const b3 = local(p, 3);
  // The transformation: the star winds up (a spin and a squash), a burst of light covers the
  // swap, Arri pops in with overshoot, then the star points and face unfold. It is over well
  // before the beat is, so the open bill has time to be read. Scrubbed: it plays backwards too.
  const t = clamp01(b1 / 0.76);
  const wind = span(t, 0.36, 0.6);
  const swap = span(t, 0.58, 0.63);
  const burst = Math.max(0, 1 - Math.abs((t - 0.63) / 0.1));
  const born = clamp01((t - 0.6) / 0.22);
  return {
    cx,
    cy,
    cs,
    ax,
    ay,
    as,
    sp: span(t, 0, 0.55),
    spin: wind * 72,
    squash: wind * (1 - swap),
    star: 1 - swap,
    burst,
    morph: t >= 0.6 ? pop(born) : 0,
    unfold: span(t, 0.6, 0.71),
    face: span(t, 0.6, 0.68),
    mark: 1 - span(t, 0, 0.42),
    marks: 1 + span(t, 0, 0.42) * 0.7,
    // The money arrives once Arri has stepped aside to the wallet's left.
    money: span(b2, 0.14, 0.3),
    key: span(b2, 0.18, 0.28) * (1 - span(b2, 0.46, 0.56)),
    scan: span(b2, 0.22, 0.36),
    hold: span(b2, 0.36, 0.72),
    hotel: span(b3, 0, 0.14),
    cap: span(b3, 0.12, CAP_LANDS),
    tight: span(b3, 0.36, 0.56),
    ring: span(b2, 0.36, 0.72) * (1 - span(b3, REST_FROM, 0.84)),
    ringOpen: span(b3, REST_FROM, 0.84),
    rel: span(b3, REST_FROM, REST_TO),
    w2: Math.min(span(b2, 0, 0.12), 1 - span(b2, 0.88, 1)),
    w3: span(b3, 0, 0.12),
    // The problem: the line and the bill stay until the money arrives.
    l1: span(b1, 0.54, 0.64) * (1 - span(b2, 0, 0.1)),
    bill: span(b1, 0.52, 0.62) * (1 - span(b2, 0, 0.12)),
    l2: span(b2, 0.1, 0.22) * (1 - span(b2, 0.93, 1)),
    // The last scene stands with its line until the night has opened over it.
    l3: span(b3, 0, 0.1),
  };
}

/** Arri's pose for each beat (the `<Arri state>` names). The wordmark beat shows the star. */
export const POSES = ["idle", "shrugging", "explaining", "pointing"] as const;

/**
 * One short line per beat: the motion carries the rest. The first beat shows the slogan under the
 * wordmark instead. English here and below; shown through `t()`.
 */
export const LINES: readonly (string | null)[] = [
  null,
  msg("Some bills are only known at the end."),
  msg("Approve a limit once, with Face ID. The money stays in your wallet."),
  msg("At the end, the merchant takes only the real amount."),
];

/** The giant word behind each money beat. */
export const WORDS: readonly (string | null)[] = [null, null, msg("Held."), msg("140.")];

/** The stills: a scroll share inside each beat that tells it in one frame (wide layout). */
export const STILLS = [
  { p: 0, beat: 0 },
  { p: at(1, 0.95), beat: 1 },
  { p: at(2, 0.85), beat: 2 },
  { p: 1, beat: 3 },
] as const;

function block(selector: string, vars: Record<string, number>): string {
  // Numbers as Prettier prints them (no trailing zeros), so the formatted file stays equal.
  const num = (v: number) => String(Number(v.toFixed(4)) + 0);
  const lines = Object.entries(vars).map(([k, v]) => `  --${k}: ${num(v)};`);
  return `${selector} {\n${lines.join("\n")}\n}\n`;
}

/**
 * The stage's frames as a stylesheet: the first frame for every stage, and one fixed frame per
 * still. The site's Content-Security-Policy (style-src 'self') refuses style attributes in the
 * HTML, so no frame may be rendered inline; the live stage then writes its frames through the
 * CSSOM, which the policy allows. story-stage.css is this text, checked by story-model.test.ts
 * and written by `pnpm gen:story`.
 */
export function stageCss(): string {
  const head =
    "/* Generated by stageCss() in story-model.ts (pnpm gen:story). Do not edit by hand:\n" +
    "   story-model.test.ts fails when this file and the model disagree. */\n";
  return (
    head +
    block(".st-stage", frameVars(0, WIDE)) +
    STILLS.map((st, i) =>
      block(`.st-still[data-still="${String(i)}"] .st-stage`, frameVars(st.p, WIDE)),
    ).join("")
  );
}
