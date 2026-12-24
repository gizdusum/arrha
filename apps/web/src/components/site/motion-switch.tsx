"use client";

import { useSyncExternalStore } from "react";
import { useT } from "@/lib/i18n/client.tsx";
import { readMotionPaused, setMotionPaused, subscribeMotion } from "@/lib/motion/pause";

/**
 * The site's remembered pause control for motion (WCAG 2.2.2): one control for everything that
 * moves, on every page in the site frame, the landing included. `SitePause` docks it top right
 * under the bar; on a phone it stays at the top of the page instead of floating over the text,
 * and the same control is in the menu, one tap away wherever the reader is (site-menu.tsx).
 * Paused, smooth scrolling stops, scroll scenes show their stills, and every loop (the story's
 * and Arri's included, through `data-landing-motion="stopped"`) holds its still frame.
 */
export function MotionSwitch({ testId = "motion-switch" }: { testId?: string }) {
  const t = useT();
  const paused = useSyncExternalStore(subscribeMotion, readMotionPaused, () => false);
  return (
    <button
      type="button"
      className="btn btn-ghost motion-switch"
      data-testid={testId}
      data-paused={paused}
      // The live state, not this render's: a click during hydration still sees the server's
      // "not paused" here and would pause an already paused site again.
      onClick={() => setMotionPaused(!readMotionPaused())}
    >
      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
        {paused ? (
          <path d="M3 1.5v9l7.5-4.5z" fill="currentColor" />
        ) : (
          <path d="M3 2h2v8H3zM7 2h2v8H7z" fill="currentColor" />
        )}
      </svg>
      <span className="motion-switch-text">{t(paused ? "Play motion" : "Pause motion")}</span>
    </button>
  );
}

export function SitePause() {
  return (
    <div className="site-pause-dock">
      <MotionSwitch />
    </div>
  );
}
