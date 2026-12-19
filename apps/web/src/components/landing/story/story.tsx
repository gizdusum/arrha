"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Arri, useArriHidden } from "@/components/arri";
import { River } from "@/components/river";
import {
  docTop,
  follow,
  progress,
  subscribeClock,
  wakeClock,
} from "@/components/site/scroll-clock";
import { motionAllowed, subscribeMotion } from "@/lib/motion/pause";
import {
  BEAT_STARTS,
  LINES,
  NARROW,
  POSES,
  TRY,
  WIDE,
  WORDS,
  amountsAt,
  beatAt,
  local,
  span,
  track,
  type Layout,
} from "./story-model";
import "./story.css";

/**
 * The landing story v3 (owner brief, 19 Dec): the page opens like arrha.app, on the big
 * "Arrha." wordmark with a tiny star in the air. Scrolling grows the star into Arri, then one
 * hold plays out in large, full-bleed motion (authorize 200 of 500, capture 140, 141 more
 * refused, the last 60 released) and Arri ends as the small star over the wordmark again.
 *
 * - One sticky stage over a tall track. The scroll is never taken over: no snap, no pull back,
 *   and the stage only follows. The position comes from the site's one scroll clock and a
 *   critically damped spring smooths what is painted.
 * - Every frame writes CSS custom properties only (transform and opacity in story.css), and
 *   the track's place is measured on resize, not per frame. Off screen it does nothing.
 * - The stage is drawn in container units (cqw, cqh), so the same markup is the live stage
 *   and the still frames: under reduced motion, with the site's motion paused, or without
 *   scripts, the story shows as six stills with one line each.
 * - Decorative: the stage is aria-hidden. The h1 and the transcript carry the story in words.
 */

/** The stills: a scroll share inside each beat that tells it in one frame. */
const STILLS = [
  { p: 0, beat: 0 },
  { p: at(1, 0.9), beat: 1 },
  { p: at(2, 0.95), beat: 2 },
  { p: at(3, 0.95), beat: 3 },
  { p: at(4, 0.42), beat: 4 },
  { p: at(5, 0.95), beat: 5 },
] as const;

function at(i: number, x: number) {
  const a = BEAT_STARTS[i] ?? 1;
  const b = BEAT_STARTS[i + 1] ?? 1;
  return a + (b - a) * x;
}

/** What the stage shows at scroll share `p`: the custom properties story.css reads. */
export function frameVars(p: number, layout: Layout): Record<string, number> {
  const [cx = 0, cy = 0, cs = 1] = track(layout.camera, p);
  const [ax = 0, ay = 0, as = 1] = track(layout.arri, p);
  const b1 = local(p, 1);
  const b2 = local(p, 2);
  const b3 = local(p, 3);
  const b4 = local(p, 4);
  const b5 = local(p, 5);
  const b6 = local(p, 6);
  // The 141 try: out from the hotel, hits the ring at the middle of the beat, and back.
  const out = span(b4, 0.1, 0.4);
  const back = span(b4, 0.5, 0.85);
  // In and out of a beat: up over its first part, down over its last.
  const inOut = (x: number, a = 0.12, b = 0.88) => Math.min(span(x, 0, a), 1 - span(x, b, 1));
  return {
    cx,
    cy,
    cs,
    ax,
    ay,
    as,
    // The star: its way from the wordmark to Arri's place and back, then the morph into Arri.
    sp: span(b1, 0, 0.6) * (1 - span(b6, 0.45, 0.85)),
    morph: span(b1, 0.55, 0.8) * (1 - span(b6, 0.2, 0.45)),
    mark: 1 - span(b1, 0, 0.45) + span(b6, 0.55, 0.95),
    // The camera passes through the wordmark as it fades, and it settles back at the end.
    marks: b6 > 0 ? 0.9 + 0.1 * span(b6, 0.55, 0.95) : 1 + span(b1, 0, 0.45) * 0.6,
    cue: 1 - span(local(p, 0), 0.2, 0.9),
    money: span(b2, 0, 0.25) * (1 - span(b6, 0, 0.18)),
    ring: span(b2, 0.3, 0.7) * (1 - span(b5, 0.15, 0.6)),
    ringOpen: span(b5, 0.15, 0.6),
    hold: span(b2, 0.3, 0.7),
    hotel: span(b3, 0, 0.2) * (1 - span(b6, 0, 0.18)),
    cap: span(b3, 0.25, 0.75),
    tight: span(b3, 0.55, 0.9),
    try: out * (1 - back),
    tryOn: span(b4, 0.02, 0.1) * (1 - span(b4, 0.85, 0.98)),
    hit: span(b4, 0.36, 0.42) * (1 - span(b4, 0.5, 0.62)),
    refused: span(b4, 0.4, 0.46),
    rel: span(b5, 0.2, 0.7),
    w2: inOut(b2),
    w3: inOut(b3),
    w4: inOut(b4),
    w5: inOut(b5),
    l1: span(b1, 0.62, 0.78) * (1 - span(b1, 0.94, 1)),
    l2: inOut(b2, 0.2),
    l3: inOut(b3, 0.2),
    l4: inOut(b4, 0.2),
    l5: inOut(b5, 0.2),
  };
}

function toStyle(vars: Record<string, number>): CSSProperties {
  const style: Record<string, string> = {};
  for (const [k, v] of Object.entries(vars)) style[`--${k}`] = v.toFixed(4);
  return style;
}

/** The amounts as text, in whole test USDC. */
function Amount({ name, value }: { name: string; value: number }) {
  return <span data-amount={name}>{value}</span>;
}

/** The plain five-point star: Arri before the face and mittens arrive. */
function StarGlyph() {
  const id = `st-glyph-${useId().replace(/:/g, "")}`;
  return (
    <svg className="st-glyph" viewBox="-100 -100 200 200" aria-hidden="true">
      <defs>
        <radialGradient id={id} cx="0.4" cy="0.35" r="0.75">
          <stop offset="0" stopColor="#ffd38a" />
          <stop offset="0.55" stopColor="#f2a541" />
          <stop offset="1" stopColor="#c8731f" />
        </radialGradient>
      </defs>
      <path
        d="M0 -88 C9 -88 14 -60 22 -36 C48 -36 84 -34 86 -26 C88 -17 62 -2 40 14 C48 40 58 72 52 78 C44 84 20 64 0 50 C-20 64 -44 84 -52 78 C-58 72 -48 40 -40 14 C-62 -2 -88 -17 -86 -26 C-84 -34 -48 -36 -22 -36 C-14 -60 -9 -88 0 -88 Z"
        fill={`url(#${id})`}
      />
    </svg>
  );
}

/**
 * One frame of the story: the live stage (its custom properties then follow the scroll) or a
 * still (fixed at `p`).
 */
function StoryFrame({
  p,
  layout,
  beat,
  live = false,
  hidden = false,
  stageRef,
}: {
  p: number;
  layout: Layout;
  beat: number;
  live?: boolean;
  /** "Hide Arri" (the footer switch): the plain star plays the part. */
  hidden?: boolean;
  stageRef?: React.Ref<HTMLDivElement>;
}) {
  const a = amountsAt(p);
  const pose = POSES[beat] ?? "idle";
  // The seal sits on the amount from the hold until the release, not on Arri's wrist.
  const ring = beat >= 2 && beat <= 5 ? "away" : "wrist";
  return (
    <div
      className="st-stage"
      ref={stageRef}
      data-beat={beat}
      data-live={live ? "" : undefined}
      data-arri-hidden={hidden ? "" : undefined}
      data-demo-shot={live ? "hero" : undefined}
      style={toStyle(frameVars(p, layout))}
      aria-hidden="true"
    >
      {live ? (
        <div className="st-river">
          <River activeWhile=".st-track" />
        </div>
      ) : null}
      <div className="st-glow" />
      <div className="st-world">
        <div className="st-words">
          {WORDS.map((w, i) =>
            w ? (
              <span
                key={w}
                className="st-word"
                style={{ "--wi": `var(--w${String(i)})` } as CSSProperties}
              >
                {w}
              </span>
            ) : null,
          )}
        </div>

        <div className="st-mark">
          <p className="st-wordmark">
            {"Arrha".split("").map((c, i) => (
              <span key={i} className="st-letter">
                {c}
              </span>
            ))}
            <span className="st-dot">.</span>
          </p>
          <p className="st-slogan">
            <span>Authorize now,</span> <span>capture later,</span>{" "}
            <span className="st-key">in USDC.</span>
          </p>
        </div>

        <div className="st-money">
          <div className="st-wallet">
            <span className="st-label">Your wallet</span>
            <span className="st-big">
              <Amount name="wallet" value={a.wallet} /> <small>USDC</small>
            </span>
          </div>
          <div className="st-bar">
            <span className="st-clip">
              <span className="st-seg st-free" />
              <span className="st-seg st-held" />
              <span className="st-seg st-rest" />
            </span>
            <span className="st-seg st-taken" />
            <span className="st-ring st-ring-all" />
            <span className="st-ring st-ring-rest" />
            <span className="st-seal">
              <span className="st-seal-label">Held</span>
              <Amount name="held" value={a.held} />
            </span>
          </div>
          <div className="st-legend">
            <span>
              Free <Amount name="free" value={a.free} />
            </span>
          </div>
          <div className="st-hotel">
            <span className="st-label">Hotel Galata</span>
            <span className="st-big">
              <Amount name="hotel" value={a.hotel} /> <small>USDC</small>
            </span>
          </div>
          <div className="st-try">
            <span className="st-try-n">+{TRY}</span>
            <span className="st-try-x">Refused</span>
          </div>
        </div>

        <div className="st-star">
          <StarGlyph />
        </div>
        <div className="st-actor">
          {hidden ? null : (
            <div className="st-arri">
              <Arri state={pose} ring={ring} size={320} glow={false} />
            </div>
          )}
        </div>
      </div>

      <div className="st-lines">
        {LINES.map((l, i) =>
          l ? (
            <p
              key={l}
              className="st-line"
              style={{ "--li": `var(--l${String(i)})` } as CSSProperties}
            >
              {l}
            </p>
          ) : null,
        )}
      </div>
      {live ? <p className="st-cue">Scroll</p> : null}
    </div>
  );
}

const TRANSCRIPT = [
  "Arrha. Authorize now, capture later, in USDC.",
  "A small star becomes Arri, the keeper of the hold.",
  "The guest holds 200 of their 500 USDC for Hotel Galata with a passkey. The 200 stays in the guest's own wallet, sealed.",
  "At checkout the hotel captures 140. Only that moves.",
  "A try at 141 more is refused by the contract: never more than the 200 the guest approved.",
  "The last 60 is released and free in the wallet at once.",
] as const;

export function Story({ title, children }: { title: string; children: ReactNode }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [beat, setBeat] = useState(0);
  const hidden = useArriHidden();

  useEffect(() => {
    const trackEl = trackRef.current;
    const stage = stageRef.current;
    if (!trackEl || !stage) return;
    let top = 0;
    let length = 0;
    let layout: Layout = WIDE;
    let active = false;
    let dirty = true;
    let last = -1;
    const spring = { x: 0, v: 0 };
    let snapped = false;
    const painted = new Map<string, string>();
    const amounts = new Map<string, HTMLElement>();
    stage.querySelectorAll<HTMLElement>("[data-amount]").forEach((el) => {
      if (el.dataset.amount) amounts.set(el.dataset.amount, el);
    });

    const measure = () => {
      top = docTop(trackEl);
      length = trackEl.offsetHeight;
      // Phones and tall windows stack Arri over the wallet (story.css does the same by aspect).
      layout = stage.clientWidth < stage.clientHeight * 1.05 ? NARROW : WIDE;
      dirty = true;
      wakeClock();
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(trackEl);
    ro.observe(document.body);

    const paint = (p: number) => {
      const vars = frameVars(p, layout);
      for (const [k, v] of Object.entries(vars)) {
        const s = v.toFixed(4);
        if (painted.get(k) === s) continue;
        painted.set(k, s);
        stage.style.setProperty(`--${k}`, s);
      }
      const a = amountsAt(p);
      for (const [k, el] of amounts) {
        const s = String(a[k as keyof typeof a]);
        if (el.textContent !== s) el.textContent = s;
      }
      const b = beatAt(p);
      if (b !== last) {
        last = b;
        stage.dataset.beat = String(b);
        setBeat(b);
      }
    };

    const off = subscribeClock(({ y, vh, dt, moved }) => {
      if (!active || !motionAllowed()) return;
      // A track no taller than the screen has nothing to scrub: keep the first frame.
      if (length - vh < vh) return;
      const target = progress(y, top, length - vh);
      if (!snapped) {
        // The first frame after load (or a jump back from far away) lands at once.
        spring.x = target;
        spring.v = 0;
        snapped = true;
      }
      if (!moved && !dirty && spring.x === target) return;
      dirty = false;
      const more = follow(spring, target, dt, 170);
      paint(spring.x);
      return more;
    });

    const io = new IntersectionObserver(([entry]) => {
      active = entry?.isIntersecting ?? false;
      stage.dataset.play = active ? "on" : "off";
      if (active) {
        dirty = true;
        wakeClock();
      } else snapped = false;
    });
    io.observe(trackEl);
    const offMotion = subscribeMotion(() => {
      dirty = true;
      snapped = false;
      wakeClock();
    });
    return () => {
      off();
      offMotion();
      io.disconnect();
      ro.disconnect();
    };
  }, []);

  return (
    <section className="story" aria-labelledby="hero-title" data-testid="story">
      {/* The bar is clear over the first screen (the wordmark) and floats once it has gone. */}
      <div className="story-first" data-nav-sentinel aria-hidden="true" />
      <h1 id="hero-title" className="sr-only">
        {title}
      </h1>
      <ol className="sr-only" data-testid="story-transcript">
        {TRANSCRIPT.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ol>

      <div className="st-track" ref={trackRef} data-testid="story-track" data-demo-shot="arri">
        <StoryFrame p={0} layout={WIDE} beat={beat} live hidden={hidden} stageRef={stageRef} />
      </div>

      <ol className="st-stills" data-testid="story-stills" aria-hidden="true">
        {STILLS.map((s) => (
          <li key={s.beat} className="st-still">
            <div className="st-still-frame">
              <StoryFrame p={s.p} layout={WIDE} beat={s.beat} hidden={hidden} />
            </div>
            <p className="st-still-line">
              {LINES[s.beat] ?? "Authorize now, capture later, in USDC."}
            </p>
          </li>
        ))}
      </ol>

      <div className="story-promise">
        <p className="story-title" aria-hidden="true">
          {title}
        </p>
        {children}
      </div>
    </section>
  );
}
