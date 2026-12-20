"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { readMotionPaused, setMotionPaused, subscribeMotion } from "@/lib/motion/pause";

/**
 * The site's remembered pause control for motion (WCAG 2.2.2), docked top right under the bar
 * on every page in the site frame. On the landing, its own Pause (the loops' MotionToggle) sits
 * in the same place; once the site is paused this one shows there instead, so Play is always
 * where Pause was.
 */
export function SitePause() {
  const paused = useSyncExternalStore(subscribeMotion, readMotionPaused, () => false);
  const path = usePathname();
  if (path === "/" && !paused) return null;
  return (
    <div className="site-pause-dock">
      <button
        type="button"
        className="btn btn-ghost motion-switch"
        data-testid="motion-switch"
        aria-pressed={paused}
        onClick={() => setMotionPaused(!paused)}
      >
        <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
          {paused ? (
            <path d="M3 1.5v9l7.5-4.5z" fill="currentColor" />
          ) : (
            <path d="M3 2h2v8H3zM7 2h2v8H7z" fill="currentColor" />
          )}
        </svg>
        Pause motion
      </button>
    </div>
  );
}
