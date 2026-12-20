import { SeaCanvas } from "./sea/sea";

/**
 * The public site's night (or dawn) behind every page in the site frame, after the arrha.app
 * holding page: a lighter grey-blue sky band over the top of the screen, many tiny stars in it,
 * the far shore and its small lights where the sky meets the water (no drawn line), and the sea
 * below. Fixed, decorative (aria-hidden). The sky is static SVG with presentation attributes, no
 * style attributes (CSP style-src 'self').
 *
 * The sea (sea/sea.tsx) is real water: a small WebGL surface with ripples and swell in
 * perspective, the sky's sheen and the shore lights' reflections broken by the ripples, over a
 * still frame of the same sea that shows without JS, under reduced motion, while paused, and
 * without WebGL.
 *
 * Motion (chrome.css, "backdrop"): the stars twinkle in six groups at different rhythms,
 * compositor-only; the sea moves at most 30 frames a second. Both stop under reduced motion and
 * when the site is paused. The stars stay small and dim, so Arri is always the brightest star
 * on the page.
 */

/** A small deterministic random (mulberry32), so the server and every visit draw the same sky. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GROUPS = 6;
const STARS_PER_GROUP = 13;
/** The sky's drawing: wide, so a phone's narrow slice still has stars across it. */
const SKY_W = 1600;
const SKY_H = 320;

const STAR_GROUPS = (() => {
  const rnd = seeded(20261229);
  return Array.from({ length: GROUPS }, () =>
    Array.from({ length: STARS_PER_GROUP }, () => {
      const y = Math.pow(rnd(), 1.25) * (SKY_H - 16) + 4;
      return {
        x: Math.round(rnd() * SKY_W * 10) / 10,
        y: Math.round(y * 10) / 10,
        r: Math.round((0.55 + Math.pow(rnd(), 2.2) * 0.95) * 100) / 100,
        o: Math.round((0.35 + rnd() * 0.45) * 100) / 100,
      };
    }),
  );
})();

/** The far shore: low hills, a dome and two thin towers, very faint against the sky. */
const SHORE =
  "M0 40V30C120 26 200 22 320 25S520 31 640 27 760 18 840 20V14a24 24 0 0 1 48 0v6c60 0 120 4 190 7l6-18 6 18c80 2 160-3 260-5s200 4 300 6 180-6 260-4 120 3 190 2L2400 27V40Z";

export function SiteBackdrop() {
  return (
    <div className="backdrop" aria-hidden="true">
      <div className="bd-sky">
        {STAR_GROUPS.map((stars, g) => (
          <svg
            key={g}
            className={`bd-stars bd-tw${g + 1}`}
            viewBox={`0 0 ${SKY_W} ${SKY_H}`}
            preserveAspectRatio="xMidYMid slice"
            focusable="false"
          >
            {stars.map((s, i) => (
              <circle key={i} cx={s.x} cy={s.y} r={s.r} fillOpacity={s.o} />
            ))}
          </svg>
        ))}
      </div>
      <svg className="bd-shore" viewBox="0 0 2400 40" preserveAspectRatio="none" focusable="false">
        <path d={SHORE} />
      </svg>
      <span className="bd-lights">
        {Array.from({ length: 9 }, (_, i) => (
          <i key={i} className={`bd-light bd-l${i + 1}`} />
        ))}
      </span>
      <div className="bd-sea">
        <SeaCanvas />
      </div>
    </div>
  );
}
