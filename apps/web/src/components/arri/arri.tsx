"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import {
  Arm,
  ArtDefs,
  Body,
  Bracelet,
  CLOSE,
  Face,
  Flight,
  FRAME,
  gazeOf,
  Ground,
  Hand,
  HushArm,
  Laptop,
  Ledger,
  Leg,
  Magnifier,
  MapArt,
  Parchment,
  PhoneArt,
  PhoneGrip,
  Question,
  Shield,
  Spark,
  Telescope,
  Zzz,
  type ArmKey,
  type ArtScreen,
  type Mood,
} from "./arri-art";
import type { PhoneScreen } from "./arri-props";
import {
  pointerFine,
  subscribePointer,
  subscribePointerKind,
} from "@/components/site/pointer-clock";
import { motionAllowed, subscribeMotion } from "@/lib/motion/pause";
import "./arri.css";

/**
 * Arri, Arrha's mascot: one amber five-point star whose points are its head, arms and legs,
 * the star alone, its arms ending in rounded points (no mittens, boots or band). Hand-drawn SVG, no
 * raster and no fetched file: the v2 drawing (design/v4/character-arri/v2, ported part by part
 * in arri-art.tsx) composed per state below.
 *
 * Each state is one key pose: arm shapes, a lean, a mood for the face, and what the points
 * hold. That pose is also the still under reduced motion, while the site's motion is paused,
 * and after the landing's pause control stops. With motion allowed, arri.css adds an entrance
 * and a small loop on named parts (a blink, a breath, a wave, the thumb on the phone). Every
 * loop pauses while Arri is off screen.
 *
 * Decorative only: always aria-hidden. Phone screens are pictures; real controls stay HTML.
 */

/** The counter scene's beats. */
export const ARRI_STORY_STATES = [
  "idle",
  "peek",
  "greeting",
  "sealing",
  "timekeeping",
  "refusing",
  "releasing",
  "dozing",
] as const;

/** One mode per page hero (docs/design-v4-plan.md, "Arri on every page"). */
export const ARRI_PAGE_MODES = [
  "choosing",
  "explaining",
  "guarding",
  "inspecting",
  "building",
  "stargazing",
  "posing",
  "reading",
  "signing",
  "greeting",
  "lost",
] as const;

/** The landing's scroll moments around the story. */
export const ARRI_GESTURES = ["hush", "waving", "pointing", "shrugging"] as const;

export const ARRI_STATES = [
  ...ARRI_STORY_STATES,
  "choosing",
  "explaining",
  "guarding",
  "inspecting",
  "building",
  "stargazing",
  "posing",
  "reading",
  "signing",
  "lost",
  ...ARRI_GESTURES,
] as const;
export type ArriState = (typeof ARRI_STATES)[number];
/** The same set, by its page-facing name. */
export type ArriMode = ArriState;
export type ArriFraming = "full" | "closeup";
export type { PhoneScreen };

export interface ArriProps {
  /** What Arri is doing. Default: idle (one arm waving, a slight lean). */
  state?: ArriState;
  /** Alias of `state`, for page heroes: `<Arri mode="inspecting" />`. Wins over `state`. */
  mode?: ArriMode;
  /**
   * "full" (default): the whole figure. "closeup": face, points and the prop fill the frame
   * (the top of the head point and the legs are cropped), for a phone held up to the viewer.
   */
  framing?: ArriFraming;
  /** The phone's screen in choosing and explaining. Defaults: choice, approve. */
  screen?: PhoneScreen;
  /** Mirror the figure, for an Arri at the left edge looking right ("right") or the reverse. Default: right. */
  facing?: "left" | "right";
  /** Width in px. Height follows the drawing (470:500 full, 452:418 close up), set as attributes so the space is reserved before paint. Under 32 px a simplified glyph is drawn. */
  size?: number;
  /**
   * Where the gold ring is: on the right wrist (default). "throw", in the sealing pose: the ring
   * swings up off the wrist and is let go 0.7 s in, so a scene's own flying ring takes over;
   * its still (reduced motion, paused) is the ring already gone. "away": a scene shows it
   * elsewhere, so Arri wears none.
   */
  ring?: "wrist" | "throw" | "away";
  /**
   * "pointer": the eyes, and a little the head, follow the mouse, and the brows lift when it
   * comes near. Only with a fine pointer, motion allowed (no reduced motion, site not paused)
   * and Arri on screen; otherwise Arri looks as drawn. Reads the shared pointer source
   * (components/site/pointer-clock.ts). Default "none".
   */
  look?: "pointer" | "none";
  /** Draw the soft glow behind Arri. Default true above 32 px. */
  glow?: boolean;
  className?: string;
}

/** The full frame and the close-up crop, as viewBox strings (Arri v2: 500 by 470, and 418 by 452). */
export const VIEW = `${String(FRAME.x)} ${String(FRAME.y)} ${String(FRAME.w)} ${String(FRAME.h)}`;
export const VIEW_CLOSEUP = `${String(CLOSE.x)} ${String(CLOSE.y)} ${String(CLOSE.w)} ${String(CLOSE.h)}`;
/**
 * The v1 close-up frame, kept only for the landing's lone phone (components/landing/close-steps,
 * which draws the v1 `Phone` from arri-props in it). New code uses VIEW_CLOSEUP.
 */
export const VIEW_CLOSE = "-70 -60 140 150";

/* ---------- the tiny glyph (under 32 px): the star and two eyes ---------- */

const TINY_VIEW = "-112 -120 224 214";
const TINY_ARM = "M-30 6C-24-22-15-50-11-62C-7-75 7-75 11-62C15-50 24-22 30 6Z";
const TINY_LEG = "M-29 6C-23-20-15-42-12-52C-8-64 8-64 12-52C15-42 23-20 29 6Z";
const TINY_LIMBS: [number, string][] = [
  [0, TINY_ARM],
  [72, TINY_ARM],
  [-72, TINY_ARM],
  [144, TINY_LEG],
  [-144, TINY_LEG],
];

function Tiny() {
  return (
    <g transform="translate(0 -12) rotate(-4)">
      {TINY_LIMBS.map(([a, d]) => (
        <path key={a} d={d} transform={`rotate(${String(a)}) scale(1.08)`} fill="#f2a541" />
      ))}
      <circle r="38" fill="#f2a541" />
      <ellipse cx="-13" cy="-3" rx="8" ry="11" fill="#342019" />
      <ellipse cx="13" cy="-3" rx="8" ry="11" fill="#342019" />
    </g>
  );
}

/**
 * The gold seal ring on its own, for scenes that show it away from Arri's wrist. `bezel` "top"
 * shows the seal above the band; "front" puts a small seal on the band's near side. Drawn in
 * a 26 by 10 box around 0 0 at r = 13.
 */
export function RingGlyph({ r = 13, bezel = "top" }: { r?: number; bezel?: "top" | "front" }) {
  const k = r / 13;
  return (
    <g transform={`scale(${String(k)})`}>
      <ellipse rx="13" ry="5.2" fill="none" stroke="#6b3c0e" strokeWidth="5.4" />
      <ellipse rx="13" ry="5.2" fill="none" stroke="#ffd27a" strokeWidth="2.6" />
      <g transform={bezel === "top" ? undefined : "translate(0 10.4) scale(.62)"}>
        <path d="M-5-12H5L9-8V-2L5 2H-5L-9-2V-8Z" fill="#6b3c0e" />
        <path d="M-4-10.5H4L7.2-7.5V-2.5L4 .5H-4L-7.2-2.5V-7.5Z" fill="#ffd27a" />
        <path d="M0-8 2.6-5 0-2-2.6-5Z" fill="#6b3c0e" />
      </g>
    </g>
  );
}

/* ---------- the poses ---------- */

const SCREEN_ART: Record<PhoneScreen, ArtScreen> = {
  choice: "choosing",
  approve: "approving",
  held: "surprised",
  released: "pleased",
};

interface Pose {
  mood: Mood;
  left?: ArmKey;
  right?: ArmKey;
  lean?: number;
  /** The right heel lifts. */
  raised?: boolean;
  /** Behind the hands. */
  prop?: ReactNode;
  /** The arm ends, rounded star points (the ring draws nothing since 20 Dec). */
  hands: (ring: boolean) => ReactNode;
}

const holdLeft = <Hand side="l" x={135} y={326} a={106} type="grip" s={0.88} />;
const holdRight = (ring: boolean) => (
  <>
    <Hand side="r" x={363} y={332} a={-118} type="grip" s={0.88} />
    {ring ? <Bracelet x={378} y={319} a={42} s={0.84} /> : null}
  </>
);
const restRight = <Hand side="r" x={366} y={239} a={-135} type="rest" s={0.91} />;
/** The waving right point, in its own group so CSS can swing it. */
const waveRight = (ring: boolean, a = 33, s = 0.97, ra = 33, rs = 0.92) => (
  <g className="arri-wave">
    <Hand side="r" x={403} y={139} a={a} type="open" s={s} />
    {ring ? <Bracelet x={400} y={143} a={ra} s={rs} /> : null}
  </g>
);

const POSES: Record<Exclude<ArriState, "choosing" | "explaining">, Pose> = {
  idle: {
    mood: "idle",
    left: "low",
    right: "wave",
    raised: true,
    lean: -4,
    hands: (ring) => (
      <>
        <Hand side="l" x={89} y={206} a={-76} type="rest" s={0.93} />
        {waveRight(ring)}
      </>
    ),
  },
  peek: {
    mood: "peek",
    left: "low",
    right: "wave",
    lean: -17,
    hands: (ring) => (
      <>
        <Hand side="l" x={89} y={206} a={-59} type="rest" s={0.92} />
        {waveRight(ring)}
      </>
    ),
  },
  greeting: {
    mood: "greeting",
    left: "low",
    right: "wave",
    raised: true,
    lean: -8,
    prop: <Flight />,
    hands: (ring) => (
      <>
        <Hand side="l" x={90} y={210} a={-94} type="rest" s={0.92} />
        <g className="arri-wave">
          <Hand side="r" x={404} y={137} a={19} type="open" s={1.05} />
          {ring ? <Bracelet x={399} y={142} a={32} s={0.95} /> : null}
        </g>
      </>
    ),
  },
  // Sealing casts the ring: with ring="throw" it leaves the wrist (arri.css), and from the cast
  // to the release the amount wears it (ring="away").
  sealing: {
    mood: "sealing",
    left: "point",
    right: "proud",
    lean: -9,
    hands: (ring) => (
      <>
        <Hand side="l" x={86} y={175} a={-84} type="point" s={0.81} />
        {restRight}
        {ring ? (
          <g className="arri-throw">
            <Bracelet x={377} y={231} a={30} s={0.92} />
          </g>
        ) : null}
      </>
    ),
  },
  timekeeping: {
    mood: "timekeeping",
    left: "low",
    right: "proud",
    hands: () => (
      <>
        <Hand side="l" x={89} y={206} a={-79} type="rest" s={0.91} />
        {restRight}
      </>
    ),
  },
  // "Sorry, can't": one open palm out at the chest, the other arm low; sad, never cross.
  refusing: {
    mood: "refusing",
    left: "low",
    right: "proud",
    lean: 3,
    hands: () => (
      <>
        <Hand side="l" x={89} y={206} a={-82} type="rest" s={0.9} />
        <Hand side="r" x={368} y={236} a={-12} type="open" s={0.95} />
      </>
    ),
  },
  releasing: {
    mood: "releasing",
    left: "point",
    right: "wave",
    lean: -10,
    hands: (ring) => (
      <>
        <Hand side="l" x={86} y={175} a={-74} type="open" s={0.9} />
        {waveRight(ring)}
      </>
    ),
  },
  dozing: {
    mood: "dozing",
    lean: 10,
    prop: <Zzz />,
    hands: (ring) => (
      <>
        {holdLeft}
        {holdRight(ring)}
      </>
    ),
  },
  guarding: {
    mood: "guarding",
    lean: 2,
    // The guarded ring is the shield's own insignia, so none on the wrist.
    prop: <Shield />,
    hands: () => (
      <>
        {holdLeft}
        <Hand side="r" x={366} y={329} a={-131} type="grip" s={0.94} />
      </>
    ),
  },
  inspecting: {
    mood: "inspecting",
    left: "point",
    lean: -4,
    prop: (
      <>
        <Ledger />
        <Magnifier />
      </>
    ),
    hands: (ring) => (
      <>
        <Hand side="l" x={86} y={180} a={-57} type="rest" s={1.04} />
        <Hand side="r" x={384} y={336} a={-24} type="grip" s={0.85} />
        {ring ? <Bracelet x={388} y={340} a={12} s={0.8} /> : null}
      </>
    ),
  },
  building: {
    mood: "building",
    prop: <Laptop />,
    hands: (ring) => (
      <>
        <g className="arri-type-l">
          <Hand side="l" x={122} y={326} a={152} type="grip" s={0.83} />
        </g>
        <g className="arri-type-r">
          <Hand side="r" x={373} y={326} a={-160} type="grip" s={0.83} />
          {ring ? <Bracelet x={381} y={318} a={35} s={0.91} /> : null}
        </g>
      </>
    ),
  },
  stargazing: {
    mood: "stargazing",
    left: "up",
    prop: (
      <>
        <Telescope />
        <Spark x={447} y={40} s={1.35} />
        <Spark x={386} y={60} s={0.7} />
        <Spark x={102} y={29} s={0.61} />
      </>
    ),
    hands: (ring) => (
      <>
        <Hand side="l" x={88} y={121} a={-16} type="point" s={0.88} />
        <Hand side="r" x={354} y={322} a={-41} type="grip" s={0.85} />
        {ring ? <Bracelet x={375} y={321} a={40} s={0.86} /> : null}
      </>
    ),
  },
  posing: {
    mood: "posing",
    left: "low",
    right: "proud",
    lean: 5,
    prop: (
      <>
        <Spark x={101} y={83} s={0.92} />
        <Spark x={418} y={134} s={1.14} />
        <Spark x={445} y={165} s={0.53} />
      </>
    ),
    hands: (ring) => (
      <>
        <Hand side="l" x={84} y={212} a={-57} type="open" s={0.9} />
        {restRight}
        {ring ? <Bracelet x={375} y={230} a={31} s={0.94} /> : null}
      </>
    ),
  },
  reading: {
    mood: "reading",
    lean: 3,
    prop: <Parchment signed={false} />,
    hands: (ring) => (
      <>
        {holdLeft}
        {holdRight(ring)}
      </>
    ),
  },
  signing: {
    mood: "signing",
    prop: <Parchment signed />,
    hands: (ring) => (
      <>
        {holdLeft}
        {holdRight(ring)}
      </>
    ),
  },
  lost: {
    mood: "lost",
    lean: 5,
    prop: (
      <>
        <MapArt />
        <Question />
      </>
    ),
    hands: (ring) => (
      <>
        {holdLeft}
        {holdRight(ring)}
      </>
    ),
  },
  hush: {
    mood: "hush",
    right: "proud",
    lean: -13,
    hands: (ring) => (
      <>
        <HushArm />
        {restRight}
        {ring ? <Bracelet x={377} y={231} a={30} s={0.92} /> : null}
      </>
    ),
  },
  waving: {
    mood: "greeting",
    left: "low",
    right: "wave",
    raised: true,
    lean: -6,
    hands: (ring) => (
      <>
        <Hand side="l" x={90} y={210} a={-94} type="rest" s={0.92} />
        {waveRight(ring, 19, 1.05, 32, 0.95)}
      </>
    ),
  },
  pointing: {
    mood: "greeting",
    left: "point",
    right: "proud",
    lean: -9,
    hands: (ring) => (
      <>
        <g className="arri-point">
          <Hand side="l" x={86} y={175} a={-84} type="point" s={0.81} />
        </g>
        {restRight}
        {ring ? <Bracelet x={377} y={231} a={30} s={0.92} /> : null}
      </>
    ),
  },
  shrugging: {
    mood: "surprised",
    left: "up",
    right: "wave",
    hands: (ring) => (
      <>
        <Hand side="l" x={88} y={121} a={-16} type="open" s={0.88} />
        {waveRight(ring)}
      </>
    ),
  },
};

/** The phone poses: both points on the phone, the screen by step. */
function phonePose(screen: PhoneScreen, close: boolean): Pose {
  const art = SCREEN_ART[screen];
  const t = close ? "rotate(-5 250 338)" : "translate(38 50) scale(.85) rotate(-5 250 338)";
  return {
    mood: art,
    prop: (
      <g transform={t}>
        <PhoneArt screen={art} data={screen} />
      </g>
    ),
    hands: (ring) => (
      <g transform={t}>
        <PhoneGrip screen={art} ring={ring} />
      </g>
    ),
  };
}

export function Arri({
  state: stateProp = "idle",
  mode,
  framing = "full",
  screen,
  facing = "right",
  size = 96,
  ring = "wrist",
  look = "none",
  glow,
  className,
}: ArriProps) {
  const state = mode ?? stateProp;
  const ref = useRef<SVGSVGElement>(null);
  const uid = `arri-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const tiny = size < 32;
  const close = framing === "closeup" && !tiny;
  const showGlow = (glow ?? !tiny) && !close;
  const phone = state === "choosing" || state === "explaining";
  const shown: PhoneScreen | undefined = phone
    ? (screen ?? (state === "choosing" ? "choice" : "approve"))
    : undefined;
  const pose = shown ? phonePose(shown, close) : POSES[state as keyof typeof POSES];

  // Pause every loop while Arri is off screen (and resume when it comes back). With
  // look="pointer", follow the shared pointer only while on screen and allowed to move.
  const follows = look === "pointer" && !tiny;
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    let visible = false;
    let off: (() => void) | null = null;
    const rest = () => {
      el.style.removeProperty("--lx");
      el.style.removeProperty("--ly");
      delete el.dataset.near;
    };
    const follow = ({ x, y }: { x: number; y: number }) => {
      const r = el.getBoundingClientRect();
      // The eyes sit a little above the middle of the full frame, near the top of a close-up.
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height * (close ? 0.42 : 0.47);
      const dx = x - cx;
      const dy = y - cy;
      const reach = Math.max(r.width, 120) * 1.6;
      const clamp = (v: number) => Math.max(-1, Math.min(1, v));
      el.style.setProperty("--lx", clamp(dx / reach).toFixed(3));
      el.style.setProperty("--ly", clamp(dy / reach).toFixed(3));
      if (Math.hypot(dx, dy) < Math.max(r.width, 120) * 0.75) el.dataset.near = "";
      else delete el.dataset.near;
    };
    const sync = () => {
      const on = follows && visible && motionAllowed() && pointerFine();
      if (on && !off) off = subscribePointer(follow);
      if (!on && off) {
        off();
        off = null;
        rest();
      }
    };
    const io = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? false;
      el.dataset.play = visible ? "on" : "off";
      sync();
    });
    io.observe(el);
    const offMotion = follows ? subscribeMotion(sync) : null;
    const offKind = follows ? subscribePointerKind(sync) : null;
    return () => {
      io.disconnect();
      offMotion?.();
      offKind?.();
      off?.();
    };
  }, [follows, close]);

  const frame = close ? CLOSE : FRAME;
  return (
    <svg
      ref={ref}
      className={`arri${className ? ` ${className}` : ""}`}
      data-arri={state}
      data-ring={ring}
      data-framing={close ? "closeup" : "full"}
      data-facing={facing === "left" ? "left" : undefined}
      data-screen={phone ? (screen ?? undefined) : undefined}
      data-gaze={tiny ? undefined : gazeOf(pose.mood)}
      data-tiny={tiny ? "" : undefined}
      data-look={follows ? "pointer" : undefined}
      data-small={!tiny && size <= 160 ? "" : undefined}
      viewBox={tiny ? TINY_VIEW : close ? VIEW_CLOSEUP : VIEW}
      width={size}
      height={Math.round(size * (tiny ? 214 / 224 : frame.h / frame.w))}
      aria-hidden="true"
      focusable="false"
    >
      {tiny ? (
        <Tiny />
      ) : (
        <ArtDefs prefix={uid}>
          {showGlow ? (
            <>
              <defs>
                <radialGradient id={`${uid}-glow`}>
                  <stop offset="0" stopColor="#f2a541" stopOpacity=".34" />
                  <stop offset=".55" stopColor="#f2a541" stopOpacity=".1" />
                  <stop offset="1" stopColor="#f2a541" stopOpacity="0" />
                </radialGradient>
              </defs>
              <circle className="arri-glow" cx="250" cy="226" r="226" fill={`url(#${uid}-glow)`} />
            </>
          ) : null}
          {/* Facing left mirrors the actor only; arri.css flips each label and seal back. */}
          <g
            className="arri-mirror"
            transform={facing === "left" ? "translate(500 0) scale(-1 1)" : undefined}
          >
            <g className="arri-enter">
              {close ? null : <Ground />}
              <g className="arri-rig" transform={`rotate(${String(pose.lean ?? 0)} 250 229)`}>
                <g className="arri-turn">
                  <g className="arri-breathe">
                    {close ? null : (
                      <>
                        <Leg side="l" />
                        <Leg side="r" raised={pose.raised ?? false} />
                      </>
                    )}
                    <Arm side="l" pose={pose.left ?? "reachL"} />
                    <Arm side="r" pose={pose.right ?? "reachR"} />
                    <Body />
                    <Face mood={pose.mood} />
                    <g className="arri-prop">{pose.prop}</g>
                    <g className="arri-hands">{pose.hands(ring !== "away")}</g>
                  </g>
                </g>
              </g>
            </g>
          </g>
        </ArtDefs>
      )}
    </svg>
  );
}
