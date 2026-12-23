"use client";

import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Arri } from "@/components/arri";
import { Shared } from "@/components/site/page-flow";
import {
  pointerFine,
  subscribePointer,
  subscribePointerKind,
} from "@/components/site/pointer-clock";
import {
  docTop,
  follow,
  progress,
  subscribeClock,
  wakeClock,
} from "@/components/site/scroll-clock";
import { motionAllowed, subscribeMotion } from "@/lib/motion/pause";
import { useT } from "@/lib/i18n/client";
import { msg } from "@/lib/i18n/translate";
import { SupportLine } from "@/components/site/support-line";
import { SLOGAN, SLOGAN_SUPPORT, sloganWords } from "@/lib/slogan";
import {
  CHIPS,
  LINES,
  NARROW,
  POSES,
  TRY,
  WIDE,
  STILLS,
  STORY_TAIL,
  WORDS,
  amountsAt,
  beatAt,
  frameVars,
  type Layout,
} from "./story-model";
import "./story.css";
import "./story-stage.css";

/**
 * The landing story v3 (owner brief, 19 Dec): the page opens like arrha.app, on a monumental
 * "Arrha." wordmark with a tiny star in the air and one line: a passkey is all it takes.
 * Scrolling pushes the camera in while the star flies to the middle, grows, winds up and turns
 * into Arri in a burst of light. Then one hold plays out in large, full-bleed motion
 * (a bill that is a question mark, approve a limit of 200 of 500 with a passkey, the merchant takes 140,
 * 61 more refused as 201 of 200, the last 60 freed) with small chips naming the technology, and
 * Arri turns back into the small star over the wordmark.
 *
 * - One sticky stage over a tall track. The scroll is never taken over: no snap, no pull back,
 *   and the stage only follows. The position comes from the site's one scroll clock and a
 *   critically damped spring smooths what is painted. Everything is scrubbed, so it plays
 *   backwards as cleanly as forwards.
 * - It is alive under the mouse: the sky's layers, the glow, the wordmark's letters and the
 *   camera follow the pointer (the site's one pointer source, pointer-clock.ts), and Arri looks
 *   at it. Fine pointers only; phones get a slow idle drift in CSS instead.
 * - Every frame writes CSS custom properties only (transform and opacity in story.css), and
 *   the track's place is measured on resize, not per frame. Off screen it does nothing.
 * - The stage is drawn in container units (cqw, cqh), so the same markup is the live stage
 *   and the still frames: under reduced motion, with the site's motion paused, or without
 *   scripts, the story shows as seven stills with one line and its chips each.
 * - Decorative: the stage is aria-hidden. The h1 and the transcript carry the story in words.
 */

/** The first screen's line: the payer needs no wallet app (owner's core message). */
const PASSKEY_LINE = msg("A passkey is all it takes.");

/** Example uses, one after the other over the same open bill (the working demo is the stay). */
const USES = [
  msg("A stay, 3 nights"),
  msg("A rental, 2 days"),
  msg("A charging session"),
  msg("A basket sold by weight"),
] as const;

/** The amounts as text, in whole test USDC. */
function Amount({ name, value }: { name: string; value: number }) {
  return <span data-amount={name}>{value}</span>;
}

/** The plain five-point star: Arri before the face and points arrive. */
function StarGlyph() {
  const id = `st-glyph-${useId().replace(/:/g, "")}`;
  return (
    <svg className="st-glyph" viewBox="-100 -100 200 200" aria-hidden="true">
      <defs>
        <radialGradient id={id} cx="0.4" cy="0.35" r="0.75">
          <stop offset="0" stopColor="#ffd38a" />
          <stop offset="0.55" stopColor="#ffc629" />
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

/** A passkey glyph (a fingerprint in a rounded frame): the guest approves on their own device. */
function PasskeyGlyph() {
  return (
    <svg className="st-passkey-glyph" viewBox="0 0 48 48" aria-hidden="true">
      <rect x="3" y="3" width="42" height="42" rx="12" />
      <path d="M15 22a9 9 0 0 1 18 0v3" />
      <path d="M19 33c1.5-2.5 2-5 2-8a3 3 0 0 1 6 0c0 4-1 7-3 10" />
      <path d="M24 25c0 4-1 8-4 11" />
      <path d="M31 30c-.5 2.5-1.5 5-3 7" />
      <path className="st-passkey-scan" d="M8 24h32" />
    </svg>
  );
}

/**
 * The night sky in two depths: points of light placed once (seeded, so server and client
 * agree), far ones small and slow, near ones brighter. The pointer moves the layers apart.
 */
function Sky() {
  const make = (n: number, seed: number, r: number) => {
    let s = seed;
    const rand = () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
    return Array.from({ length: n }, () => ({
      x: rand() * 100,
      y: rand() * 62,
      r: r * (0.5 + rand()),
      o: 0.25 + rand() * 0.6,
    }));
  };
  const far = make(70, 11, 0.09);
  const near = make(26, 29, 0.16);
  return (
    <div className="st-sky">
      {[
        { name: "far", dots: far },
        { name: "near", dots: near },
      ].map((layer) => (
        <svg
          key={layer.name}
          className={`st-stars st-stars-${layer.name}`}
          viewBox="0 0 100 62"
          preserveAspectRatio="xMidYMid slice"
        >
          {layer.dots.map((d, i) => (
            <circle
              key={i}
              cx={d.x.toFixed(2)}
              cy={d.y.toFixed(2)}
              r={d.r.toFixed(3)}
              opacity={d.o.toFixed(2)}
            />
          ))}
        </svg>
      ))}
      <span className="st-horizon" />
    </div>
  );
}

/**
 * One frame of the story: the live stage (its custom properties then follow the scroll and the
 * pointer) or a still (fixed at `p`). No style attribute is rendered: the site's CSP refuses
 * them, so the frames come from story-stage.css and the live stage writes through the CSSOM.
 */
function StoryFrame({
  p,
  beat,
  live = false,
  stageRef,
  entrance,
}: {
  p: number;
  beat: number;
  live?: boolean;
  stageRef?: React.Ref<HTMLDivElement>;
  /** The landing's entrance (components/hero/arri-entrance), over the first frame. */
  entrance?: ReactNode;
}) {
  const t = useT();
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
      data-demo-shot={live ? "hero" : undefined}
      aria-hidden="true"
    >
      <Sky />
      <div className="st-glow" />
      {entrance}
      <div className="st-world">
        <Shared name="ghost-word" on={live}>
          <div className="st-words">
            {WORDS.map((w, i) =>
              w ? (
                <span key={w} className="st-word" data-w={i}>
                  {t(w)}
                </span>
              ) : null,
            )}
          </div>
        </Shared>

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
            {sloganWords(t).map((w, i) => (
              <Fragment key={`${w.word}-${i}`}>
                {i > 0 ? " " : null}
                <span className={w.key ? "st-key" : undefined}>{w.word}</span>
              </Fragment>
            ))}
          </p>
          <p className="st-support">
            <SupportLine text={t(SLOGAN_SUPPORT)} />
          </p>
          <p className="st-passkey-line">
            <PasskeyGlyph />
            <span>{t(PASSKEY_LINE)}</span>
          </p>
        </div>

        {/* The problem: the final bill is a question mark until the end. */}
        <div className="st-bill">
          <span className="st-label st-uses">
            {USES.map((u) => (
              <span key={u}>{t(u)}</span>
            ))}
          </span>
          <span className="st-big">
            <span className="st-q">?</span> <small>USDC</small>
          </span>
          <span className="st-bill-foot">{t("Known at the end")}</span>
        </div>

        <div className="st-money">
          <div className="st-wallet">
            <span className="st-label">{t("Your wallet")}</span>
            <span className="st-big">
              <Amount name="wallet" value={a.wallet} /> <small>USDC</small>
            </span>
          </div>
          {/* The guest approves on their own device: a passkey, nothing to install. */}
          <div className="st-approve">
            <PasskeyGlyph />
            <span className="st-approve-text">
              <span className="st-label">{t("The merchant asks for a limit")}</span>
              <span className="st-approve-n">{t("Up to 200 USDC")}</span>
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
              <span className="st-seal-label">{t("Held")}</span>
              <Amount name="held" value={a.held} />
            </span>
          </div>
          <div className="st-legend">
            <span>
              {t("Free")} <Amount name="free" value={a.free} />
            </span>
          </div>
          <div className="st-hotel">
            <span className="st-label">{t("Merchant")}</span>
            <span className="st-big">
              <Amount name="hotel" value={a.hotel} /> <small>USDC</small>
            </span>
          </div>
          <div className="st-try">
            <span className="st-try-n">+{TRY}</span>
            <span className="st-try-x">{t("Refused")}</span>
          </div>
        </div>

        <span className="st-burst" />
        <div className="st-star">
          <StarGlyph />
        </div>
        <div className="st-actor">
          <Shared name="arri" on={live}>
            <div className="st-arri">
              <Arri
                state={pose}
                ring={ring}
                size={480}
                glow={false}
                look={live ? "pointer" : "none"}
              />
            </div>
          </Shared>
        </div>
      </div>

      <div className="st-lines">
        {LINES.map((l, i) =>
          l ? (
            <p key={l} className="st-line" data-l={i}>
              {t(l)}
            </p>
          ) : null,
        )}
        {CHIPS.map((c) => (
          <p key={c.v} className="st-chips" data-c={c.v}>
            {c.chips.map((chip) => (
              <span key={chip} className="st-chip">
                {t(chip)}
              </span>
            ))}
          </p>
        ))}
      </div>
    </div>
  );
}

const TRANSCRIPT = [
  msg(
    "Arrha. Secure the promise, not the money. Approve a limit once. Pay only for what you use. A passkey is all it takes: no wallet app to install.",
  ),
  msg(
    "Some bills are only known at the end: a stay, a rental, a charging session, a basket sold by weight.",
  ),
  msg(
    "The customer approves a limit of 200 of their 500 USDC for one merchant once, with Face ID. The passkey signs on Stellar: no app, no seed phrase. The 200 stays in the customer's own wallet, held by a Soroban rule on that wallet that only this merchant can capture through, until a set ledger (one closes about every 5 seconds).",
  ),
  msg(
    "At the end the merchant takes the real amount: 140 of the 200, in USDC on Stellar, settled in seconds. Only that moves.",
  ),
  msg("A try at 61 more, 201 of the 200, is refused by the contract on the network itself."),
  msg(
    "The rest frees itself: the merchant releases the last 60, or at the latest the hold expires.",
  ),
  msg(
    "This runs as real transactions on Stellar testnet, with fees paid by a sponsor. Testnet only, not audited.",
  ),
] as const;

/** How far the pointer moves things: -1 to 1 across the stage, softened by a spring. */
interface Pointer {
  x: { x: number; v: number };
  y: { x: number; v: number };
  tx: number;
  ty: number;
}

export function Story({
  title,
  entrance,
}: {
  title: string;
  /** Drawn over the first screen of the live stage and the first still (the hero's Arri). */
  entrance?: ReactNode;
}) {
  const t = useT();
  const trackRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [beat, setBeat] = useState(0);

  useEffect(() => {
    const trackEl = trackRef.current;
    const stage = stageRef.current;
    if (!trackEl || !stage) return;
    let top = 0;
    let length = 0;
    let width = 1;
    let height = 1;
    let layout: Layout = WIDE;
    let active = false;
    let dirty = true;
    let last = -1;
    const spring = { x: 0, v: 0 };
    let snapped = false;
    const pointer: Pointer = { x: { x: 0, v: 0 }, y: { x: 0, v: 0 }, tx: 0, ty: 0 };
    let pointerOff: (() => void) | null = null;
    const painted = new Map<string, string>();
    const amounts = new Map<string, HTMLElement>();
    stage.querySelectorAll<HTMLElement>("[data-amount]").forEach((el) => {
      if (el.dataset.amount) amounts.set(el.dataset.amount, el);
    });

    const set = (k: string, v: number) => {
      const s = v.toFixed(4);
      if (painted.get(k) === s) return;
      painted.set(k, s);
      stage.style.setProperty(`--${k}`, s);
    };

    const measure = () => {
      top = docTop(trackEl);
      length = trackEl.offsetHeight;
      width = stage.clientWidth || 1;
      height = stage.clientHeight || 1;
      // Phones and tall windows stack Arri over the wallet (story.css does the same by aspect).
      layout = width < height * 1.05 ? NARROW : WIDE;
      dirty = true;
      wakeClock();
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(trackEl);
    ro.observe(document.body);

    const paint = (p: number) => {
      for (const [k, v] of Object.entries(frameVars(p, layout))) set(k, v);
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

    // The pointer only sets a target; the scroll clock's frame moves the springs, so scroll
    // and pointer share one requestAnimationFrame.
    const syncPointer = () => {
      const want = active && motionAllowed() && pointerFine();
      if (want && !pointerOff) {
        pointerOff = subscribePointer(({ x, y }) => {
          pointer.tx = Math.max(-1, Math.min(1, (x / width) * 2 - 1));
          pointer.ty = Math.max(-1, Math.min(1, (y / height) * 2 - 1));
          wakeClock();
        });
      } else if (!want && pointerOff) {
        pointerOff();
        pointerOff = null;
        pointer.tx = 0;
        pointer.ty = 0;
        wakeClock();
      }
    };

    const off = subscribeClock(({ y, vh, dt, moved }) => {
      if (!active || !motionAllowed()) return;
      // A track no taller than the screen has nothing to scrub: keep the first frame.
      if (length - vh < vh) return;
      // The last stretch belongs to the night: its ring opens over the finished story.
      const target = progress(y, top, length - vh * (1 + STORY_TAIL));
      if (!snapped) {
        // The first frame after load (or a return from far away) lands at once.
        spring.x = target;
        spring.v = 0;
        snapped = true;
      }
      let more = false;
      if (moved || dirty || spring.x !== target) {
        dirty = false;
        more = follow(spring, target, dt, 170) || more;
        paint(spring.x);
      }
      if (pointer.x.x !== pointer.tx || pointer.y.x !== pointer.ty) {
        more = follow(pointer.x, pointer.tx, dt, 60) || more;
        more = follow(pointer.y, pointer.ty, dt, 60) || more;
        set("px", pointer.x.x);
        set("py", pointer.y.x);
      }
      return more;
    });

    const io = new IntersectionObserver((entries) => {
      // The newest entry: one batch can hold the track hidden and then shown (a resume).
      active = entries[entries.length - 1]?.isIntersecting ?? false;
      stage.dataset.play = active ? "on" : "off";
      syncPointer();
      if (active) {
        dirty = true;
        wakeClock();
      } else snapped = false;
    });
    io.observe(trackEl);
    const offMotion = subscribeMotion(() => {
      dirty = true;
      snapped = false;
      syncPointer();
      wakeClock();
    });
    const offKind = subscribePointerKind(syncPointer);
    return () => {
      off();
      offMotion();
      offKind();
      pointerOff?.();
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
        {TRANSCRIPT.map((line) => (
          <li key={line}>{t(line)}</li>
        ))}
      </ol>

      <div
        className="st-track"
        data-paced=""
        ref={trackRef}
        data-testid="story-track"
        data-demo-shot="arri"
      >
        <StoryFrame p={0} beat={beat} live stageRef={stageRef} entrance={entrance} />
      </div>

      <ol className="st-stills" data-testid="story-stills" aria-hidden="true">
        {STILLS.map((s, i) => {
          const line = LINES[s.beat];
          return (
            <li key={s.beat} className="st-still" data-still={i}>
              <div className="st-still-frame">
                <StoryFrame p={s.p} beat={s.beat} entrance={i === 0 ? entrance : undefined} />
              </div>
              <p className="st-still-line">
                {line ? (
                  t(line)
                ) : (
                  <SupportLine text={`${t(SLOGAN)} ${t(SLOGAN_SUPPORT)} ${t(PASSKEY_LINE)}`} />
                )}
              </p>
              {CHIPS.some((c) => c.beat === s.beat) ? (
                <p className="st-still-chips">
                  {CHIPS.filter((c) => c.beat === s.beat)
                    .flatMap((c) => c.chips)
                    .map((chip) => (
                      <span key={chip} className="st-chip">
                        {t(chip)}
                      </span>
                    ))}
                </p>
              ) : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
