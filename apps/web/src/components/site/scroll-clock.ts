/**
 * One scroll clock for the whole public site (docs/design-v4-plan.md, scroll system v2): a
 * single requestAnimationFrame loop reads the scroll position once per frame and hands it to
 * every subscriber (the sky's dawn, the counter scene, the seal press, the close-up steps).
 *
 * - Passive: scroll and resize only wake the loop; it sleeps as soon as nothing moved and no
 *   subscriber asked for another frame (a spring still settling returns true).
 * - Lenis (site-chrome.tsx) moves the window's scroll position itself, so this reads the same
 *   smoothed position the page shows.
 * - Subscribers read cached layout (measure on resize, not per frame) and write CSS custom
 *   properties, so a frame costs no forced layout.
 */
/** Return true to ask for another frame (a spring still settling). */
export type Tick = (frame: { y: number; vh: number; dt: number; moved: boolean }) => unknown;

const subs = new Set<Tick>();
let raf = 0;
let lastY = Number.NaN;
let lastVh = 0;
let lastT = 0;

function run(t: number) {
  raf = 0;
  const y = window.scrollY;
  const vh = window.innerHeight;
  const dt = lastT ? Math.min(0.05, (t - lastT) / 1000) : 1 / 60;
  const moved = y !== lastY || vh !== lastVh;
  lastY = y;
  lastVh = vh;
  lastT = t;
  let more = false;
  for (const s of subs) if (s({ y, vh, dt, moved }) === true) more = true;
  if (more || moved) raf = requestAnimationFrame(run);
  else lastT = 0;
}

/** Ask for a frame (scroll, resize, or a subscriber that changed its own layout). */
export function wakeClock(): void {
  if (!raf && subs.size > 0) raf = requestAnimationFrame(run);
}

function onEvent() {
  wakeClock();
}

export function subscribeClock(tick: Tick): () => void {
  if (subs.size === 0) {
    window.addEventListener("scroll", onEvent, { passive: true });
    window.addEventListener("resize", onEvent, { passive: true });
  }
  subs.add(tick);
  lastY = Number.NaN;
  wakeClock();
  return () => {
    subs.delete(tick);
    if (subs.size === 0) {
      window.removeEventListener("scroll", onEvent);
      window.removeEventListener("resize", onEvent);
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    }
  };
}

/**
 * A critically damped spring that follows a target: the scroll gives the target, the spring
 * gives the value painted. Returns true while it is still moving.
 */
export interface Spring {
  x: number;
  v: number;
}
export function follow(s: Spring, target: number, dt: number, stiffness = 120): boolean {
  const damping = 2 * Math.sqrt(stiffness);
  const a = stiffness * (target - s.x) - damping * s.v;
  s.v += a * dt;
  s.x += s.v * dt;
  if (Math.abs(target - s.x) < 0.0005 && Math.abs(s.v) < 0.0005) {
    s.x = target;
    s.v = 0;
    return false;
  }
  return true;
}

/** Where an element's top sits in the document, for progress without a per-frame layout read. */
export function docTop(el: HTMLElement): number {
  return el.getBoundingClientRect().top + window.scrollY;
}

/** 0 to 1 across a scroll range, clamped. */
export function progress(y: number, start: number, length: number): number {
  return Math.min(1, Math.max(0, (y - start) / Math.max(1, length)));
}
