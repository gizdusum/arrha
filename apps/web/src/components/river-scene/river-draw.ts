/**
 * The river scene's drawing and story timing, ported from design/v4/scene-river/river.mjs
 * (drawn separately). Kept apart from the React component so a revised beat can be dropped in here
 * without touching the page: `storyAt` says what the words and amounts are at a scroll
 * position, `drawRiver` paints the canvas for it. No DOM access beyond the 2D context.
 *
 * The scroll position `p` runs from 0 (the track's top at the viewport's top) to 1 (its end).
 */

export interface Beat {
  readonly label: string;
  readonly title: string;
  readonly detail: string;
  readonly guest: number;
  readonly guestState: string;
  readonly hotel: number;
}

export const BEATS: readonly Beat[] = [
  {
    label: "Check-in",
    title: "A pledge on the water.",
    detail: "Arrha brings card-style holds to USDC. Follow one stay at Hotel Galata.",
    guest: 200,
    guestState: "Free to spend",
    hotel: 0,
  },
  {
    label: "Authorize",
    title: "200 set aside.",
    detail: "A passkey seals the hold until 10:00. The money stays in the guest’s wallet.",
    guest: 200,
    guestState: "Held in the wallet",
    hotel: 0,
  },
  {
    label: "Capture",
    title: "140 crosses the water.",
    detail:
      "Hotel Galata takes the final bill. The remaining 60 stays reserved in the guest wallet.",
    guest: 60,
    guestState: "Still held",
    hotel: 140,
  },
  {
    label: "Release",
    title: "The other 60 is free.",
    detail: "The hotel releases the rest. It is available again in the same wallet.",
    guest: 60,
    guestState: "Free to spend again",
    hotel: 140,
  },
  {
    label: "Expiry · alternate ending",
    title: "At dawn, the hold ends.",
    detail: "If nothing is captured by 10:00, all 200 becomes available again.",
    guest: 200,
    guestState: "Free after expiry",
    hotel: 0,
  },
];

/** Where each chapter control jumps to (a representative point of the beat). */
export const CHAPTER_AT: readonly number[] = [0.05, 0.3, 0.454, 0.785, 0.975];

const limit = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value));
const ease = (t: number) => t * t * (3 - 2 * t);
const portion = (value: number, start: number, end: number) =>
  ease(limit((value - start) / (end - start)));

export function beatAt(p: number): number {
  return p < 0.15 ? 0 : p < 0.36 ? 1 : p < 0.64 ? 2 : p < 0.81 ? 3 : 4;
}

export interface Story {
  readonly index: number;
  readonly chapter: string;
  readonly headline: string;
  readonly lede: string;
  readonly guest: string;
  readonly guestNote: string;
  readonly hotel: string;
  /** 0 at night, 1 at dawn: the dawn plate's opacity. */
  readonly dawn: number;
  /** A pixel or two of drift for the near-water layer. */
  readonly reflection: number;
}

/** The words and amounts at `p`. The money text changes at settlement only. */
export function storyAt(p: number): Story {
  const index = beatAt(p);
  const beat = BEATS[index] ?? BEATS[0];
  if (!beat) throw new Error("no beats");
  const refused = p >= 0.555 && p < 0.64;
  const settled = p >= 0.505;
  const released = p >= 0.765;
  const expired = p >= 0.955;
  const guest = index === 2 && !settled ? 200 : beat.guest;
  const guestNote =
    index === 2 && !settled
      ? "Held until settlement"
      : index === 3 && !released
        ? "Still held"
        : index === 4 && !expired
          ? "Held until 10:00"
          : beat.guestState;
  return {
    index,
    chapter: `0${String(index + 1)} / 05 · ${beat.label}`,
    headline: refused ? "The ring holds." : beat.title,
    lede: refused ? "A 141 capture is refused by the contract." : beat.detail,
    guest: `${String(guest)} USDC`,
    guestNote,
    hotel: `${String(index === 2 && !settled ? 0 : beat.hotel)} USDC`,
    dawn: portion(p, 0.81, 1),
    reflection: Math.sin(p * 18) * 1.4,
  };
}

export interface RiverAssets {
  readonly lantern: HTMLImageElement;
  readonly mark: HTMLImageElement;
}

const ready = (img: HTMLImageElement) => img.complete && img.naturalWidth > 0;

/** Paints the scene at `p` on a canvas of `width` x `height` CSS pixels (transform already set). */
export function drawRiver(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  p: number,
  assets: RiverAssets,
): void {
  function halo(x: number, y: number, radius: number, warm: boolean, alpha: number) {
    const glow = context.createRadialGradient(x, y, 0, x, y, radius);
    glow.addColorStop(
      0,
      warm ? `rgba(255,179,83,${String(alpha)})` : `rgba(109,227,210,${String(alpha)})`,
    );
    glow.addColorStop(1, warm ? "#f2a54100" : "#4fb3a900");
    context.fillStyle = glow;
    context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

  function reflectedLight(
    x: number,
    y: number,
    size: number,
    colour: string,
    alpha: number,
    time: number,
  ) {
    context.save();
    context.globalAlpha = Math.max(0, alpha);
    context.strokeStyle = colour;
    for (let row = 0; row < 19; row++) {
      const length = size * (1 - row / 22) * (0.45 + 0.55 * Math.abs(Math.sin(row * 9.2)));
      const shift = Math.sin(row * 5.3 + time * 8) * size * 0.17;
      context.lineWidth = 1.25 - row * 0.04;
      context.beginPath();
      context.moveTo(x + shift - length, y + row * size * 0.11);
      context.lineTo(x + shift + length, y + row * size * 0.11);
      context.stroke();
    }
    context.restore();
  }

  function drawRing(
    x: number,
    y: number,
    radius: number,
    closure: number,
    opening: number,
    alpha: number,
    impact: number,
    front: boolean,
  ) {
    if (alpha <= 0) return;
    const gap = (1 - closure) * 2.5 + opening * 1.15;
    const gilt = context.createLinearGradient(x - radius, y, x + radius, y + radius * 0.43);
    gilt.addColorStop(0, "#9b6035");
    gilt.addColorStop(0.33, "#ffe0a1");
    gilt.addColorStop(0.58, "#b27947");
    gilt.addColorStop(0.85, "#ffe4ac");
    gilt.addColorStop(1, "#94562e");
    const band = radius * 0.055;
    context.save();
    context.globalAlpha = alpha;
    context.lineCap = "round";
    const layers: [number, number, string | CanvasGradient][] = [
      [band * 0.7, band * 1.75, "#664025"],
      [0, band * 1.45, gilt],
      [-band, 1, "#ffe7b1"],
    ];
    for (const [offset, lineWidth, colour] of layers) {
      context.strokeStyle = colour;
      context.lineWidth = lineWidth;
      context.beginPath();
      const start = front ? gap : Math.PI;
      const end = front ? Math.PI : Math.PI * 2 - gap;
      if (end > start) context.ellipse(x, y + offset, radius, radius * 0.36, 0, start, end);
      context.stroke();
    }
    if (!front) {
      context.restore();
      return;
    }
    const bx = x;
    const by = y + radius * 0.36;
    context.fillStyle = "#3f281e";
    context.strokeStyle = gilt;
    context.lineWidth = 2;
    context.beginPath();
    context.roundRect(bx - 12, by - 7, 24, 16, 3);
    context.fill();
    context.stroke();
    if (ready(assets.mark)) context.drawImage(assets.mark, bx - 7, by - 6, 14, 14);
    if (impact > 0) halo(x + radius, y, radius * 0.5, true, impact * 0.8);
    context.restore();
  }

  function stream(x: number, goal: number, y: number, travel: number, lift0: number) {
    if (travel <= 0 || travel >= 1) return;
    const dot = x + (goal - x) * travel;
    const lift = Math.sin(travel * Math.PI) * lift0;
    const gradient = context.createLinearGradient(x, y, dot, y - lift);
    gradient.addColorStop(0, "#f2a54100");
    gradient.addColorStop(0.62, "#f2a5418c");
    gradient.addColorStop(1, "#ffd69a");
    context.strokeStyle = gradient;
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(x, y);
    context.quadraticCurveTo((x + dot) / 2, y - Math.max(4, lift * 0.8), dot, y - lift);
    context.stroke();
    halo(dot, y - lift, 34, true, 0.88);
    context.fillStyle = "#ffd69a";
    context.beginPath();
    context.arc(dot, y - lift, 3, 0, Math.PI * 2);
    context.fill();
  }

  function wake(
    from: number,
    to: number,
    level: number,
    radius: number,
    travel: number,
    opacity: number,
    bounced = false,
  ) {
    if (travel <= 0 || opacity <= 0) return;
    const end = from + (to - from) * travel;
    const run = end - from;
    const main = context.createLinearGradient(from, level, end, level);
    main.addColorStop(0, bounced ? "#f4a58826" : "#f2a54126");
    main.addColorStop(0.46, bounced ? "#ffc49ebb" : "#f9b44dcc");
    main.addColorStop(0.83, bounced ? "#ffe2adee" : "#ffda9b");
    main.addColorStop(1, bounced ? "#fff2c8" : "#fff3cf");
    context.save();
    context.globalAlpha = opacity;
    context.lineCap = "round";
    const ridge = (ratio: number) => level - Math.sin(ratio * Math.PI * 0.87) * radius * 0.48;
    const strokes: [number, string | CanvasGradient][] = [
      [radius * 0.21, "#f2a54129"],
      [radius * 0.09, "#f2a54159"],
      [bounced ? 1.7 : 2.7, main],
    ];
    for (const [lineWidth, tint] of strokes) {
      context.strokeStyle = tint;
      context.lineWidth = lineWidth;
      context.beginPath();
      context.moveTo(from, level);
      for (let step = 1; step <= 28; step++) {
        const part = step / 28;
        context.lineTo(from + run * part, ridge(part * travel));
      }
      context.stroke();
    }
    for (let i = 1; i <= 12; i++) {
      const part = i / 12;
      const x = from + run * part;
      const y = ridge(part * travel) + 8 + Math.sin(i * 5.41) * 3;
      context.strokeStyle = i % 3 === 0 ? "#fff0b780" : "#f2a54155";
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(x - radius * 0.045, y);
      context.lineTo(x + radius * 0.08, y);
      context.stroke();
    }
    const head = ridge(travel);
    halo(end, head, radius * 0.54, true, 0.8);
    context.fillStyle = "#fff0c6";
    context.beginPath();
    context.ellipse(end, head, bounced ? 3.5 : 5.5, bounced ? 2 : 2.8, 0, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }

  function ringStrike(x: number, y: number, radius: number, pulse: number) {
    if (pulse <= 0 || pulse >= 1) return;
    context.save();
    context.globalAlpha = 1 - pulse;
    context.strokeStyle = "#ffdb9b";
    for (let ring = 1; ring <= 2; ring++) {
      const arc = radius * (0.12 + pulse * ring * 0.42);
      context.beginPath();
      context.ellipse(x, y + 2, arc, arc * 0.37, 0, 0, Math.PI * 2);
      context.stroke();
    }
    context.restore();
  }

  context.clearRect(0, 0, width, height);
  const x = width * (width < 700 ? 0.25 : 0.26);
  const right = width - x;
  // Port change: a little lower on phones, so the first beat's buttons stay clear of Fener.
  const y = height * (width < 700 ? 0.71 : 0.67);
  const radius = limit(width * 0.082, 39, 104);
  const diameter = limit(width * 0.116, 76, 162);
  const opening = portion(p, 0.665, 0.765);
  const arrival = portion(p, 0.367, 0.505);
  const attempt = portion(p, 0.514, 0.558);
  const rebound = portion(p, 0.56, 0.622);
  const impactProgress = portion(p, 0.552, 0.61);
  const impact = Math.sin(impactProgress * Math.PI);
  const shake = limit((p - 0.553) / 0.076);

  const merchantLight = p >= 0.495 && p < 0.81 ? portion(p, 0.495, 0.515) : 0;
  const closing = portion(p, 0.158, 0.284);
  const ringAlpha =
    p < 0.81 ? closing * (1 - opening) : portion(p, 0.81, 0.86) * (1 - portion(p, 0.885, 0.995));
  const ringClosure = p < 0.81 ? closing : 1;
  const ringOpening = p < 0.81 ? opening : 0;
  const sleeping = portion(p, 0.885, 0.995);
  reflectedLight(x, y + 9, radius * 0.37, "#f7bd76", 0.39 - sleeping * 0.25, p);
  reflectedLight(right, y + 9, radius * 0.31, "#89e3d2", merchantLight * 0.55, p);
  halo(x, y - 15, radius * 1.22, true, 0.62 - sleeping * 0.4);
  if (merchantLight > 0) {
    halo(right, y - 19, radius * 1.05, false, merchantLight * 0.72);
    context.fillStyle = "#bcece1";
    context.globalAlpha = merchantLight;
    context.beginPath();
    context.arc(right, y - 20, 3, 0, Math.PI * 2);
    context.fill();
    context.globalAlpha = 1;
  }
  // The captured value stays readable as a glowing route through the whole capture beat.
  const captureWake = portion(p, 0.369, 0.399) * (1 - portion(p, 0.505, 0.55));
  wake(x + radius * 0.18, right, y - 24, radius, arrival, captureWake);
  if (p < 0.505) {
    for (let i = 0; i < 5; i++) {
      stream(
        x,
        right,
        y - 25,
        portion(p, 0.374 + i * 0.012, 0.438 + i * 0.015),
        radius * (0.27 + i * 0.09),
      );
    }
  }
  const contact = x + radius;
  if (p < 0.561) wake(right, contact, y, radius * 0.49, attempt, portion(p, 0.515, 0.534), true);
  if (p >= 0.558 && p < 0.635) {
    wake(contact, right, y - 2, radius * 0.66, rebound, 1 - portion(p, 0.602, 0.634), true);
    ringStrike(contact, y, radius, impactProgress);
  }
  drawRing(x, y, radius, ringClosure, ringOpening, ringAlpha, impact, false);
  if (ready(assets.lantern)) {
    context.save();
    context.translate(x, y);
    context.rotate(Math.sin(shake * Math.PI * 4) * Math.sin(shake * Math.PI) * 0.095);
    context.globalAlpha = 1 - sleeping * 0.48;
    context.drawImage(assets.lantern, -diameter / 2, -diameter * 0.875, diameter, diameter);
    context.restore();
  }
  drawRing(x, y, radius, ringClosure, ringOpening, ringAlpha, impact, true);
}
