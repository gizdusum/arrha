"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { useT } from "@/lib/i18n/client.tsx";
import {
  AUTO_STOP_MS,
  getMotion,
  getServerMotion,
  resetMotion,
  setMotion,
  subscribeMotion,
} from "./landing-motion";

/**
 * Pause and play for the landing's loops (audit L-03, WCAG 2.2.2). Pausing freezes the frame;
 * after three cycles both loops stop on the final frame and the button offers a replay. Hidden
 * under prefers-reduced-motion, where nothing moves.
 */
export function MotionToggle() {
  const t = useT();
  const motion = useSyncExternalStore(subscribeMotion, getMotion, getServerMotion);
  const timer = useRef<number | null>(null);
  const startedAt = useRef(0);
  const elapsed = useRef(0);

  const clear = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };

  const run = (remaining: number) => {
    clear();
    startedAt.current = performance.now();
    timer.current = window.setTimeout(() => {
      elapsed.current = 0;
      setMotion("stopped");
    }, remaining);
    setMotion("running");
  };

  useEffect(() => {
    run(AUTO_STOP_MS);
    return () => {
      clear();
      resetMotion();
    };
    // Runs once on mount; run and clear only touch refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onClick = () => {
    if (motion === "running") {
      clear();
      elapsed.current += performance.now() - startedAt.current;
      setMotion("paused");
    } else if (motion === "paused") {
      run(Math.max(AUTO_STOP_MS - elapsed.current, 0));
    } else {
      elapsed.current = 0;
      run(AUTO_STOP_MS);
    }
  };

  const label = t(motion === "running" ? "Pause" : motion === "paused" ? "Play" : "Replay");
  const name = t(
    motion === "running"
      ? "Pause the animation"
      : motion === "paused"
        ? "Play the animation"
        : "Replay the animation",
  );

  return (
    <button
      type="button"
      className="btn btn-ghost motion-toggle"
      onClick={onClick}
      aria-label={name}
      data-testid="motion-toggle"
      data-motion={motion}
    >
      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
        {motion === "running" ? (
          <path d="M3 2h2v8H3zM7 2h2v8H7z" fill="currentColor" />
        ) : motion === "paused" ? (
          <path d="M3 1.5v9l7.5-4.5z" fill="currentColor" />
        ) : (
          <path
            d="M2.5 6a3.5 3.5 0 1 0 1.2-2.6M2.5 1.5v2.5H5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          />
        )}
      </svg>
      {label}
    </button>
  );
}
