import { motionAllowed } from "@/lib/motion/pause";

/**
 * Night (default) and dawn themes. The attribute `data-theme` on <html> selects the token set in
 * globals.css. `public/theme-init.js` sets it before the first paint from the same storage key,
 * so a reload never flashes the other theme.
 */

export type Theme = "night" | "dawn";

export const THEME_KEY = "arrha-theme";
/** The browser chrome colour per theme: each theme's `--bg`. */
export const THEME_COLOR: Record<Theme, string> = { night: "#050b12", dawn: "#e7eff1" };

export function readTheme(): Theme {
  if (typeof document === "undefined") return "night";
  return document.documentElement.dataset.theme === "dawn" ? "dawn" : "night";
}

export function subscribeTheme(onChange: () => void): () => void {
  const obs = new MutationObserver(onChange);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => obs.disconnect();
}

function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[theme]);
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Storage blocked: the theme still changes for this page.
  }
}

type ViewTransitionDoc = Document & {
  startViewTransition?: (update: () => void) => { finished: Promise<void> };
};

/** Where the sweep starts, in viewport pixels: the toggle that was pressed. */
export interface SweepOrigin {
  x: number;
  y: number;
}

/**
 * Switches the theme. Where the browser has view transitions and motion is allowed (no reduced
 * motion, the site not paused), the new theme sweeps out from the toggle as a widening circle
 * with a thin star-yellow scan edge and a brief faint grid in its wake (chrome.css, "theme
 * switch"). Otherwise it changes at once.
 */
export function setTheme(theme: Theme, origin?: SweepOrigin) {
  const doc = document as ViewTransitionDoc;
  if (!motionAllowed() || typeof doc.startViewTransition !== "function") {
    apply(theme);
    return;
  }
  const root = doc.documentElement;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const x = origin?.x ?? vw / 2;
  const y = origin?.y ?? 0;
  // The farthest corner, so the circle ends past every edge.
  const r = Math.hypot(Math.max(x, vw - x), Math.max(y, vh - y));
  root.style.setProperty("--sweep-x", `${Math.round(x)}px`);
  root.style.setProperty("--sweep-y", `${Math.round(y)}px`);
  root.style.setProperty("--sweep-r", `${Math.ceil(r) + 4}px`);
  root.dataset.themeSwitch = theme;
  // The scan edge and the grid: drawn only in the new view, so they ride its sweep.
  const scan = document.createElement("div");
  scan.className = "theme-scan";
  scan.setAttribute("aria-hidden", "true");
  const t = doc.startViewTransition(() => {
    apply(theme);
    document.body.append(scan);
  });
  void t.finished.finally(() => {
    scan.remove();
    delete root.dataset.themeSwitch;
    for (const k of ["--sweep-x", "--sweep-y", "--sweep-r"]) root.style.removeProperty(k);
  });
}
