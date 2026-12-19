"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import {
  CodeLine,
  HushFinger,
  Laptop,
  LedgerLine,
  Magnifier,
  MapProp,
  Phone,
  Scroll,
  Shield,
  Sparkle,
  Telescope,
  type PhoneScreen,
} from "./arri-props";
import "./arri.css";
import "./arri-modes.css";

/**
 * Arri, Arrha's mascot: one soft five-point star whose points are its head, arms and legs, with
 * mitten hands, tiny boots and the gold seal ring worn as a bracelet. Hand-drawn SVG, no raster.
 *
 * The drawing is a layered rig. Every limb is drawn three times (rim shadow, fill, and the
 * extremity layer with the mitten or boot), and all three copies read the same CSS custom
 * properties (`--ar` right arm angle, `--as` right arm reach, and so on), so one keyframe on the
 * root moves every layer in step. Poses and timings live in arri.css. Under
 * prefers-reduced-motion every state is a still key pose.
 *
 * Modes with props (arri-props.tsx) draw each prop as its own group in the body's coordinates and
 * pose the mittens to meet it (arri-modes.css). Every mode has an entrance, idle micro motion
 * (blink, breath, a small gesture) and a still key pose for reduced motion and the landing's
 * pause control.
 *
 * Decorative only: always aria-hidden. Animation pauses while the figure is off screen.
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
   * "full" (default): the whole figure. "closeup": face, mittens and the prop fill the frame
   * (the head point and the feet are cropped), for a phone held up to the viewer.
   */
  framing?: ArriFraming;
  /** The phone's screen in choosing and explaining. Defaults: choice, approve. */
  screen?: PhoneScreen;
  /** Mirror the figure, for an Arri at the left edge looking right ("right") or the reverse. Default: right. */
  facing?: "left" | "right";
  /** Width in px. Height follows the drawing (about 0.95 of the width). Under 32 px a simplified glyph is drawn. */
  size?: number;
  /**
   * Where the gold ring is: on the right wrist (default); "throw" swings it overhead once and lets
   * go (sealing in a scene); "away" means a scene shows it elsewhere.
   */
  ring?: "wrist" | "throw" | "away";
  /** Draw the soft glow behind Arri. Default true above 32 px. */
  glow?: boolean;
  className?: string;
}

const VIEW = "-112 -120 224 214";
const RATIO = 214 / 224;
export const VIEW_CLOSE = "-70 -60 140 150";
const RATIO_CLOSE = 150 / 140;

const C = {
  base: "#f2a541",
  dark: "#c8731f",
  light: "#ffd690",
  boot: "#9c5214",
  ink: "#2a1606",
  shine: "#fff8ea",
  cheek: "#e5702f",
  mitt: "#f6c472",
  gold: "#ffd27a",
  goldEdge: "#6b3c0e",
} as const;

/* One point of the star, drawn pointing up from the body centre. */
const ARM = "M-30 6C-24-22-15-50-11-62C-7-75 7-75 11-62C15-50 24-22 30 6Z";
/* The head is as long as the arms: one star, the same in every state. */
const HEAD = ARM;
const LEG = "M-29 6C-23-20-15-42-12-52C-8-64 8-64 12-52C15-42 23-20 29 6Z";

type LimbName = "head" | "arm-r" | "arm-l" | "leg-r" | "leg-l";
const ANGLE: Record<LimbName, number> = {
  head: 0,
  "arm-r": 72,
  "arm-l": -72,
  "leg-r": 144,
  "leg-l": -144,
};
const SHAPE: Record<LimbName, string> = {
  head: HEAD,
  "arm-r": ARM,
  "arm-l": ARM,
  "leg-r": LEG,
  "leg-l": LEG,
};

/** A limb's body shape, placed at its star angle; `.arri-pose` reads the limb's CSS pose. */
function Limb({ name, fill }: { name: LimbName; fill: string }) {
  return (
    <g className={`arri-${name}`} transform={`rotate(${String(ANGLE[name])})`}>
      <g className="arri-pose">
        <path d={SHAPE[name]} fill={fill} />
        {(name === "head" || name === "arm-l") && fill === C.base ? (
          <path
            className="arri-sheen"
            d="M-8-54C-6-62-3-66 1-67"
            fill="none"
            stroke={C.light}
            strokeWidth="4"
            strokeLinecap="round"
          />
        ) : null}
      </g>
    </g>
  );
}

/**
 * The tip of a limb in the extremity layer: follows the limb's angle and reach, then turns back
 * to the world so mittens and boots stay upright.
 */
function Tip({ name, cuff, children }: { name: LimbName; cuff?: ReactNode; children: ReactNode }) {
  return (
    <g className={`arri-${name}`} transform={`rotate(${String(ANGLE[name])})`}>
      <g className="arri-reach">
        <g transform={`rotate(${String(-ANGLE[name])})`}>
          <g className="arri-wrist">{children}</g>
        </g>
        {cuff}
      </g>
    </g>
  );
}

function Mitten({ flip = false }: { flip?: boolean }) {
  return (
    <g className="arri-mitten" transform={flip ? "scale(-1 1)" : undefined}>
      {/* three steps: the dark rim, the warm fill with its shaded underside, a highlight */}
      <ellipse cx="2" cy="1.2" rx="12.8" ry="11.8" fill={C.dark} />
      <ellipse cx="-9" cy="-8" rx="5.8" ry="6.8" transform="rotate(-28 -9 -8)" fill={C.dark} />
      <ellipse cx="0" cy="-1" rx="12" ry="11" fill={C.light} />
      <path
        d="M-11 2C-9 9-1 11 6 9C10 7.5 12 4 12 0C9 5 2 8-4 7C-7 6.5-9.5 5-11 2Z"
        fill={C.mitt}
      />
      <ellipse cx="-9" cy="-9" rx="5.4" ry="6.4" transform="rotate(-28 -9 -9)" fill={C.light} />
      <ellipse
        cx="-10.5"
        cy="-12"
        rx="1.8"
        ry="2.6"
        transform="rotate(-28 -10.5 -12)"
        fill={C.shine}
        opacity=".7"
      />
      <ellipse
        cx="-2"
        cy="-6.5"
        rx="4"
        ry="2.4"
        transform="rotate(-20 -2 -6.5)"
        fill={C.shine}
        opacity=".55"
      />
      <path
        d="M-6 7C-1 10 5 9 9 5"
        fill="none"
        stroke={C.dark}
        strokeWidth="1.8"
        strokeLinecap="round"
        opacity=".5"
      />
    </g>
  );
}

function Boot({ flip = false }: { flip?: boolean }) {
  return (
    <g transform={flip ? "translate(0 3) scale(-1 1)" : "translate(0 3)"}>
      <path d="M-11-8Q-11-12-7-12H3Q11-12 15-3Q17 2 15 5H-11Z" fill={C.boot} />
      <path d="M-12 4H16Q17 9 12 9H-9Q-12 9-12 4Z" fill={C.ink} opacity=".72" />
      <path d="M-7-9H2" stroke={C.dark} strokeWidth="2.4" strokeLinecap="round" />
    </g>
  );
}

/**
 * The gold seal ring: a band with a small octagonal bezel carrying the Arrha seal. `bezel`
 * "top" shows the seal above the band (the ring on its own); "front" puts a small seal on the
 * band's near side (worn as a bracelet).
 */
export function RingGlyph({ r = 13, bezel = "top" }: { r?: number; bezel?: "top" | "front" }) {
  const k = r / 13;
  return (
    <g transform={`scale(${String(k)})`}>
      <ellipse rx="13" ry="5.2" fill="none" stroke={C.goldEdge} strokeWidth="5.4" />
      <ellipse rx="13" ry="5.2" fill="none" stroke={C.gold} strokeWidth="2.6" />
      <g transform={bezel === "top" ? undefined : "translate(0 10.4) scale(.62)"}>
        <path d="M-5-12H5L9-8V-2L5 2H-5L-9-2V-8Z" fill={C.goldEdge} />
        <path d="M-4-10.5H4L7.2-7.5V-2.5L4 .5H-4L-7.2-2.5V-7.5Z" fill={C.gold} />
        <path d="M0-8 2.6-5 0-2-2.6-5Z" fill={C.goldEdge} />
      </g>
    </g>
  );
}

function Brows() {
  return (
    <g className="arri-brows" fill="none" stroke={C.ink} strokeWidth="2.6" strokeLinecap="round">
      <g className="arri-brow-l">
        <path d="M-18-17.5Q-13-21-7-18.5" />
      </g>
      <g className="arri-brow-r">
        <path d="M18-17.5Q13-21 7-18.5" />
      </g>
    </g>
  );
}

function Hourglass() {
  return (
    <g className="arri-hourglass" transform="translate(0 -26)">
      <g className="arri-hourglass-turn">
        <rect x="-11" y="-17" width="22" height="4.5" rx="2" fill={C.goldEdge} />
        <rect x="-11" y="12.5" width="22" height="4.5" rx="2" fill={C.goldEdge} />
        <path
          d="M-8-12.5H8C8-4 1-2 1 0C1 2 8 4 8 12.5H-8C-8 4-1 2-1 0C-1-2-8-4-8-12.5Z"
          fill="#e9f3f4"
        />
        <path
          className="arri-sand-top"
          d="M-5.5-8H5.5C4.5-4 1-2.5 0-1C-1-2.5-4.5-4-5.5-8Z"
          fill={C.base}
        />
        <path
          className="arri-sand-bottom"
          d="M-7 12.5H7C6 8 2 6.5 0 6.5C-2 6.5-6 8-7 12.5Z"
          fill={C.base}
        />
        <path d="M0-1V6" stroke={C.base} strokeWidth="1.2" className="arri-sand-stream" />
      </g>
    </g>
  );
}

function Lasso() {
  return (
    <g className="arri-lasso">
      <path
        d="M0-6C2-18 4-26 6-34"
        fill="none"
        stroke={C.goldEdge}
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <g transform="translate(6 -44)">
        <g className="arri-lasso-loop">
          <ellipse rx="26" ry="9" fill="none" stroke={C.goldEdge} strokeWidth="5.4" />
          <ellipse rx="26" ry="9" fill="none" stroke={C.gold} strokeWidth="2.6" />
        </g>
      </g>
    </g>
  );
}

function Eyes({ state }: { state: ArriState }) {
  const open = (
    <g className="arri-eyes-open">
      {[-12, 12].map((x) => (
        <g key={x} transform={`translate(${String(x)} -4)`}>
          <g className="arri-eye">
            <ellipse rx="5.8" ry="8.2" fill={C.ink} />
            <circle cx="2" cy="-3.2" r="2.3" fill={C.shine} />
          </g>
        </g>
      ))}
    </g>
  );
  const arc = (down: boolean) => (
    <g className={down ? "arri-eyes-shut" : "arri-eyes-happy"}>
      {[-12, 12].map((x) => (
        <path
          key={x}
          d={
            down
              ? `M${String(x - 6)} -4Q${String(x)} 2 ${String(x + 6)} -4`
              : `M${String(x - 6)} -1Q${String(x)} -10 ${String(x + 6)} -1`
          }
          fill="none"
          stroke={C.ink}
          strokeWidth="3.4"
          strokeLinecap="round"
        />
      ))}
    </g>
  );
  if (state === "releasing" || state === "posing") return arc(false);
  if (state === "dozing")
    return (
      <>
        {open}
        {arc(true)}
      </>
    );
  if (state === "refusing")
    return (
      <g>
        {open}
        {/* lids: the inner corners lower, a firm look */}
        <path d="M-19-13L-5-8V-17H-19Z" fill={C.base} />
        <path d="M19-13L5-8V-17H19Z" fill={C.base} />
        <path
          d="M-18-12.5L-6-8.5M18-12.5L6-8.5"
          stroke={C.ink}
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      </g>
    );
  return open;
}

function Mouth({ state }: { state: ArriState }) {
  const stroke = { fill: "none", stroke: C.ink, strokeWidth: 3, strokeLinecap: "round" as const };
  switch (state) {
    case "greeting":
    case "releasing":
    case "waving":
    case "posing":
      return <path d="M-7 7Q0 7 7 7Q6 16 0 16Q-6 16-7 7Z" fill={C.ink} />;
    case "peek":
    case "dozing":
    case "hush":
      return <ellipse cx="1" cy="10" rx="3" ry="3.6" fill={C.ink} />;
    case "lost":
      return <ellipse className="arri-mouth-lost" cx="0" cy="10" rx="3.4" ry="4.2" fill={C.ink} />;
    case "refusing":
      return <path d="M-6 11Q0 8 6 11" {...stroke} />;
    case "timekeeping":
    case "guarding":
    case "reading":
      return <path d="M-5 9Q0 12 5 9" {...stroke} />;
    case "shrugging":
      return <path d="M-7 10Q-3.5 7 0 10T7 10" {...stroke} />;
    case "inspecting":
    case "building":
      return <path d="M-4 9Q1 12 5 8" {...stroke} />;
    case "idle":
    case "sealing":
    case "choosing":
    case "explaining":
    case "stargazing":
    case "pointing":
      return <path d="M-6 7Q1 15 8 6" {...stroke} />;
  }
}

/**
 * Refusing: the two mittens cross in front of the chest, under the face. The arm points stay where
 * they are (bare, their mittens hidden), so the five points still read as the star.
 */
function FoldedArms({ ring }: { ring: boolean }) {
  const forearm = (d: string) => (
    <>
      <path d={d} fill="none" stroke={C.dark} strokeWidth="15" strokeLinecap="round" />
      <path d={d} fill="none" stroke={C.base} strokeWidth="11" strokeLinecap="round" />
    </>
  );
  return (
    <g className="arri-fold">
      {forearm("M-30 10Q-14 27 9 25")}
      <g transform="translate(12 24)">
        <ellipse cx="1.2" cy="1" rx="8.6" ry="7.8" fill={C.dark} />
        <ellipse rx="8.2" ry="7.4" fill={C.light} />
      </g>
      {forearm("M30 10Q14 29-9 27")}
      <g transform="translate(-12 26)">
        <ellipse cx="1.2" cy="1" rx="8.6" ry="7.8" fill={C.dark} />
        <ellipse rx="8.2" ry="7.4" fill={C.light} />
        <ellipse cx="-2.5" cy="-6.5" rx="3.4" ry="4" fill={C.light} />
      </g>
      {ring ? (
        <g transform="translate(20 15) rotate(62)">
          <g className="arri-ring">
            <RingGlyph r={7.5} bezel="front" />
          </g>
        </g>
      ) : null}
    </g>
  );
}

/**
 * Holding a phone: forearms come round from the body's sides to the phone's bottom corners, with
 * the thumbs toward the screen. The arm points stay star points (their own mittens hidden), as in
 * refusing, so the silhouette is still the star.
 */
/**
 * Holding the phone: a short forearm grows from each side point (the star's arm, angled down),
 * tapering to the mitten that grips the phone's edge. Drawn as filled shapes in the rim and
 * fill steps, the thickness of the star's own points near their tips.
 */
const FOREARM_R =
  "M30.9 6.6 32.6 8.0 33.9 9.4 34.9 10.8 35.7 12.3 36.2 14.0 36.5 15.8 36.5 18.0 36.1 20.6 35.3 23.4 34.1 26.5 32.4 29.8 30.2 33.4 39.8 40.6 42.9 36.6 45.5 32.7 47.7 28.7 49.5 24.8 50.7 20.8 51.5 16.7 51.7 12.5 51.2 8.4 50.1 4.3 48.3 0.4 46.0 -3.2 43.1 -6.6Z";
const FOREARM_L =
  "M-30.9 6.6 -32.6 8.0 -33.9 9.4 -34.9 10.8 -35.7 12.3 -36.2 14.0 -36.5 15.8 -36.5 18.0 -36.1 20.6 -35.3 23.4 -34.1 26.5 -32.4 29.8 -30.2 33.4 -39.8 40.6 -42.9 36.6 -45.5 32.7 -47.7 28.7 -49.5 24.8 -50.7 20.8 -51.5 16.7 -51.7 12.5 -51.2 8.4 -50.1 4.3 -48.3 0.4 -46.0 -3.2 -43.1 -6.6Z";

function HoldingArms({ ring }: { ring: boolean }) {
  // The root is rounded and sits inside the arm point, so the limb grows out of it seamlessly.
  const forearm = (d: string, x: number) => (
    <>
      <path d={d} fill={C.dark} transform="translate(2 2.5)" />
      <path d={d} fill={C.base} stroke={C.dark} strokeWidth="1.2" strokeLinejoin="round" />
      <circle cx={x} cy="0" r="9.6" fill={C.base} />
    </>
  );
  return (
    <g className="arri-hold">
      <g className="arri-hold-r">
        {forearm(FOREARM_R, 37)}
        {ring ? (
          <g transform="translate(46 17) rotate(70)">
            <g className="arri-ring">
              <RingGlyph r={7.5} bezel="front" />
            </g>
          </g>
        ) : null}
        <g transform="translate(35 40) rotate(-18) scale(.8)">
          <Mitten />
        </g>
      </g>
      <g className="arri-hold-l">
        {forearm(FOREARM_L, -37)}
        <g transform="translate(-35 40) rotate(18) scale(.8)">
          <Mitten flip />
        </g>
      </g>
    </g>
  );
}

function Zzz() {
  return (
    <g
      className="arri-zzz"
      fill="none"
      stroke={C.light}
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path className="arri-z1" d="M30-66h8l-8 9h8" />
      <path className="arri-z2" d="M44-86h10l-10 11h10" />
    </g>
  );
}

/** At 16 to 31 px: the star and two eyes, nothing else. */
function Tiny() {
  return (
    <g transform="translate(0 -12) rotate(-4)">
      {(Object.keys(ANGLE) as LimbName[]).map((n) => (
        <path
          key={n}
          d={SHAPE[n]}
          transform={`rotate(${String(ANGLE[n])}) scale(1.08)`}
          fill={C.base}
        />
      ))}
      <circle r="38" fill={C.base} />
      <ellipse cx="-13" cy="-3" rx="8" ry="11" fill={C.ink} />
      <ellipse cx="13" cy="-3" rx="8" ry="11" fill={C.ink} />
    </g>
  );
}

/** Props drawn between the face and the mittens (held in front, gripped by the mittens). */
function HeldProp({
  state,
  screen,
  uid,
}: {
  state: ArriState;
  screen: PhoneScreen | undefined;
  uid: string;
}) {
  switch (state) {
    case "choosing":
      return <Phone screen={screen ?? "choice"} x={0} y={60} tilt={-5} />;
    case "explaining":
      return <Phone screen={screen ?? "approve"} x={0} y={60} tilt={-7} />;
    case "reading":
      return <Scroll clip={`${uid}-scroll`} />;
    case "lost":
      return <MapProp />;
    case "guarding":
      return <Shield />;
    case "inspecting":
      return <LedgerLine />;
    case "stargazing":
      return (
        <>
          <Telescope />
          <Sparkle x={-72} y={-92} r={7} />
          <Sparkle x={70} y={-84} r={5} />
        </>
      );
    case "building":
      return <CodeLine clip={`${uid}-code`} />;
    case "posing":
      return <Sparkle x={44} y={-80} r={6} />;
    case "idle":
    case "peek":
    case "greeting":
    case "sealing":
    case "timekeeping":
    case "refusing":
    case "releasing":
    case "dozing":
    case "hush":
    case "waving":
    case "pointing":
    case "shrugging":
      return null;
  }
}

export function Arri({
  state: stateProp = "idle",
  mode,
  framing = "full",
  screen,
  facing = "right",
  size = 96,
  ring = "wrist",
  glow,
  className,
}: ArriProps) {
  const state = mode ?? stateProp;
  const ref = useRef<SVGSVGElement>(null);
  const uid = `arri-${useId().replace(/:/g, "")}`;
  const glowId = `${uid}-glow`;
  const tiny = size < 32;
  const close = framing === "closeup" && !tiny;
  const showGlow = (glow ?? !tiny) && !close;

  // Pause every loop while Arri is off screen (and resume when it comes back).
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => {
      el.dataset.play = entry?.isIntersecting ? "on" : "off";
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const limbs: LimbName[] = ["leg-l", "leg-r", "head", "arm-l", "arm-r"];

  return (
    <svg
      ref={ref}
      className={`arri${className ? ` ${className}` : ""}`}
      data-arri={state}
      data-ring={ring}
      data-framing={close ? "closeup" : "full"}
      data-facing={facing === "left" ? "left" : undefined}
      data-screen={
        state === "choosing" || state === "explaining" ? (screen ?? undefined) : undefined
      }
      data-tiny={tiny ? "" : undefined}
      viewBox={close ? VIEW_CLOSE : VIEW}
      width={size}
      height={Math.round(size * (close ? RATIO_CLOSE : RATIO))}
      aria-hidden="true"
      focusable="false"
    >
      {showGlow ? (
        <>
          <defs>
            <radialGradient id={glowId}>
              <stop offset="0" stopColor={C.base} stopOpacity=".42" />
              <stop offset=".55" stopColor={C.base} stopOpacity=".12" />
              <stop offset="1" stopColor={C.base} stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle className="arri-glow" cx="0" cy="-8" r="104" fill={`url(#${glowId})`} />
        </>
      ) : null}
      {tiny ? (
        <Tiny />
      ) : (
        <g className="arri-rig" transform={facing === "left" ? "scale(-1 1)" : undefined}>
          <g className="arri-enter">
            <ellipse
              className="arri-ground"
              cx="0"
              cy="70"
              rx="46"
              ry="6"
              fill="#000"
              opacity=".22"
            />
            <g className="arri-body">
              {/* rim: the whole silhouette in the dark step, nudged down and right */}
              <g transform="translate(3.5 4.5)">
                <circle r="36" fill={C.dark} />
                {limbs.map((n) => (
                  <Limb key={n} name={n} fill={C.dark} />
                ))}
              </g>
              {/* fill */}
              <circle r="36" fill={C.base} />
              {limbs.map((n) => (
                <Limb key={n} name={n} fill={C.base} />
              ))}
              {/* a soft rim light on the upper left, a shade step on the lower right */}
              <path
                className="arri-rim-light"
                d="M-33-10A35 35 0 0 1-12-33"
                fill="none"
                stroke={C.light}
                strokeWidth="3"
                strokeLinecap="round"
                opacity=".55"
              />
              <path
                d="M30 18A35 35 0 0 1 12 33"
                fill="none"
                stroke={C.dark}
                strokeWidth="4"
                strokeLinecap="round"
                opacity=".35"
              />
              {/* face */}
              <g className="arri-face">
                <ellipse cx="-22" cy="8" rx="6.4" ry="3.8" fill={C.cheek} opacity=".42" />
                <ellipse cx="22" cy="8" rx="6.4" ry="3.8" fill={C.cheek} opacity=".42" />
                <g className="arri-look">
                  <Eyes state={state} />
                </g>
                {state === "refusing" ? null : <Brows />}
                <Mouth state={state} />
              </g>
              {/* extremities */}
              <Tip name="leg-l">
                <Boot flip />
              </Tip>
              <Tip name="leg-r">
                <Boot />
              </Tip>
              {/* the held prop sits in front of the boots, behind the mittens */}
              <g className="arri-prop-in">
                <HeldProp state={state} screen={screen} uid={uid} />
              </g>
              <Tip name="arm-l">
                {state === "timekeeping" ? <Hourglass /> : null}
                <Mitten flip />
              </Tip>
              <Tip
                name="arm-r"
                cuff={
                  ring === "wrist" ? (
                    <g className="arri-ring">
                      <g transform="translate(0 15)">
                        <RingGlyph r={10.5} bezel="front" />
                      </g>
                    </g>
                  ) : null
                }
              >
                {state === "sealing" && ring !== "away" ? <Lasso /> : null}
                {state === "inspecting" ? <Magnifier /> : null}
                <Mitten />
              </Tip>
              {state === "refusing" ? <FoldedArms ring={ring === "wrist"} /> : null}
              {state === "dozing" ? <Zzz /> : null}
              {state === "choosing" || state === "explaining" ? (
                <HoldingArms ring={ring === "wrist"} />
              ) : null}
              {state === "building" ? <Laptop /> : null}
              {state === "hush" ? <HushFinger /> : null}
            </g>
          </g>
        </g>
      )}
    </svg>
  );
}
