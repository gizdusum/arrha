"use client";

import { useEffect, useRef } from "react";
import { BEAT_STARTS, STORY_TAIL } from "@/components/landing/story/story-model";
import { docTop, subscribeClock } from "@/components/site/scroll-clock";
import "./arri-entrance.css";

/** Where the hand-off ends: just before the story's star starts its flight (beat 1). */
const HANDOFF = (BEAT_STARTS[1] ?? 0.05) * 0.92;

/**
 * The landing's entrance (owner brief, 20 Dec): a large glass Arri, tilted, half off the right
 * edge and over the wordmark's last letters, its warm light falling across the wordmark and the
 * sea. On the first scroll it shrinks and glides into the story's small star at the wordmark's
 * shoulder, which then becomes Arri (components/landing/story): one star all the way.
 *
 * - The glass is a pre-rendered image (scripts/glass-arri, three.js offline), so the page runs no
 *   WebGL for it: one <img> moved by transform and opacity only.
 * - It sits inside the story's stage (Story's `entrance` slot) and is drawn in the stage's
 *   container units, so the same markup is the live entrance and the first still frame.
 * - Per frame it writes one custom property (--hp, the hand-off, 0 to 1) on its own element,
 *   from the site's one scroll clock; nothing re-renders. Off the first screen it does nothing.
 * - Reduced motion, the site's pause and no scripts: the stills show it composed and still.
 * - Decorative: aria-hidden, no pointer events, an empty alt.
 */
export function ArriEntrance() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    // Only the live stage moves; the still frame keeps the opening pose.
    const track = el?.closest<HTMLElement>("[data-testid=story-track]");
    if (!el || !track || !el.closest(".st-stage[data-live]")) return;
    let top = 0;
    let span = 1;
    let last = -1;
    const measure = () => {
      top = docTop(track);
      span = Math.max(1, (track.offsetHeight - window.innerHeight * (1 + STORY_TAIL)) * HANDOFF);
      last = -1;
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(track);
    const off = subscribeClock(({ y }) => {
      const hp = Math.min(1, Math.max(0, (y - top) / span));
      const v = Math.round(hp * 1000) / 1000;
      if (v === last) return;
      last = v;
      el.style.setProperty("--hp", String(v));
      // Home: the story's own star takes over, in the same place.
      el.toggleAttribute("data-done", v >= 1);
    });
    return () => {
      off();
      ro.disconnect();
    };
  }, []);

  return (
    <div className="hero-arri" ref={ref} aria-hidden="true" data-testid="hero-arri">
      <span className="ha-sea" />
      <span className="ha-spill" />
      <span className="ha-move">
        <span className="ha-tilt">
          <span className="ha-glow" />
          {/* eslint-disable-next-line @next/next/no-img-element -- a fixed, pre-rendered asset */}
          <img
            className="ha-glass"
            src="/hero/arri-glass-night-1400.webp"
            srcSet="/hero/arri-glass-night-720.webp 720w, /hero/arri-glass-night-1400.webp 1400w"
            sizes="(max-width: 700px) 50vw, 55vw"
            width={1400}
            height={1316}
            alt=""
            decoding="async"
            fetchPriority="high"
            draggable={false}
          />
        </span>
      </span>
    </div>
  );
}
