"use client";

import { useEffect, useRef, useState } from "react";

/** The five beats of "a pledge on the water" (docs/design-v4-plan.md). Original copy. */
export const BEATS = [
  {
    name: "Night",
    title: "One light on the water.",
    text: "Your money, resting in your own wallet. Nothing is promised to anyone yet.",
  },
  {
    name: "Authorize",
    title: "A ring around 200.",
    text: "You approve a hold for Hotel Galata until Monday noon. The money stays where it is. It is only promised.",
  },
  {
    name: "Capture",
    title: "140 crosses the water.",
    text: "At checkout the hotel takes what the stay cost, and not a unit more. A try for 141 meets the ring and stops there.",
  },
  {
    name: "Release",
    title: "The ring opens.",
    text: "The other 60 is free again, in the same wallet it never left.",
  },
  {
    name: "Dawn",
    title: "Time runs out at first light.",
    text: "If the hotel never captures, the hold ends on its own when its time is up, and all 200 is yours to spend again.",
  },
] as const;

/**
 * The opening story, scroll-told: a still stage (SVG) beside five short statements. As each
 * statement reaches the middle of the screen the stage shows that beat. The statements are the
 * content; the stage is a picture of them (`aria-hidden`).
 *
 * Placeholder for the design v4 river scene: when the scene lands it replaces `.story-stage`
 * and keeps this contract (`data-beat` 0 to 4, the beats as text). Without scripts, and under
 * reduced motion, every statement is readable in order and the stage shows the finished hold.
 */
export function StoryScene() {
  const [beat, setBeat] = useState<number>(BEATS.length - 1);
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const items = Array.from(list.current?.querySelectorAll<HTMLElement>("[data-beat]") ?? []);
    if (items.length === 0) return;
    setBeat(0);
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) setBeat(Number((e.target as HTMLElement).dataset.beat));
        }
      },
      // A thin band across the middle of the screen: the beat crossing it is the current one.
      { rootMargin: "-45% 0px -45% 0px" },
    );
    items.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  return (
    <section className="land-story" aria-labelledby="story-title" data-testid="story">
      <h2 id="story-title" className="sr-only">
        A hold, told on the water
      </h2>
      <div className="story-stage" data-beat={beat} aria-hidden="true">
        <svg viewBox="0 0 400 300" className="story-svg" focusable="false">
          <defs>
            <linearGradient id="story-night" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" className="story-sky-top" />
              <stop offset="1" className="story-sky-low" />
            </linearGradient>
            <linearGradient id="story-dawn" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" className="story-dawn-top" />
              <stop offset="1" className="story-dawn-low" />
            </linearGradient>
            <radialGradient id="story-glow">
              <stop offset="0" className="story-glow-in" />
              <stop offset="1" className="story-glow-out" />
            </radialGradient>
          </defs>
          <rect width="400" height="300" fill="url(#story-night)" />
          <rect width="400" height="300" fill="url(#story-dawn)" className="story-dawn" />
          {/* The water: horizontal ripples. */}
          <g className="story-water">
            {[150, 172, 196, 222, 250, 280].map((y, i) => (
              <line key={y} x1={20 + i * 6} x2={380 - i * 6} y1={y} y2={y} />
            ))}
          </g>
          {/* Shores: the guest's on the left, the hotel's on the right. */}
          <path className="story-shore" d="M0 140 L70 132 L110 140 L0 140 Z" />
          <path className="story-shore" d="M400 140 L330 128 L300 140 L400 140 Z" />
          <text x="18" y="124" className="story-label">
            your wallet
          </text>
          <text x="382" y="118" textAnchor="end" className="story-label">
            Hotel Galata
          </text>
          {/* The flow of a capture across the water. */}
          <path className="story-flow" d="M120 205 C 190 170, 260 170, 330 150" />
          <circle className="story-sent" cx="330" cy="150" r="7" />
          {/* The pledge: one light, the ring around the held part, the refused attempt. */}
          <circle className="story-halo" cx="110" cy="205" r="46" fill="url(#story-glow)" />
          <circle className="story-light" cx="110" cy="205" r="12" />
          <circle className="story-ring" cx="110" cy="205" r="28" />
          <g className="story-refused">
            <line x1="152" y1="192" x2="140" y2="198" />
            <text x="156" y="190" className="story-label">
              141 refused
            </text>
          </g>
          <text x="110" y="256" textAnchor="middle" className="story-figure">
            {["500 free", "200 held", "140 captured", "60 free again", "200 free again"][beat]}
          </text>
        </svg>
      </div>
      <ol className="story-beats" ref={list}>
        {BEATS.map((b, i) => (
          <li
            key={b.name}
            data-beat={i}
            className="story-beat"
            aria-current={beat === i ? "step" : undefined}
          >
            <p className="story-name">{b.name}</p>
            <h3 className="story-title">{b.title}</h3>
            <p className="story-text">{b.text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
