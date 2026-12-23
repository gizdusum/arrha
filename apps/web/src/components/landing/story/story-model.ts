/**
 * The landing story v3, as numbers: where each beat sits on the scroll, and how the camera, Arri
 * and the money move between key frames. Pure, so it is unit tested (story-model.test.ts) and the
 * component only turns a scroll position into CSS custom properties.
 *
 * The story (owner brief, 20 Dec: "understandable at first sight"): the wordmark, a tiny star in
 * the air, the star grows into Arri, who meets the problem (a stay, a rental, a charge: the bill is
 * a question mark until the end). Then one hold plays out in full-bleed motion: approve a limit of 200 once with
 * a passkey (the money stays in the guest's wallet, under a rule on it), the merchant takes the real
 * 140, a try at 61 more (201 of the 200) is refused by the contract, and the last 60 frees itself.
 * Arri ends as the small star again over the wordmark, with the proof that it runs on testnet.
 * The money moves between the wallet and the merchant only; it never goes to Arri. Small mono chips
 * name the technology at each step; every one matches the README and the contract.
 */

import { msg } from "../../../lib/i18n/translate.ts";

export const BEATS = ["mark", "arri", "hold", "capture", "refuse", "release", "return"] as const;
export type Beat = (typeof BEATS)[number];

/** Screens of scroll at the end in which the finished story stands still while the night
    (components/landing/night) opens over it. story.css and night.css hold the same number. */
export const STORY_TAIL = 0.5;

/** Where each beat starts, as a share of the story's scroll. The last one ends at 1. */
export const BEAT_STARTS: readonly number[] = [0, 0.05, 0.25, 0.42, 0.57, 0.71, 0.85];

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
/** The try after the capture: 140 + 61 = 201, one over the 200 the guest approved. */
export const TRY = 61;
export const RELEASE = HOLD - CAPTURE;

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
  const cap = local(p, 3) >= 0.75 ? CAPTURE : 0;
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

/**
 * Wide screens. Beat 1 pushes the camera in while the star flies from the wordmark to the
 * middle and grows to hero size; Arri then stands at the wallet's left end while the money plays
 * out beside it, and comes back to the middle before turning into the star again.
 */
export const WIDE: Layout = {
  // In the money beats the camera stays close to still, so Arri and the wallet both keep a safe
  // inset from the screen's edges at every width from 1024 up.
  camera: [
    [0, 0, 0, 1],
    [at(1, 0.5), 0, -2, 1.16],
    [at(1, 0.9), 0, 0, 1.05],
    [at(2, 0.35), 0, 0, 1.02],
    [at(3, 0.6), 0, 0, 1.03],
    [at(4, 0.4), 0, 0, 1.04],
    [at(4, 1), 0, 0, 1.02],
    [at(5, 0.7), 0, 0, 1],
    [at(6, 0.5), 0, -2, 1.12],
    [at(6, 0.98), 0, 0, 1],
  ],
  arri: [
    [0, 0, 3, 1],
    [at(1, 1), 0, 3, 1],
    [at(2, 0.3), -29, 4, 0.52],
    [at(3, 0.5), -29, 4, 0.52],
    [at(4, 0.3), -28, 2, 0.58],
    [at(5, 0.5), -29, 4, 0.52],
    [at(6, 0), -29, 4, 0.52],
    [at(6, 0.3), 0, 3, 1],
  ],
};

/** Phones: Arri sits above the wallet, and the camera moves less. */
export const NARROW: Layout = {
  camera: [
    [0, 0, 0, 1],
    [at(1, 0.5), 0, -2, 1.1],
    [at(1, 0.9), 0, 0, 1.03],
    [at(2, 0.35), 0, 0, 1.04],
    [at(4, 0.4), 0, 0, 1.04],
    [at(5, 0.7), 0, 0, 1],
    [at(6, 0.45), 0, -2, 1.08],
    [at(6, 0.95), 0, 0, 1],
  ],
  arri: [
    [0, 0, -6, 1],
    [at(1, 1), 0, -6, 1],
    [at(2, 0.3), 0, -26, 0.56],
    [at(5, 0.5), 0, -26, 0.56],
    [at(6, 0), 0, -26, 0.56],
    [at(6, 0.3), 0, -6, 1],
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
  const b4 = local(p, 4);
  const b5 = local(p, 5);
  const b6 = local(p, 6);
  const out = span(b4, 0.1, 0.4);
  const back = span(b4, 0.5, 0.85);
  const inOut = (x: number, a = 0.12, b = 0.88) => Math.min(span(x, 0, a), 1 - span(x, b, 1));
  // The transformation, there (beat 1) and back (beat 6): the star winds up (a spin and a
  // squash), a burst of light covers the swap, Arri pops in with overshoot, then the star
  // points and face unfold. Scrubbed, so it plays backwards just as cleanly.
  const t = b6 > 0 ? 1 - clamp01((b6 - 0.26) / 0.52) : b1;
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
    sp: span(b1, 0, 0.55) * (1 - span(b6, 0.76, 0.98)),
    spin: wind * 72,
    squash: wind * (1 - swap),
    star: 1 - swap,
    burst,
    morph: t >= 0.6 ? pop(born) : 0,
    unfold: span(t, 0.6, 0.71),
    face: span(t, 0.6, 0.68),
    mark: 1 - span(b1, 0, 0.42) + span(b6, 0.78, 1),
    marks: b6 > 0 ? 0.92 + 0.08 * span(b6, 0.78, 1) : 1 + span(b1, 0, 0.42) * 0.7,
    // The money arrives once Arri has stepped aside to the wallet's left.
    money: span(b2, 0.14, 0.3) * (1 - span(b6, 0, 0.14)),
    key: span(b2, 0.18, 0.28) * (1 - span(b2, 0.4, 0.5)),
    scan: span(b2, 0.22, 0.36),
    hold: span(b2, 0.36, 0.72),
    hotel: span(b3, 0, 0.2) * (1 - span(b6, 0, 0.14)),
    cap: span(b3, 0.25, 0.75),
    tight: span(b3, 0.55, 0.9),
    ring: span(b2, 0.36, 0.72) * (1 - span(b5, 0.15, 0.6)),
    ringOpen: span(b5, 0.15, 0.6),
    try: out * (1 - back),
    tryOn: span(b4, 0.02, 0.1) * (1 - span(b4, 0.85, 0.98)),
    hit: span(b4, 0.36, 0.42) * (1 - span(b4, 0.5, 0.62)),
    refused: span(b4, 0.4, 0.46),
    rel: span(b5, 0.2, 0.7),
    w2: inOut(b2),
    w3: inOut(b3),
    w4: inOut(b4),
    w5: inOut(b5),
    // The problem: the line and the bill stay until the money arrives.
    l1: span(b1, 0.72, 0.84) * (1 - span(b2, 0, 0.1)),
    bill: span(b1, 0.7, 0.82) * (1 - span(b2, 0, 0.12)),
    l2: span(b2, 0.1, 0.24) * (1 - span(b2, 0.88, 1)),
    l3: inOut(b3, 0.2),
    l4: inOut(b4, 0.2),
    l5: inOut(b5, 0.2),
    l6: span(b6, 0.06, 0.2),
    // The technology chips: the passkey while it signs, then the rule once the 200 is held.
    c2a: span(b2, 0.16, 0.26) * (1 - span(b2, 0.42, 0.5)),
    c2b: span(b2, 0.52, 0.62) * (1 - span(b2, 0.9, 1)),
    c3: span(b3, 0.3, 0.45) * (1 - span(b3, 0.9, 1)),
    c4: span(b4, 0.4, 0.5) * (1 - span(b4, 0.9, 1)),
    c5: span(b5, 0.3, 0.45) * (1 - span(b5, 0.9, 1)),
    c6: span(b6, 0.1, 0.24),
  };
}

/** Arri's pose for each beat (the `<Arri state>` names). The wordmark beat shows the star. */
export const POSES = [
  "idle",
  "shrugging",
  "explaining",
  "pointing",
  "refusing",
  "releasing",
  "waving",
] as const;

/**
 * One short line per beat: the motion carries the rest. The first and the last beats show the
 * slogan under the wordmark instead. English here and below; shown through `t()`.
 */
export const LINES: readonly (string | null)[] = [
  null,
  msg("Some bills are only known at the end."),
  msg("Approve a limit once, with Face ID. The money stays in your wallet."),
  msg("At the end, the merchant takes only the real amount."),
  msg("201 of 200? The contract refuses it."),
  msg("The rest frees itself."),
  msg("Real transactions on Stellar testnet."),
];

/**
 * The technology at each step, as tiny chips: one set per chip variable (see frameVars). Each
 * names what the code does: the passkey (WebAuthn) signs the hold on the guest's smart wallet,
 * the arrha-policy contract installs a rule on that wallet that only the merchant can capture
 * through, up to the amount and until a ledger; OverCapture refuses more; release or expiry
 * frees the rest; the testnet run in the README is the proof.
 */
export const CHIPS: readonly { v: string; beat: number; chips: readonly string[] }[] = [
  {
    v: "c2a",
    beat: 2,
    chips: [
      msg("Passkey signature"),
      msg("Your phone is the wallet"),
      msg("No app, no seed phrase"),
    ],
  },
  {
    v: "c2b",
    beat: 2,
    chips: [
      msg("Soroban rule on your wallet"),
      msg("Only this merchant"),
      msg("Until a set ledger, about 5 s each"),
    ],
  },
  {
    v: "c3",
    beat: 3,
    chips: [msg("Merchant signs the capture"), msg("USDC on Stellar"), msg("Settles in seconds")],
  },
  {
    v: "c4",
    beat: 4,
    chips: [msg("OverCapture: 201 > 200"), msg("Checked by the contract, every call")],
  },
  { v: "c5", beat: 5, chips: [msg("Released by the merchant"), msg("Or by itself at expiry")] },
  {
    v: "c6",
    beat: 6,
    chips: ["tx 73dc5e34…74fa", msg("Fees paid by a sponsor"), msg("Testnet only, not audited")],
  },
];

/** The giant word behind each money beat. */
export const WORDS: readonly (string | null)[] = [
  null,
  null,
  msg("Held."),
  msg("140."),
  msg("No."),
  msg("Free."),
  null,
];

/** The stills: a scroll share inside each beat that tells it in one frame (wide layout). */
export const STILLS = [
  { p: 0, beat: 0 },
  { p: at(1, 0.95), beat: 1 },
  { p: at(2, 0.95), beat: 2 },
  { p: at(3, 0.95), beat: 3 },
  { p: at(4, 0.42), beat: 4 },
  { p: at(5, 0.95), beat: 5 },
  { p: 1, beat: 6 },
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
