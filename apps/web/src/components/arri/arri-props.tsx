/**
 * Arri v1's props, in the v1 rig's coordinates (centre 0 0, body radius 36, ground at y 70).
 * Arri itself now draws the v2 set (arri-art.tsx, motion in arri.css). This file stays for the
 * `PhoneScreen` type and the v1 `Phone`, which the landing's close-up steps still draw alone
 * when Arri is hidden; its screen styles are in arri-props-v1.css.
 *
 * Text on the props is decoration inside an aria-hidden figure; the page says it in words.
 */
import { useT } from "@/lib/i18n/client";
import "./arri-props-v1.css";

export const P = {
  base: "#ffc629",
  dark: "#c88a1f",
  light: "#ffe590",
  boot: "#9c5214",
  ink: "#2a1606",
  shine: "#fffaea",
  gold: "#ffe27a",
  goldEdge: "#6b3c0e",
  night: "#0a0a0a",
  nightEdge: "#333333",
  glass: "#1c1c1c",
  text: "#f5f5f5",
  muted: "#a3a3a3",
  sea: "#3ddc84",
  danger: "#ff6b6b",
  paper: "#f5f5f5",
  paperEdge: "#a3a3a3",
} as const;

export type PhoneScreen = "choice" | "approve" | "held" | "released";

// Decorative text: hidden on its own too, not only through the drawing (Android QA round 2).
const ui = { fontWeight: 650, fontFamily: "inherit", "aria-hidden": true } as const;

/** The seal octagon of the gold ring, centred on 0 0, radius about 9 at k = 1. */
function Seal({ k = 1 }: { k?: number }) {
  return (
    <g transform={`scale(${String(k)})`}>
      <path d="M-5-9H5L9-5V5L5 9H-5L-9 5V-5Z" fill={P.goldEdge} />
      <path d="M-4-7.5H4L7.5-4V4L4 7.5H-4L-7.5 4V-4Z" fill={P.gold} />
      <path d="M0-4.5 3.4 0 0 4.5-3.4 0Z" fill={P.goldEdge} />
    </g>
  );
}

/** A star point pressing the phone screens: it moves between targets in CSS. */
function Thumb() {
  return (
    <g className="arri-thumb">
      <g className="arri-thumb-press">
        <ellipse cx="1" cy="1.6" rx="5.6" ry="7.4" fill={P.dark} />
        <ellipse rx="5.4" ry="7.2" fill="#ffc629" />
        <ellipse cx="-1.6" cy="-3.4" rx="2" ry="1.3" fill={P.shine} opacity=".75" />
      </g>
    </g>
  );
}

function Screen({ screen }: { screen: PhoneScreen }) {
  const t = useT();
  switch (screen) {
    case "choice":
      return (
        <g className="arri-screen" data-screen="choice">
          <text x="0" y="-21" fontSize="4.4" textAnchor="middle" fill={P.muted} {...ui}>
            {t("Who are you?")}
          </text>
          <g className="arri-btn-a">
            <rect x="-17" y="-15" width="34" height="12" rx="3.5" />
            <text x="-4" y="-7.4" fontSize="4.8" textAnchor="middle" {...ui}>
              {t("Desk")}
            </text>
          </g>
          <g className="arri-btn-b">
            <rect x="-17" y="1" width="34" height="12" rx="3.5" />
            <text x="-4" y="8.6" fontSize="4.8" textAnchor="middle" {...ui}>
              {t("Guest")}
            </text>
          </g>
          <Thumb />
        </g>
      );
    case "approve":
      return (
        <g className="arri-screen" data-screen="approve">
          <text x="-15" y="-23" fontSize="4.2" fill={P.muted} {...ui}>
            Hotel Galata
          </text>
          <text x="-15" y="-13" fontSize="8" fill={P.text} {...ui}>
            {t.number("200.00")}
          </text>
          <text x="-15" y="-5.5" fontSize="4.2" fill={P.muted} {...ui}>
            {t("until 22 Dec")}
          </text>
          <circle className="arri-passkey" cx="0" cy="12" r="10" fill="none" stroke={P.base} />
          <g className="arri-approve">
            <rect x="-17" y="6" width="34" height="12" rx="6" fill={P.base} />
            <text x="-4" y="13.8" fontSize="4.8" textAnchor="middle" fill={P.ink} {...ui}>
              {t("Approve")}
            </text>
          </g>
          <g className="arri-approved">
            <rect x="-17" y="6" width="34" height="12" rx="6" fill={P.sea} />
            <path
              d="M-5 12 -1.5 15.5 5.5 8.5"
              fill="none"
              stroke={P.night}
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
          <Thumb />
        </g>
      );
    case "held":
      return (
        <g className="arri-screen" data-screen="held">
          <text x="-15" y="-22" fontSize="4.2" fill={P.muted} {...ui}>
            {t("Your wallet")}
          </text>
          <text x="-16" y="-11.5" fontSize="7" fill={P.text} {...ui}>
            {t.number("500.00")}
          </text>
          <rect x="-16" y="-6" width="32" height="2.6" rx="1.3" fill={P.nightEdge} />
          <rect x="3.2" y="-6" width="12.8" height="2.6" rx="1.3" fill={P.base} />
          <text x="-16" y="5" fontSize="4.2" fill={P.base} {...ui}>
            {t("Held 200.00")}
          </text>
          <g className="arri-held-ring" transform="translate(0 15)">
            <ellipse rx="14" ry="5.2" fill="none" stroke={P.goldEdge} strokeWidth="3" />
            <ellipse rx="14" ry="5.2" fill="none" stroke={P.gold} strokeWidth="1.4" />
            <g transform="translate(0 -6)">
              <Seal k={0.42} />
            </g>
          </g>
          <text x="0" y="27" fontSize="4.2" textAnchor="middle" fill={P.muted} {...ui}>
            {t("still yours")}
          </text>
        </g>
      );
    case "released":
      return (
        <g className="arri-screen" data-screen="released">
          <text x="-15" y="-22" fontSize="4.2" fill={P.muted} {...ui}>
            {t("Your wallet")}
          </text>
          <text x="-16" y="-11.5" fontSize="7" fill={P.text} {...ui}>
            {t.number("360.00")}
          </text>
          <rect x="-16" y="-6" width="32" height="2.6" rx="1.3" fill={P.sea} />
          <g className="arri-free-tag" transform="translate(0 9)">
            <rect x="-15" y="-6" width="30" height="12" rx="6" fill={P.sea} opacity=".18" />
            <text x="0" y="1.6" fontSize="4.4" textAnchor="middle" fill={P.sea} {...ui}>
              {t("+60.00 free")}
            </text>
          </g>
          <text x="0" y="24" fontSize="4.2" textAnchor="middle" fill={P.muted} {...ui}>
            {t("140 to hotel")}
          </text>
        </g>
      );
  }
}

/** A phone, screen to the viewer. `at` places it; the screen swaps with a short entrance. */
export function Phone({
  screen,
  x,
  y,
  tilt = 0,
}: {
  screen: PhoneScreen;
  x: number;
  y: number;
  tilt?: number;
}) {
  return (
    <g
      className="arri-prop arri-phone"
      transform={`translate(${String(x)} ${String(y)}) rotate(${String(tilt)})`}
    >
      <rect x="-24.5" y="-38.5" width="50" height="78" rx="9" fill="#000" opacity=".28" />
      <rect x="-24" y="-39" width="48" height="77" rx="8.5" fill={P.nightEdge} />
      <rect x="-22" y="-37" width="44" height="73" rx="7" fill={P.night} />
      <rect x="-6" y="-34.6" width="12" height="2.6" rx="1.3" fill={P.nightEdge} />
      {/* glass reflection */}
      <path d="M-19-30 L-6-30 L-19-12Z" fill="#fff" opacity=".04" />
      <g key={screen}>
        <Screen screen={screen} />
      </g>
    </g>
  );
}

/** The magnifying glass, held in the right point (drawn inside its tip, upright). */
export function Magnifier() {
  return (
    <g className="arri-prop arri-magnifier">
      <path d="M-2-4 6-14" stroke={P.boot} strokeWidth="4.4" strokeLinecap="round" />
      <g transform="translate(13 -23)">
        <circle r="12" fill="#bfe3f0" opacity=".22" />
        <circle r="12" fill="none" stroke={P.goldEdge} strokeWidth="4.2" />
        <circle r="12" fill="none" stroke={P.gold} strokeWidth="2" />
        <path
          d="M-7-3A8 8 0 0 1-2-8"
          fill="none"
          stroke={P.shine}
          strokeWidth="2"
          strokeLinecap="round"
          opacity=".8"
        />
      </g>
    </g>
  );
}

/** One ledger line floating beside Arri, checked once inspected. */
export function LedgerLine() {
  const t = useT();
  return (
    <g className="arri-prop arri-ledger" transform="translate(78 -34)">
      <rect x="-26" y="-9" width="52" height="18" rx="5" fill={P.glass} stroke={P.nightEdge} />
      <circle cx="-15" cy="0" r="2.4" fill={P.sea} />
      <text x="-13" y="-1" fontSize="4.2" fill={P.text} {...ui}>
        {t("capture 140.00")}
      </text>
      <text x="-13" y="5" fontSize="3.2" fill={P.muted} {...ui}>
        {t("ledger 512 044")}
      </text>
      <g className="arri-ledger-check" transform="translate(19 0)">
        <circle r="5" fill={P.sea} />
        <path
          d="M-2.4 0 -.6 2 2.6-1.8"
          fill="none"
          stroke={P.night}
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </g>
  );
}

/** Code: the same in every language. */
const CODE = ["hold", ".authorize(200)"] as const;

/** A tiny laptop seen from behind, its lid toward the viewer, and the line Arri types. */
export function Laptop() {
  return (
    <g className="arri-prop arri-laptop">
      <path d="M-31 16Q-31 12-27 12H27Q31 12 31 16V52H-31Z" fill={P.nightEdge} />
      <path d="M-29 17Q-29 14-26 14H26Q29 14 29 17V51H-29Z" fill="#1c1c1c" />
      <g transform="translate(0 32)">
        <ellipse rx="7.5" ry="3" fill="none" stroke={P.goldEdge} strokeWidth="2.6" />
        <ellipse rx="7.5" ry="3" fill="none" stroke={P.gold} strokeWidth="1.2" />
      </g>
      <rect x="-38" y="51" width="76" height="6" rx="3" fill="#333333" />
      <rect x="-38" y="55" width="76" height="2" rx="1" fill="#000" opacity=".25" />
    </g>
  );
}

export function CodeLine({ clip }: { clip: string }) {
  return (
    <g className="arri-prop arri-code" transform="translate(46 -70)">
      <rect x="-34" y="-9" width="68" height="18" rx="5" fill={P.glass} stroke={P.nightEdge} />
      <defs>
        <clipPath id={clip}>
          <rect className="arri-code-reveal" x="-29" y="-6" width="58" height="12" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clip})`}>
        <text
          x="-29"
          y="1.8"
          fontSize="5"
          fill={P.text}
          {...ui}
          fontFamily="ui-monospace, monospace"
        >
          <tspan fill={P.base}>{CODE[0]}</tspan>
          {CODE[1]}
        </text>
      </g>
      <rect className="arri-caret" x="27" y="-4" width="1.4" height="7.6" fill={P.base} />
    </g>
  );
}

/** A brass telescope on Arri's left eye, pointing up and left; and the star it finds. */
export function Telescope() {
  return (
    <g className="arri-prop arri-telescope">
      <g transform="translate(-13 -5) rotate(-124) scale(1.3 -1.3)">
        <rect x="-5" y="-6" width="12" height="12" rx="3" fill={P.goldEdge} />
        <path d="M6-7.5H40L44-10V10L40 7.5H6Z" fill={P.boot} />
        <path d="M8-5.5H40V-2H8Z" fill={P.light} opacity=".35" />
        <rect x="44" y="-12" width="9" height="24" rx="3" fill={P.goldEdge} />
        <rect x="45.5" y="-10" width="6" height="20" rx="2" fill={P.gold} />
        <rect x="18" y="-9" width="4" height="18" rx="1.5" fill={P.gold} />
      </g>
    </g>
  );
}

export function Sparkle({ x, y, r = 7 }: { x: number; y: number; r?: number }) {
  return (
    <g className="arri-sparkle" transform={`translate(${String(x)} ${String(y)})`}>
      <path
        d={`M0-${String(r)}Q1 -1 ${String(r)} 0Q1 1 0 ${String(r)}Q-1 1 -${String(r)} 0Q-1-1 0-${String(r)}Z`}
        fill={P.gold}
      />
    </g>
  );
}

/** A long paper roll held open between both points; its lines scroll inside a clip. */
export function Scroll({ clip }: { clip: string }) {
  return (
    <g className="arri-prop arri-scroll">
      <defs>
        <clipPath id={clip}>
          <rect x="-24" y="22" width="48" height="58" />
        </clipPath>
      </defs>
      <rect x="-25" y="20" width="50" height="62" fill={P.paper} />
      <path d="M-25 20H25V24H-25Z" fill={P.paperEdge} opacity=".5" />
      <g clipPath={`url(#${clip})`}>
        <g className="arri-scroll-lines">
          {Array.from({ length: 14 }, (_, i) => (
            <rect
              key={i}
              x="-15"
              y={28 + i * 7}
              width={i % 4 === 3 ? 22 : 36}
              height="2.2"
              rx="1.1"
              fill={P.paperEdge}
            />
          ))}
        </g>
      </g>
      <rect x="-31" y="15" width="62" height="7" rx="3.5" fill={P.boot} />
      <rect x="-31" y="80" width="62" height="7" rx="3.5" fill={P.boot} />
      <rect x="-29" y="16" width="58" height="2" rx="1" fill={P.light} opacity=".35" />
    </g>
  );
}

/** A folded map: it starts upside down, Arri turns it and finds home. */
export function MapProp() {
  return (
    <g className="arri-prop arri-map" transform="translate(0 38)">
      <g className="arri-map-turn">
        <path d="M-36-21 -12-24 12-20 36-23V21L12 24-12 20-36 23Z" fill={P.paper} />
        <path d="M-12-24V20M12-20V24" stroke={P.paperEdge} strokeWidth="1.2" />
        <path d="M-12-24 12-20V24L-12 20Z" fill={P.paperEdge} opacity=".25" />
        <path
          d="M-27 12C-18 4-10 14-2 4S12-8 22-12"
          fill="none"
          stroke={P.danger}
          strokeWidth="1.8"
          strokeDasharray="3 2.4"
          strokeLinecap="round"
        />
        <g transform="translate(24 -13)">
          <path d="M-5 1 0-4 5 1V6H-5Z" fill={P.base} />
          <rect x="-1.2" y="2" width="2.4" height="4" fill={P.ink} />
        </g>
        <circle cx="-27" cy="12" r="2.4" fill={P.ink} />
      </g>
    </g>
  );
}

/** The gold ring held up as a shield, and the +61 (201 of the 200) that bounces off it. */
export function Shield() {
  return (
    <g className="arri-prop arri-shield">
      <g className="arri-shield-chip" transform="translate(70 -4)">
        <rect x="-11" y="-6.5" width="22" height="13" rx="6.5" fill={P.danger} />
        <text x="0" y="2.2" fontSize="6" textAnchor="middle" fill={P.night} {...ui}>
          +61
        </text>
      </g>
      <g transform="translate(40 2)">
        <g className="arri-shield-face">
          <circle r="21" fill={P.gold} opacity=".16" />
          <circle r="21" fill="none" stroke={P.goldEdge} strokeWidth="6.5" />
          <circle r="21" fill="none" stroke={P.gold} strokeWidth="3.2" />
          <path
            d="M-14-8A16 16 0 0 1-4-16"
            fill="none"
            stroke={P.shine}
            strokeWidth="2"
            strokeLinecap="round"
            opacity=".7"
          />
          <Seal k={0.9} />
        </g>
      </g>
    </g>
  );
}

/** Hush: one raised finger in front of the lips. */
export function HushFinger() {
  return (
    <g className="arri-prop arri-hush" transform="translate(1 9)">
      <rect
        x="-3.4"
        y="-11"
        width="6.8"
        height="17"
        rx="3.4"
        fill={P.dark}
        transform="translate(1 1)"
      />
      <rect x="-3.2" y="-11" width="6.4" height="17" rx="3.2" fill={P.light} />
      <ellipse cx="-1" cy="-7.5" rx="1.3" ry="2" fill={P.shine} opacity=".7" />
    </g>
  );
}
