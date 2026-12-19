"use client";

import { useSyncExternalStore } from "react";
import { readMotionPaused, setMotionPaused, subscribeMotion } from "@/lib/motion/pause";

/** The footer's remembered pause control for motion (WCAG 2.2.2). */
export function MotionSwitch() {
  const paused = useSyncExternalStore(subscribeMotion, readMotionPaused, () => false);
  return (
    <button
      type="button"
      className="arri-switch motion-switch"
      data-testid="motion-switch"
      aria-pressed={paused}
      onClick={() => setMotionPaused(!paused)}
    >
      Pause motion
    </button>
  );
}
