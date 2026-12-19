"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Fener, the amber lantern (design/v4/character-fener). Seven states, each with a rendered still
 * (WebP, for medium and large sizes) and a layered SVG (small sizes and motion).
 *
 * - `size`: the drawn width and height in CSS pixels. Below 48 px it uses the SVG, as the model
 *   sheet asks; above, the 192 or 384 px render.
 * - `play`: run the state's motion once (idle loops). Never under reduced motion, never while
 *   off screen or in a hidden tab; the image returns to its still when the motion ends or stops.
 * - Decorative: always next to a text label that says the same thing (alt="").
 */
export type FenerState =
  "idle" | "greeting" | "guarding" | "approving" | "refusing" | "releasing" | "sleeping";

export const FENER_STATES: readonly FenerState[] = [
  "idle",
  "greeting",
  "guarding",
  "approving",
  "refusing",
  "releasing",
  "sleeping",
];

/** How long each one-shot motion runs (NOTES.md), plus a frame of slack. */
const MOTION_MS: Record<FenerState, number> = {
  idle: Infinity,
  greeting: 460,
  guarding: 280,
  approving: 320,
  refusing: 340,
  releasing: 360,
  sleeping: 420,
};

export function fenerSrc(state: FenerState, size: number, moving: boolean): string {
  if (size < 48) return `/fener/${state}${moving ? "-motion" : ""}.svg`;
  return `/fener/${state}-${size <= 96 ? 192 : 384}.webp`;
}

export function Fener({
  state,
  size = 96,
  play = false,
  className = "",
  priority = false,
}: {
  state: FenerState;
  size?: number;
  play?: boolean;
  className?: string;
  priority?: boolean;
}) {
  const ref = useRef<HTMLImageElement>(null);
  // Motion is per (state, play): a new state plays again.
  const [moving, setMoving] = useState(false);

  useEffect(() => {
    const img = ref.current;
    if (!play || !img) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduced.matches) return;
    let timer = 0;
    let visible = false;
    const stop = () => {
      window.clearTimeout(timer);
      setMoving(false);
    };
    const start = () => {
      if (!visible || document.hidden) return;
      setMoving(true);
      const ms = MOTION_MS[state];
      if (Number.isFinite(ms)) timer = window.setTimeout(stop, ms);
    };
    const io = new IntersectionObserver(([e]) => {
      visible = e?.isIntersecting ?? false;
      if (visible) start();
      else stop();
    });
    io.observe(img);
    const onVisibility = () => (document.hidden ? stop() : undefined);
    document.addEventListener("visibilitychange", onVisibility);
    reduced.addEventListener("change", stop);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      reduced.removeEventListener("change", stop);
      window.clearTimeout(timer);
    };
  }, [state, play]);

  const small = size < 48;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={ref}
      className={`fener ${moving && !small ? `fener-play fener-${state}` : ""} ${className}`.trim()}
      src={fenerSrc(state, size, moving && small)}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      data-state={state}
      decoding="async"
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : undefined}
    />
  );
}
