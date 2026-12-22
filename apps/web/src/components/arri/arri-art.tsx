import { createContext, useContext, type ReactNode } from "react";
import { useT } from "@/lib/i18n/client";

/**
 * Arri v2's drawing, ported from its build-time drawing script (kept outside this repository,
 * Dec 2026). Every coordinate is the writer's own, in its 500 by 470 frame; nothing
 * here runs at build time and no SVG file is fetched.
 *
 * Parts are groups with stable class names (arri-leg-l, arri-arm-r, arri-face, arri-eye,
 * arri-hand-r, arri-ring, arri-prop, ...), so arri.css can move them. A part that CSS moves is
 * wrapped in a group of its own without a transform attribute, because a CSS transform would
 * replace the attribute's placement.
 *
 * Gradient ids carry a per-instance prefix (UrlContext), so several Arris on one page never
 * share or clash on a definition.
 */

/**
 * The full frame and the close-up crop (a phone held up to the viewer, legs hidden). The
 * writer's crop (61 101 378 347) cut off the head point, so at the sizes /app uses the star
 * read as a blob, and the phone ran past its lower edge; this one shows the point and the
 * whole phone.
 */
export const FRAME = { x: 0, y: 0, w: 500, h: 470 } as const;
export const CLOSE = { x: 41, y: 41, w: 418, h: 452 } as const;

export const INK = "#342019";
const EDGE = "#c28a00";
const HONEY = "#ffc629";
const RIM = "#ffea9c";
const TEAL = "#57c6b3";
const NAVY = "#262626";
const PAPER = "#fff5cf";
const MARK = "M3 20V9l7-5v4L6 11v9zm18 0V9l-7-5v4l4 3v9zM12 12l3 4-3 4-3-4z";

type Url = (name: Grad) => string;
type Grad = "amber" | "edge" | "tip" | "gold" | "iris" | "flush" | "bloom";
const UrlContext = createContext<Url>((n) => `url(#${n})`);
const useUrl = () => useContext(UrlContext);

/** The gradients, under the instance's prefix, and the context that resolves url(#...) to them. */
export function ArtDefs({ prefix, children }: { prefix: string; children: ReactNode }) {
  const id = (n: Grad) => `${prefix}-${n}`;
  const url: Url = (n) => `url(#${id(n)})`;
  return (
    <UrlContext.Provider value={url}>
      <defs>
        <radialGradient id={id("amber")} gradientUnits="userSpaceOnUse" cx="202" cy="154" r="270">
          <stop stopColor="#ffe27a" />
          <stop offset=".53" stopColor="#ffc629" />
          <stop offset=".87" stopColor="#f7b500" />
          <stop offset="1" stopColor="#dc9c00" />
        </radialGradient>
        <linearGradient id={id("edge")} x1=".19" y1="0" x2=".66" y2="1">
          <stop stopColor="#fff0b3" />
          <stop offset=".52" stopColor="#ffd23f" />
          <stop offset="1" stopColor="#cc9200" />
        </linearGradient>
        <radialGradient id={id("tip")} cx=".38" cy=".3" r=".85">
          <stop stopColor="#ffe680" />
          <stop offset=".6" stopColor="#ffc629" />
          <stop offset="1" stopColor="#f2b000" />
        </radialGradient>
        <linearGradient id={id("gold")} x2=".94" y2=".38">
          <stop stopColor="#cc9600" />
          <stop offset=".26" stopColor="#ffe680" />
          <stop offset=".52" stopColor="#fff4c2" />
          <stop offset=".7" stopColor="#ffd23f" />
          <stop offset="1" stopColor="#cc9600" />
        </linearGradient>
        <radialGradient id={id("iris")} cx=".3" cy=".23" r=".83">
          <stop stopColor="#442717" />
          <stop offset=".62" stopColor="#2b1918" />
          <stop offset="1" stopColor="#69351b" />
        </radialGradient>
        <radialGradient id={id("flush")}>
          <stop stopColor="#ed6028" stopOpacity=".6" />
          <stop offset="1" stopColor="#ef6b32" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={id("bloom")}>
          <stop stopColor="#a3ffe1" stopOpacity=".85" />
          <stop offset="1" stopColor="#50cebd" stopOpacity="0" />
        </radialGradient>
      </defs>
      {children}
    </UrlContext.Provider>
  );
}

/* ---------- primitives ---------- */

const at = (x: number, y: number, a = 0, s = 1) =>
  `translate(${String(x)} ${String(y)}) rotate(${String(a)}) scale(${String(s)})`;

function Line({ d, c, w, o }: { d: string; c: string; w: number; o?: number }) {
  return (
    <path
      d={d}
      fill="none"
      stroke={c}
      strokeWidth={w}
      strokeLinecap="round"
      strokeLinejoin="round"
      opacity={o}
    />
  );
}

function Label({
  x,
  y,
  size,
  color,
  weight = 700,
  children,
}: {
  x: number;
  y: number;
  size: number;
  color: string;
  weight?: number;
  children: string;
}) {
  return (
    // Decorative, like the whole drawing: hidden on its own too, so no tree reads "hold(200)".
    <text
      aria-hidden="true"
      x={x}
      y={y}
      textAnchor="middle"
      fontFamily="system-ui, sans-serif"
      fontSize={size}
      fontWeight={weight}
      fill={color}
    >
      {children}
    </text>
  );
}

/** The Arrha mark, centred on x y. Its own group, so a mirrored Arri can flip it back. */
function Seal({
  x,
  y,
  scale,
  color = INK,
}: {
  x: number;
  y: number;
  scale: number;
  color?: string;
}) {
  return (
    <g transform={`translate(${String(x)} ${String(y)})`}>
      <g className="arri-seal">
        <path d={MARK} fill={color} transform={`scale(${String(scale)}) translate(-12 -12)`} />
      </g>
    </g>
  );
}

export function Spark({ x, y, s }: { x: number; y: number; s: number }) {
  return (
    <g transform={at(x, y, 0, s)}>
      <g className="arri-spark">
        <path d="M0-17Q2-2 13 0Q2 2 0 17Q-2 2-13 0Q-2-2 0-17" fill="#ffeaa0" />
      </g>
    </g>
  );
}

/* ---------- the figure ---------- */

const BODY =
  "M147 195C149 165 173 168 184 142L223 62C237 32 249 23 266 26C288 30 291 56 295 76L311 136C318 158 340 156 349 184C370 240 347 311 311 339Q289 359 269 349Q248 338 228 350Q202 363 180 337C145 298 126 238 147 195Z";

export function Body() {
  const url = useUrl();
  return (
    <g className="arri-body">
      <path d={BODY} fill={url("amber")} />
      <path
        d="M171 163C185 150 197 113 223 62C237 32 249 23 266 26C277 28 283 35 286 45C271 29 251 31 238 54L199 126Q185 160 171 163Z"
        fill={RIM}
      />
      <path
        d="M275 30Q289 37 295 76L311 136Q314 147 325 154Q310 153 304 135L287 68Q284 45 275 30Z"
        fill="#f0b000"
      />
      <Line d="M231 76L239 60Q249 40 261 42" c="#ffe896" w={5} o={0.7} />
      <path d="M211 352Q231 342 246 338Q265 338 292 353L268 341Q247 330 211 352Z" fill="#f5b800" />
    </g>
  );
}

export function Leg({ side, raised = false }: { side: "l" | "r"; raised?: boolean }) {
  const url = useUrl();
  const left = side === "l";
  const geom = left
    ? "M143 234Q145 277 134 322L126 372Q126 397 148 394Q170 390 227 351Q245 340 256 342L229 261Z"
    : raised
      ? "M353 230Q354 262 379 296L408 344Q411 369 381 375Q335 380 274 353Q250 341 230 340L275 254Z"
      : "M353 230Q350 270 365 317L383 373Q388 395 356 395Q329 391 271 350Q257 340 243 342L271 262Z";
  const shade = left
    ? "M126 373L134 322Q141 298 142 273Q146 293 139 325L134 373Z"
    : raised
      ? "M399 345L376 292L404 338Z"
      : "M382 371L364 315Q356 286 354 262Q349 293 361 332L373 378Z";
  return (
    <g className={`arri-leg-${side}`}>
      <path d={geom} fill={url("amber")} />
      <path d={shade} fill={left ? "#ffd665" : EDGE} />
    </g>
  );
}

/** Each arm: an outer contour, its own underside, and a rim light. Bends are real curves. */
const ARMS = {
  low: [
    "M186 142C170 167 123 168 76 183L86 232Q124 236 146 274L196 233Z",
    "M86 232Q124 236 146 274L144 258Q127 229 85 220Z",
    "M80 186Q140 168 157 166",
  ],
  wave: [
    "M307 124C319 162 357 146 387 113L427 149C409 203 380 236 353 274L303 227Z",
    "M427 149C409 203 380 236 353 274L358 253Q405 192 417 144Z",
    "M336 149Q363 145 386 120",
  ],
  point: [
    "M181 145Q167 164 85 150L69 196Q103 209 149 272L202 201Z",
    "M69 196Q103 209 149 272L145 252L76 186Z",
    "M93 153L146 157",
  ],
  proud: [
    "M309 137Q321 155 382 166Q412 172 402 208Q394 243 356 269L323 240L341 211L308 199Z",
    "M402 208Q392 242 356 269L350 261Q388 228 402 208Z",
    "M328 155L378 168",
  ],
  reachL: [
    "M185 141C166 172 65 147 69 208Q73 252 112 312L133 347L168 305C117 258 103 195 154 241L172 231Z",
    "M69 208Q73 252 112 312L133 347L139 338Q89 264 69 208Z",
    "M80 190Q96 168 148 167",
  ],
  reachR: [
    "M309 126C317 163 430 133 429 197Q428 244 391 326L380 353L337 320C383 245 396 183 345 238L308 228Z",
    "M429 197Q428 244 391 326L380 353L371 345Q414 265 429 197Z",
    "M333 152Q397 155 413 178",
  ],
  up: [
    "M184 143Q151 174 105 101L61 129Q89 215 150 276L197 210Z",
    "M61 129Q89 215 150 276L147 258Q98 203 70 128Z",
    "M109 110Q136 147 163 150",
  ],
} as const;
export type ArmKey = keyof typeof ARMS;

export function Arm({ side, pose }: { side: "l" | "r"; pose: ArmKey }) {
  const url = useUrl();
  const [d, under, rim] = ARMS[pose];
  return (
    <g className={`arri-arm-${side}`}>
      <path d={d} fill={url("amber")} />
      {/* The underside is the arm's inner contour against the body: kept light, so at small
          sizes it reads as shade, not a seam. */}
      <path className="arri-arm-under" d={under} fill="#e6a800" />
      <Line d={rim} c={RIM} w={4} o={0.74} />
    </g>
  );
}

/* ---------- face ---------- */

export type Mood =
  | "idle"
  | "peek"
  | "greeting"
  | "sealing"
  | "timekeeping"
  | "refusing"
  | "releasing"
  | "dozing"
  | "hush"
  | "choosing"
  | "approving"
  | "surprised"
  | "pleased"
  | "guarding"
  | "inspecting"
  | "building"
  | "stargazing"
  | "posing"
  | "reading"
  | "signing"
  | "lost";

const FOCUS: readonly Mood[] = [
  "choosing",
  "approving",
  "building",
  "reading",
  "signing",
  "lost",
  "sealing",
];
const LOOKS: Partial<Record<Mood, [number, number]>> = {
  inspecting: [7, 4],
  guarding: [7, 0],
  stargazing: [-5, -5],
  peek: [-6, 2],
  greeting: [1, -3],
};

/** Where the eyes look: down at what Arri holds, or out at the viewer. */
export function gazeOf(mood: Mood): "down" | "out" {
  const look = LOOKS[mood] ?? [0, FOCUS.includes(mood) ? 6 : 0];
  return look[1] > 3 ? "down" : "out";
}

/**
 * Arri is never angry (owner rule): no brow set lowers the inner ends into a V. "soft" is the
 * everyday arch, "sad" lifts the inner ends (the ∧ of a sorry face) for a refusal, and "calm"
 * sits nearly level for guarding: determined but kind. Left and right are the viewer's; a
 * negative left angle and a positive right angle raise the inner ends.
 */
export type BrowSet = "soft" | "sad" | "calm";
export const BROWS: Record<BrowSet, { l: number; r: number; lift: [number, number] }> = {
  soft: { l: -14, r: 11, lift: [39, 46] },
  sad: { l: -24, r: 24, lift: [33, 36] },
  calm: { l: -5, r: 4, lift: [40, 43] },
};
export function browSetOf(mood: Mood): BrowSet {
  if (mood === "refusing") return "sad";
  if (mood === "guarding") return "calm";
  return "soft";
}

function Eye({ side, mood }: { side: "l" | "r"; mood: Mood }) {
  const url = useUrl();
  const left = side === "l";
  const x = left ? 207 : 288;
  const y = left ? 222 : 218;
  const closed =
    mood === "pleased" ||
    mood === "dozing" ||
    mood === "releasing" ||
    (left && mood === "posing") ||
    (!left && mood === "stargazing");
  const big = mood === "surprised" || mood === "lost";
  const look = LOOKS[mood] ?? [0, FOCUS.includes(mood) ? 6 : 0];
  const brows = BROWS[browSetOf(mood)];
  const tilt = left ? brows.l : brows.r;
  const lift = big ? 50 : brows.lift[left ? 0 : 1];
  return (
    <>
      <g transform={at(x + look[0], y + look[1], left ? 4 : 6)}>
        {/* arri-gaze follows the pointer (arri.css); arri-eye blinks inside it. */}
        <g className="arri-gaze">
          <g className={closed ? "arri-eye-shut" : "arri-eye"}>
            {closed ? (
              <Line
                d={mood === "dozing" ? "M-16 1Q-2 15 16 0" : "M-14 5Q0-12 14 4"}
                c={INK}
                w={7.5}
              />
            ) : (
              <>
                <ellipse rx={big ? 19 : 16} ry={big ? 26 : 23} fill={url("iris")} />
                <ellipse cx="-4" cy="-9" rx="5.6" ry="6.4" fill="#fffae9" />
              </>
            )}
          </g>
        </g>
      </g>
      <g
        className={`arri-brow arri-brow-${side}`}
        data-tilt={tilt}
        transform={at(x, y - lift, tilt, closed ? 0.86 : 1)}
      >
        {/* Lifts when the pointer comes near (arri.css). */}
        <g className="arri-brow-lift">
          <path d="M-19 3C-14-8 6-10 16-3C23 2 18 9 12 6Q-3 0-16 7Q-21 9-19 3Z" fill={INK} />
        </g>
      </g>
    </>
  );
}

function Mouth({ mood }: { mood: Mood }) {
  switch (mood) {
    case "greeting":
    case "pleased":
    case "posing":
    case "idle":
      return (
        <>
          <path d="M-21-6C-24-14-17-10-7-9Q7-8 18-15C28-19 22 11 4 14Q-12 17-21-6Z" fill={INK} />
          <path d="M-12 7Q-4-2 13 7Q2 20-12 7" fill="#ed7852" />
        </>
      );
    case "surprised":
    case "lost":
    case "dozing":
    case "hush":
      return <ellipse cx="1" rx="9" ry={mood === "surprised" ? 13 : 8} fill={INK} />;
    // Sorry, not cross: a small downturned mouth.
    case "refusing":
      return <Line d="M-10 5Q0-2 11 5" c={INK} w={5.5} />;
    // Calm and kind: a gentle, closed smile.
    case "guarding":
      return <Line d="M-12-1Q0 6 13-1" c={INK} w={6} />;
    case "sealing":
    case "choosing":
    case "reading":
      return <Line d="M-9 0Q1 6 13 -3" c={INK} w={6} />;
    case "peek":
    case "timekeeping":
    case "releasing":
    case "approving":
    case "inspecting":
    case "building":
    case "stargazing":
    case "signing":
      return <Line d="M-16-3Q-2 15 18-8" c={INK} w={7} />;
  }
}

export function Face({ mood }: { mood: Mood }) {
  const url = useUrl();
  const focus = FOCUS.includes(mood);
  const tilt =
    mood === "guarding"
      ? "translate(0 -15)"
      : mood === "refusing"
        ? "translate(0 5) rotate(-4 249 218)"
        : mood === "dozing"
          ? "rotate(12 249 218)"
          : mood === "surprised"
            ? "translate(-4 -9) rotate(-6 249 218)"
            : mood === "pleased"
              ? "translate(0 -6) rotate(5 249 218)"
              : focus
                ? "translate(1 -7)"
                : "rotate(-3 249 218)";
  const brows = browSetOf(mood);
  return (
    // arri-head follows the pointer a little (arri.css); the face keeps its drawn tilt inside.
    <g className="arri-head">
      <g className="arri-face" data-brows={brows} transform={tilt}>
        <ellipse cx="178" cy="251" rx="27" ry="15" fill={url("flush")} />
        <ellipse cx="319" cy="246" rx="27" ry="15" fill={url("flush")} />
        <Eye side="l" mood={mood} />
        <Eye side="r" mood={mood} />
        {mood === "refusing" ? (
          // One small tear-glint under the eye: sorry, not cross.
          <g className="arri-tear" transform="translate(194 252)">
            <path d="M0-9Q6 0 6 4A6 6 0 0 1-6 4Q-6 0 0-9Z" fill="#bfe8ff" opacity=".92" />
            <ellipse cx="-2" cy="3" rx="1.6" ry="2.2" fill="#fff" opacity=".9" />
          </g>
        ) : null}
        <g
          className="arri-mouth"
          transform={at(250, 252, focus ? 4 : -3, mood === "pleased" ? 0.82 : 1)}
        >
          <Mouth mood={mood} />
        </g>
      </g>
    </g>
  );
}

/* ---------- hands and the seal ring ---------- */

/**
 * Arri wears no bracelet (owner, 20 Dec: the star alone, no mittens, boots or band). Kept so the
 * poses and scenes that place it need no change; it draws nothing.
 */
export function Bracelet(_: { x: number; y: number; a?: number; s?: number }) {
  return null;
}

type HandType = "open" | "point" | "grip" | "rest";

/**
 * The end of an arm: a rounded star point (owner, 20 Dec: no mittens). Local wrist at 0 0, the
 * point up (-y), so every pose places it where the mitten was. The type only sets its reach.
 */
const REACH: Record<HandType, number> = { open: 50, point: 54, grip: 40, rest: 44 };

export function Tip({ len = 46 }: { len?: number }) {
  const url = useUrl();
  const r = len;
  return (
    <>
      <path
        d={`M-27 8C-26-${String(r * 0.35)}-13-${String(r * 0.82)}-3-${String(r * 0.98)}Q0-${String(r)} 3-${String(r * 0.98)}C13-${String(r * 0.82)} 26-${String(r * 0.35)} 27 8Q0 16-27 8Z`}
        fill={url("tip")}
      />
      <Line
        d={`M-15-${String(r * 0.3)}Q-9-${String(r * 0.62)}-3-${String(r * 0.82)}`}
        c={RIM}
        w={4}
        o={0.7}
      />
    </>
  );
}

export function Hand({
  side,
  x,
  y,
  a,
  type,
  s = 1,
  mirror = side === "l",
}: {
  side: "l" | "r";
  x: number;
  y: number;
  a: number;
  type: HandType;
  s?: number;
  mirror?: boolean;
}) {
  return (
    <g className={`arri-hand-${side}`} transform={at(x, y, a, s) + (mirror ? " scale(-1 1)" : "")}>
      <Tip len={REACH[type]} />
    </g>
  );
}

/* ---------- the phone (choosing, explaining, the close-ups) ---------- */

export type ArtScreen = "choosing" | "approving" | "surprised" | "pleased";

function PhoneDisplay({ screen }: { screen: ArtScreen }) {
  const t = useT();
  const url = useUrl();
  if (screen === "choosing") {
    return (
      <>
        <Label x={250} y={317} size={13} color="#b0d1d7" weight={550}>
          {t("Choose a role")}
        </Label>
        <g className="arri-option-desk">
          <rect x="182" y="327" width="136" height="40" rx="12" fill="#f8cc51" />
          <Label x={239} y={353} size={16} color={INK}>
            {t("Front desk")}
          </Label>
        </g>
        <g className="arri-option-guest">
          <rect
            x="182"
            y="374"
            width="136"
            height="40"
            rx="12"
            fill="#393939"
            stroke="#6a6a6a"
            strokeWidth="1.5"
          />
          <Label x={239} y={400} size={16} color={PAPER}>
            {t("Guest")}
          </Label>
        </g>
      </>
    );
  }
  if (screen === "approving") {
    return (
      <>
        <Label x={250} y={321} size={15} color={PAPER}>
          Hotel Galata
        </Label>
        <Label x={250} y={350} size={21} color={PAPER}>
          {t("200 USDC")}
        </Label>
        <g className="arri-passkey">
          <ellipse cx="244" cy="386" rx="104" ry="62" fill={url("bloom")} className="arri-bloom" />
          <rect
            x="182"
            y="366"
            width="136"
            height="43"
            rx="13"
            fill={TEAL}
            stroke="#c9ffec"
            strokeWidth="2"
          />
          <ellipse cx="201" cy="385" rx="5" ry="5" fill="none" stroke="#272727" strokeWidth="3" />
          <Line d="M201 391V397" c="#272727" w={3} />
          <Label x={253} y={393} size={16} color="#222222">
            {t("Approve")}
          </Label>
        </g>
        <Spark x={182} y={365} s={0.58} />
        <Spark x={311} y={413} s={0.66} />
      </>
    );
  }
  const held = screen === "surprised";
  const tone = held ? "#ffd65c" : TEAL;
  return (
    <>
      <Seal x={250} y={319} scale={1.4} color={tone} />
      <Label x={250} y={360} size={20} color={PAPER}>
        {held ? t("200 USDC") : t("60 USDC")}
      </Label>
      <Label x={250} y={386} size={16} color={tone}>
        {held ? t("On hold") : t("Released")}
      </Label>
      <Line d="M205 403H295" c="#4f4f4f" w={4} />
      <Line d={held ? "M205 403H246" : "M205 403H295"} c={tone} w={4} />
    </>
  );
}

export function PhoneArt({ screen, data }: { screen: ArtScreen; data: string }) {
  return (
    <g className="arri-phone">
      <rect
        x="164"
        y="270"
        width="172"
        height="208"
        rx="28"
        fill="#161616"
        stroke="#5e5e5e"
        strokeWidth="4"
      />
      <rect x="172" y="278" width="156" height="191" rx="21" fill="#242424" />
      <rect x="224" y="285" width="52" height="7" rx="4" fill="#121212" />
      <Line d="M163 311V329" c="#9aafbf" w={3} />
      <g className="arri-screen" data-screen={data} key={screen}>
        <PhoneDisplay screen={screen} />
      </g>
    </g>
  );
}

/**
 * The phone held between two star points, one on each side (owner, 20 Dec: no mittens). `ring`
 * is kept for the callers; Arri wears no band.
 */
export function PhoneGrip({ screen }: { screen: ArtScreen; ring: boolean }) {
  const y = screen === "approving" ? 388 : 347;
  return (
    <>
      <g className="arri-hold-l" transform={at(122, 352, 84, 0.95)}>
        <Tip len={48} />
      </g>
      <g className="arri-hold-r" transform={at(378, 350 + (y - 347) * 0.64, -84, 0.95)}>
        <Tip len={48} />
      </g>
    </>
  );
}

/* ---------- props ---------- */

function Insignia({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  const url = useUrl();
  return (
    <g transform={at(x, y, 0, s)}>
      <path
        d="M-25-13L-14-23H14L25-13V13L14 23H-14L-25 13Z"
        fill={url("gold")}
        stroke="#763e13"
        strokeWidth="3"
      />
      <Seal x={0} y={0} scale={1.63} color="#643714" />
    </g>
  );
}

export function Flight() {
  return (
    <g className="arri-flight">
      <Line d="M421 54Q443 44 441 34M445 75L466 63" c="#ffe893" w={6} />
    </g>
  );
}

export function Shield() {
  const url = useUrl();
  return (
    <g transform="translate(0 12)">
      <g className="arri-shield">
        <g className="arri-shield-ring">
          <ellipse
            cx="258"
            cy="350"
            rx="88"
            ry="84"
            fill="#252525"
            stroke="#a26c1c"
            strokeWidth="15"
          />
          <ellipse
            cx="258"
            cy="346"
            rx="88"
            ry="84"
            fill="#3c3c3c"
            stroke={url("gold")}
            strokeWidth="12"
          />
          <ellipse cx="258" cy="346" rx="73" ry="69" fill="none" stroke="#65acaa" strokeWidth="2" />
          <Insignia x={258} y={272} s={0.94} />
        </g>
        <Line d="M223 345H293" c="#ffb694" w={8} />
        <Label x={258} y={386} size={25} color="#fff7db">
          +61
        </Label>
        <g className="arri-shield-hit">
          <Line d="M404 263L425 245M418 286L446 281M407 309L427 321" c="#f6a873" w={6} />
        </g>
      </g>
    </g>
  );
}

export function Ledger() {
  const t = useT();
  return (
    <g className="arri-ledger" transform="rotate(-4 262 335)">
      <rect
        x="157"
        y="288"
        width="210"
        height="102"
        rx="12"
        fill={NAVY}
        stroke="#686868"
        strokeWidth="3"
      />
      <Line d="M174 311H208M226 311H339M174 368H251" c="#8c8c8c" w={7} />
      <Label x={252} y={349} size={24} color={PAPER}>
        {t("140 USDC")}
      </Label>
      <g className="arri-ledger-check">
        <Line d="M318 369l6 6 12-16" c={TEAL} w={6} />
      </g>
    </g>
  );
}

export function Magnifier() {
  const url = useUrl();
  return (
    <g className="arri-magnifier">
      <Line d="M341 267L398 345" c="#482d21" w={23} />
      <path
        d="M341 267L398 345"
        fill="none"
        stroke={url("gold")}
        strokeWidth="15"
        strokeLinecap="round"
      />
      <ellipse
        cx="300"
        cy="214"
        rx="73"
        ry="73"
        fill="#82deda"
        fillOpacity=".13"
        stroke="#673f25"
        strokeWidth="14"
      />
      <ellipse
        cx="300"
        cy="211"
        rx="73"
        ry="73"
        fill="none"
        stroke={url("gold")}
        strokeWidth="10"
      />
      <Line d="M249 193Q260 166 291 159" c="#f2fffd" w={6} o={0.78} />
    </g>
  );
}

/** Code on the laptop: the same in every language. */
const CODE = "hold(200)";

export function Laptop() {
  return (
    <g className="arri-laptop">
      <path d="M104 398H402L443 428Q444 439 427 441H92Q73 441 75 429Z" fill="#787878" />
      <path d="M107 398H399L440 426H76Z" fill="#9dc6cc" />
      <rect x="118" y="410" width="259" height="9" rx="4" fill="#4a4a4a" />
      <rect x="219" y="426" width="79" height="7" rx="3" fill="#4c4c4c" />
      <rect
        x="130"
        y="278"
        width="248"
        height="133"
        rx="13"
        fill="#343434"
        stroke="#8c8c8c"
        strokeWidth="4"
      />
      <rect x="141" y="289" width="226" height="109" rx="8" fill="#1e1e1e" />
      <ellipse cx="156" cy="303" rx="3.5" ry="3.5" fill={HONEY} />
      <ellipse cx="169" cy="303" rx="3.5" ry="3.5" fill={TEAL} />
      <Line d="M156 321H245M160 376H209M223 376H293" c="#535353" w={6} />
      <g className="arri-code">
        <Label x={245} y={358} size={24} color={TEAL}>
          {CODE}
        </Label>
        <g className="arri-caret">
          <Line d="M310 337V361" c="#ffd255" w={4} />
        </g>
      </g>
    </g>
  );
}

export function Telescope() {
  const url = useUrl();
  return (
    <>
      <g className="arri-roof">
        <path d="M49 417H449V447H49Z" fill="#303030" />
        <Line d="M44 418H455" c="#7f7f7f" w={9} />
        <Line d="M87 433H143M244 433H331" c="#565656" w={4} />
      </g>
      <g className="arri-telescope">
        <Line d="M319 207L254 417M319 207L397 417M319 207L322 417" c="#764322" w={11} />
        <Line d="M318 212L253 414M321 210L399 414M321 211L322 414" c="#e7b445" w={5} />
        <g transform="rotate(-31 281 201)">
          <rect x="265" y="187" width="86" height="31" rx="6" fill="#404040" />
          <rect x="299" y="181" width="119" height="45" rx="5" fill="#585858" />
          <rect x="380" y="173" width="97" height="60" rx="6" fill="#363636" />
          <rect x="456" y="166" width="24" height="75" rx="7" fill={url("gold")} />
          <rect x="286" y="184" width="15" height="40" rx="6" fill={url("gold")} />
          <rect x="372" y="174" width="18" height="59" rx="5" fill={url("gold")} />
          <Line d="M321 189H365M399 183H447" c="#70b6b5" w={5} />
        </g>
        <ellipse cx="325" cy="211" rx="16" ry="16" fill={url("gold")} />
        <ellipse cx="325" cy="211" rx="7" ry="7" fill="#484848" />
      </g>
    </>
  );
}

export function Parchment({ signed }: { signed: boolean }) {
  return (
    <g className="arri-scroll" transform="rotate(-5 247 352)">
      <path
        d="M133 284H341Q363 284 363 301V400Q363 424 337 424H129Q144 412 144 386V303Z"
        fill="#ffea9e"
      />
      <rect x="130" y="278" width="246" height="25" rx="12" fill="#bb8335" />
      <rect x="128" y="274" width="241" height="21" rx="10" fill="#fff1bd" />
      <ellipse cx="136" cy="285" rx="9" ry="10" fill="#cf9a4a" />
      <g className="arri-scroll-lines">
        <Line d="M185 319H264M185 337H312M185 354H293M185 371H275" c="#b98740" w={6} />
      </g>
      <path d="M124 395H324Q315 415 335 424H132Q112 422 124 395Z" fill="#f4d677" />
      <Line d="M145 401H304" c="#ffefb7" w={4} />
      {signed ? (
        <g className="arri-signature">
          <ellipse cx="309" cy="385" rx="29" ry="29" fill="#974321" />
          <Insignia x={309} y={385} s={0.91} />
        </g>
      ) : (
        <path d="M300 391L345 346V391Z" fill="#dec064" />
      )}
    </g>
  );
}

export function MapArt() {
  return (
    <g transform="rotate(168 253 353)">
      <g className="arri-map">
        <path
          d="M141 286L221 307L291 278L366 295V420L291 404L219 430L141 411Z"
          fill="#ffeca7"
          stroke="#ad7a2f"
          strokeWidth="3"
        />
        <path d="M221 307L291 278V404L219 430Z" fill="#edca73" />
        <path
          d="M143 379Q191 346 213 369Q249 404 284 364Q318 327 365 344V372Q313 366 289 386Q249 422 208 393Q180 367 143 408Z"
          fill="#64afa8"
        />
        <path
          d="M178 334Q200 314 221 347Q245 372 271 341L306 318"
          fill="none"
          stroke="#9c4227"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray="3 9"
        />
        <path d="M283 318L306 296L329 318H323V334H292V318Z" fill="#a74720" />
        <ellipse cx="180" cy="335" rx="8" ry="8" fill="#4a4a4a" />
      </g>
    </g>
  );
}

export function Question() {
  return (
    <g className="arri-question">
      <Label x={396} y={114} size={70} color={RIM}>
        ?
      </Label>
    </g>
  );
}

/** Hush: the left arm comes across and one point rises to the lips. */
export function HushArm() {
  const url = useUrl();
  return (
    <g className="arri-hush">
      <path d="M99 306Q112 365 192 329L261 314L247 275L145 297Z" fill={url("amber")} />
      <Hand side="l" x={239} y={313} a={11} type="point" s={0.81} mirror={false} />
    </g>
  );
}

export function Zzz() {
  return (
    <g className="arri-zzz">
      <Line d="M382 118h22l-22 24h22" c={RIM} w={6} />
      <Line d="M418 70h28l-28 30h28" c={RIM} w={6} />
    </g>
  );
}

/** The ground shadow under the full figure. */
export function Ground() {
  return (
    <ellipse
      className="arri-ground"
      cx="250"
      cy="431"
      rx="122"
      ry="11"
      fill="#0e0e0e"
      opacity=".28"
    />
  );
}
