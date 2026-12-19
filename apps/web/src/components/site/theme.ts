/**
 * Night (default) and dawn themes. The attribute `data-theme` on <html> selects the token set in
 * globals.css. `public/theme-init.js` sets it before the first paint from the same storage key,
 * so a reload never flashes the other theme.
 */

export type Theme = "night" | "dawn";

export const THEME_KEY = "arrha-theme";
/** The browser chrome colour per theme: each theme's `--bg`. */
export const THEME_COLOR: Record<Theme, string> = { night: "#050b12", dawn: "#f2ede4" };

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

/**
 * Switches the theme: with a view transition where the browser has one and the reader allows
 * motion, instantly otherwise.
 */
export function setTheme(theme: Theme) {
  const doc = document as ViewTransitionDoc;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (still || typeof doc.startViewTransition !== "function") {
    apply(theme);
    return;
  }
  doc.documentElement.dataset.themeSwitch = theme;
  const t = doc.startViewTransition(() => apply(theme));
  void t.finished.finally(() => {
    delete doc.documentElement.dataset.themeSwitch;
  });
}
