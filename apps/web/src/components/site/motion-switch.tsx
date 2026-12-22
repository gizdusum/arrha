"use client";

import { useSyncExternalStore } from "react";
import { useT } from "@/lib/i18n/client.tsx";
import { readMotionPaused, setMotionPaused, subscribeMotion } from "@/lib/motion/pause";

/**
 * The site's remembered pause control for motion (WCAG 2.2.2), docked top right under the bar
 * on every page in the site frame, the landing included: one control for everything that moves.
 * Paused, smooth scrolling stops, scroll scenes show their stills, and every loop (the story's
 * and Arri's included, through `data-landing-motion="stopped"`) holds its still frame.
 */
export function SitePause() {
  const t = useT();
  const paused = useSyncExternalStore(subscribeMotion, readMotionPaused, () => false);
  return (
    <div className="site-pause-dock">
      <button
        type="button"
        className="btn btn-ghost motion-switch"
        data-testid="motion-switch"
        aria-pressed={paused}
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
        {t("Pause motion")}
      </button>
    </div>
  );
}
