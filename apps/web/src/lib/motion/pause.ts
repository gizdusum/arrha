/**
 * The site's pause control for motion (WCAG 2.2.2), remembered in this browser. Paused motion
 * behaves like reduced motion: smooth scrolling stops, scroll scrubs show their finished frame,
 * and CSS keyed on `html[data-motion="paused"]` ends every animation at its last frame. It also
 * sets `html[data-landing-motion="stopped"]`, which Arri's own CSS reads to hold its still key
 * pose (components/arri/arri.css). The door and the beta app use the landing's MotionToggle
 * (components/motion-toggle.tsx) for their loops; a paused site still holds there too, because
 * `data-motion="paused"` ends every animation.
 * `public/theme-init.js` applies the same key before the first paint.
 */
const KEY = "arrha-motion";
const listeners = new Set<() => void>();

export function readMotionPaused(): boolean {
  return document.documentElement.dataset.motion === "paused";
}

export function setMotionPaused(paused: boolean) {
  const root = document.documentElement;
  try {
    if (paused) window.localStorage.setItem(KEY, "paused");
    else window.localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: the choice lasts for this page.
  }
  if (paused) {
    root.dataset.motion = "paused";
    root.dataset.landingMotion = "stopped";
  } else {
    delete root.dataset.motion;
    if (root.dataset.landingMotion === "stopped") delete root.dataset.landingMotion;
  }
  for (const l of listeners) l();
}

export function subscribeMotion(listener: () => void): () => void {
  listeners.add(listener);
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  media.addEventListener("change", listener);
  return () => {
    listeners.delete(listener);
    media.removeEventListener("change", listener);
  };
}

/** Whether anything may move now: no reduced-motion preference and not paused. */
export function motionAllowed(): boolean {
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches && !readMotionPaused();
}
