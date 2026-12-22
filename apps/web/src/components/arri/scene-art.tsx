import { useId } from "react";

/**
 * Flat vector set pieces for the counter scene, in Arri's language: a few geometric shapes,
 * flat fills, one soft glow at most. All decorative (aria-hidden by their parents).
 */

/** The booking page "photo": Hotel Galata at blue hour, with a conical tower behind it. */
export function HotelPhoto() {
  const sky = `cs-sky-${useId().replace(/:/g, "")}`;
  return (
    <svg
      className="cs-photo"
      viewBox="0 0 320 220"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={sky} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1b3550" />
          <stop offset=".62" stopColor="#4d6f86" />
          <stop offset="1" stopColor="#e9a866" />
        </linearGradient>
      </defs>
      <rect width="320" height="220" fill={`url(#${sky})`} />
      <circle cx="252" cy="44" r="2" fill="#fff6dc" />
      <circle cx="210" cy="26" r="1.4" fill="#fff6dc" opacity=".8" />
      <circle cx="70" cy="34" r="1.6" fill="#fff6dc" opacity=".7" />
      {/* the tower behind */}
      <path d="M222 150V78l-9-4 22-44 22 44-9 4v72Z" fill="#2a4258" />
      <rect x="222" y="86" width="26" height="5" fill="#1f3447" />
      <rect x="230" y="98" width="4" height="8" rx="2" fill="#f2c27a" />
      <rect x="238" y="98" width="4" height="8" rx="2" fill="#f2c27a" opacity=".6" />
      {/* domes far right */}
      <path d="M262 160c0-18 12-28 26-28s26 10 26 28Z" fill="#33506a" />
      <rect x="300" y="104" width="4" height="56" fill="#33506a" />
      {/* the hotel */}
      <rect x="40" y="70" width="168" height="150" fill="#efe3cf" />
      <rect x="40" y="62" width="168" height="10" fill="#d8c6a8" />
      <rect x="34" y="58" width="180" height="6" rx="2" fill="#c9b18c" />
      {Array.from({ length: 4 }, (_, row) =>
        Array.from({ length: 6 }, (_, col) => {
          const lit = (row * 7 + col * 3) % 5 !== 0;
          return (
            <g key={`${String(row)}-${String(col)}`}>
              <rect
                x={52 + col * 26}
                y={80 + row * 28}
                width="16"
                height="20"
                rx="8"
                fill={lit ? "#f6c676" : "#5d7184"}
              />
              <rect x={50 + col * 26} y={99 + row * 28} width="20" height="3" fill="#d8c6a8" />
            </g>
          );
        }),
      )}
      <rect x="96" y="194" width="56" height="26" rx="2" fill="#3b2a1e" />
      <path d="M84 188h80l-6 8H90Z" fill="#1f5f59" />
      <rect x="118" y="198" width="12" height="22" fill="#f6c676" />
      <rect x="0" y="212" width="320" height="8" fill="#1a2733" />
    </svg>
  );
}

/** The quiet skyline behind the stage: domes, minarets and a conical tower. */
export function Skyline() {
  return (
    <svg
      className="cs-skyline"
      viewBox="0 0 1440 220"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
      focusable="false"
    >
      <path
        className="cs-skyline-far"
        d="M0 220V170h60v-24h40v24h50l6-30 6 30h40c0-30 22-46 48-46s48 16 48 46h30v-60h6v60h70v-34h60v34h40l4-70 4 70h60c0-24 18-38 40-38s40 14 40 38h120v-40h50v40h70l5-40 5 40h50c0-36 26-54 56-54s56 18 56 54h40v-70h6v70h70v-28h80v28h50H1440V220Z"
      />
      <path
        className="cs-skyline-near"
        d="M0 220v-26h120v-14h80v14h220V128l-12-5 28-58 28 58-12 5v66h180c0-20 14-30 32-30s32 10 32 30h220v-20h90v20h160v-12h120v12h110H1440V220Z"
      />
      <path className="cs-water" d="M0 210h1440v10H0Z" />
    </svg>
  );
}

export function Bell() {
  return (
    <svg className="cs-bell" viewBox="0 0 40 30" aria-hidden="true" focusable="false">
      <rect x="18" y="2" width="4" height="5" rx="2" fill="#ffd27a" />
      <path d="M5 24C5 14 12 7 20 7S35 14 35 24Z" fill="#ffd27a" />
      <path
        d="M9 20C10 15 14 11 19 10"
        stroke="#fff3d6"
        strokeWidth="2.4"
        fill="none"
        strokeLinecap="round"
      />
      <rect x="1" y="24" width="38" height="5" rx="2.5" fill="#6b3c0e" />
    </svg>
  );
}

export function KeyTag() {
  return (
    <svg className="cs-key" viewBox="0 0 24 48" aria-hidden="true" focusable="false">
      <circle cx="12" cy="4" r="3" fill="none" stroke="#c9b28a" strokeWidth="2" />
      <path d="M12 7v10" stroke="#c9b28a" strokeWidth="2" />
      <rect x="3" y="17" width="18" height="26" rx="4" fill="#1f5f59" />
      <text
        aria-hidden="true"
        x="12"
        y="35"
        textAnchor="middle"
        fontSize="9"
        fontWeight="700"
        fill="#f5f5f5"
      >
        204
      </text>
    </svg>
  );
}

/** The ring as it sits around an amount in the guest's wallet (big, flat, with the seal on top). */
export function SceneRing() {
  return (
    <svg className="cs-ring-art" viewBox="0 0 160 82" aria-hidden="true" focusable="false">
      <ellipse cx="80" cy="48" rx="74" ry="29" fill="none" stroke="#6b3c0e" strokeWidth="7" />
      <ellipse cx="80" cy="48" rx="74" ry="29" fill="none" stroke="#ffd27a" strokeWidth="3.4" />
      <path d="M72 4h16l6 6v8l-6 6H72l-6-6v-8Z" fill="#6b3c0e" />
      <path d="M73.5 5.5h13l4.5 4.5v6l-4.5 4.5h-13L69 16v-6Z" fill="#ffd27a" />
      <path d="M80 8.5l3.5 4.5L80 17.5 76.5 13Z" fill="#6b3c0e" />
    </svg>
  );
}
