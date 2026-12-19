/**
 * One scroll clock for the whole site (design v4, scroll system v2): one passive scroll and
 * resize listener and at most one animation frame per change, shared by every scrub, parallax
 * and the dawn light, on the landing and the subpages alike. Lenis (site-chrome.tsx) moves the
 * real window scroll, so smooth and native scrolling feed the same clock.
 *
 * Subscribers get the scroll position and viewport height once when they join and then on each
 * frame that changed. Nothing runs while the tab is hidden.
 */
export interface ScrollFrame {
  y: number;
  vh: number;
}

type Tick = (f: ScrollFrame) => void;

const ticks = new Set<Tick>();
let frame = 0;

function read(): ScrollFrame {
  return { y: window.scrollY, vh: window.innerHeight };
}

function flush() {
  frame = 0;
  const f = read();
  for (const t of ticks) t(f);
}

function request() {
  if (!frame && !document.hidden) frame = requestAnimationFrame(flush);
}

function attach() {
  window.addEventListener("scroll", request, { passive: true });
  window.addEventListener("resize", request);
  document.addEventListener("visibilitychange", request);
}

function detach() {
  window.removeEventListener("scroll", request);
  window.removeEventListener("resize", request);
  document.removeEventListener("visibilitychange", request);
  cancelAnimationFrame(frame);
  frame = 0;
}

export function subscribeScroll(tick: Tick): () => void {
  if (ticks.size === 0) attach();
  ticks.add(tick);
  tick(read());
  return () => {
    ticks.delete(tick);
    if (ticks.size === 0) detach();
  };
}

/** Asks every subscriber to read again (after a layout change that is not a scroll). */
export function nudgeScroll() {
  request();
}
