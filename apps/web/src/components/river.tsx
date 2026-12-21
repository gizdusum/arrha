"use client";

import { useEffect, useRef } from "react";
import { getMotion, subscribeMotion } from "./landing-motion";

/*
 * The landing page's night river: a far shore with a few lights, ripple lines that widen towards
 * the viewer, and the lights' reflections. Decorative only (aria-hidden, no pointer events).
 *
 * Motion rules (docs/brand.md): it pauses while the tab is hidden or the landing's motion toggle
 * is paused or stopped (landing-motion.ts), and it draws one still frame under
 * prefers-reduced-motion. Only the landing page uses it; money screens stay static.
 *
 * Shore lights never sit behind text (audit L-02): a light whose spot falls inside the box of an
 * element matching `avoid`, as laid out at the top of the page, is not drawn.
 */

const BG = "#0a0a0a";
// The sky ends on BG with 3.5% water mixed in. An opaque stop, because canvas gradients do not
// premultiply alpha: fading to a translucent light colour would brighten the middle of the sky.
const SKY_HORIZON = "rgb(17,17,17)";
const WATER = "200,200,200";
const AMBER = "255,198,41";
const LIGHTS = [AMBER, "255,224,138", "229,229,229"];
const RIPPLE_ROWS = 70;
const REFLECTION_ROWS = 26;

interface Light {
  x: number;
  /** False when the light would sit behind text. */
  shown: boolean;
  colour: string;
  strength: number;
  phase: number;
}

function makeLights(width: number): Light[] {
  const count = Math.max(6, Math.round(width / 120));
  return Array.from({ length: count }, (_, i) => ({
    x: (i + Math.random() * 0.8) / count,
    shown: true,
    colour: LIGHTS[i % LIGHTS.length] ?? AMBER,
    strength: 0.4 + Math.random() * 0.6,
    phase: Math.random() * Math.PI * 2,
  }));
}

function shoreY(x: number, horizon: number): number {
  return horizon - 6 - 8 * Math.sin(x * 0.004 + 1.3) - 5 * Math.sin(x * 0.013);
}

const horizonY = (h: number) => h * 0.3;

/** Hides the lights that would land inside any of `boxes` (page coordinates at scroll 0). */
function placeLights(lights: Light[], w: number, h: number, boxes: DOMRect[]): void {
  const margin = 16;
  for (const l of lights) {
    const x = l.x * w;
    const y = shoreY(x, horizonY(h)) - 2;
    l.shown = !boxes.some(
      (b) =>
        x > b.left - margin && x < b.right + margin && y > b.top - margin && y < b.bottom + margin,
    );
  }
}

function draw(cx: CanvasRenderingContext2D, w: number, h: number, lights: Light[], t: number) {
  cx.fillStyle = BG;
  cx.fillRect(0, 0, w, h);
  const horizon = horizonY(h);

  const sky = cx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, BG);
  sky.addColorStop(1, SKY_HORIZON);
  cx.fillStyle = sky;
  cx.fillRect(0, 0, w, horizon);

  // Far shore and its lights.
  cx.fillStyle = "rgba(0,0,0,0.35)";
  cx.beginPath();
  cx.moveTo(0, horizon);
  for (let x = 0; x <= w; x += 24) cx.lineTo(x, shoreY(x, horizon));
  cx.lineTo(w, horizon);
  cx.closePath();
  cx.fill();
  for (const l of lights) {
    if (!l.shown) continue;
    const x = l.x * w;
    const flicker = 0.8 + 0.2 * Math.sin(t * 1.7 + l.phase);
    cx.fillStyle = `rgba(${l.colour},${0.55 * l.strength * flicker})`;
    cx.beginPath();
    cx.arc(x, shoreY(x, horizon) - 2, 1.2 + l.strength, 0, Math.PI * 2);
    cx.fill();
  }

  // Ripples: faint and tight near the shore, wider and brighter towards the viewer.
  for (let r = 0; r < RIPPLE_ROWS; r++) {
    const p = (r / RIPPLE_ROWS) ** 2;
    const y0 = horizon + 4 + p * (h - horizon);
    const amp = 0.6 + p * 7;
    cx.strokeStyle = `rgba(${WATER},${0.025 + p * 0.06})`;
    cx.lineWidth = 0.6 + p * 0.8;
    cx.beginPath();
    for (let x = 0; x <= w; x += 10) {
      const y =
        y0 +
        amp * Math.sin(x * (0.012 / (0.3 + p)) + t * (0.6 + p * 0.6) + r * 1.7) +
        amp * 0.5 * Math.sin(x * 0.031 - t * 0.9 + r);
      if (x === 0) cx.moveTo(x, y);
      else cx.lineTo(x, y);
    }
    cx.stroke();
  }

  // Broken reflections of the shore lights.
  for (const l of lights) {
    if (!l.shown) continue;
    const bx = l.x * w;
    for (let k = 0; k < REFLECTION_ROWS; k++) {
      const d = k / REFLECTION_ROWS;
      const p = d * d;
      const y = horizon + 6 + p * (h - horizon) * 0.85;
      const wobble = Math.sin(t * 1.3 + k * 0.9 + l.phase) * (2 + p * 16);
      const len = (3 + p * 26) * (0.6 + 0.4 * Math.sin(t * 2 + k + l.phase));
      cx.fillStyle = `rgba(${l.colour},${(1 - d) * 0.16 * l.strength})`;
      cx.fillRect(bx + wobble - len / 2, y, len, 1 + p * 1.5);
    }
  }
}

/**
 * `activeWhile`: a selector for the part of the page the river belongs to. Once it scrolls out
 * of view the river keeps one still frame instead of drawing 60 times a second (audit A2-46).
 */
export function River({ avoid, activeWhile }: { avoid?: string; activeWhile?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const cx = canvas?.getContext("2d");
    if (!canvas || !cx) return;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let width = 0;
    let height = 0;
    let lights: Light[] = [];
    let frame = 0;
    let last = 0;
    let inView = true;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const nextWidth = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(nextWidth * dpr);
      canvas.height = Math.round(height * dpr);
      cx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Lights sit at fractions of the width, so only a new width needs new lights. iOS fires
      // resize as its toolbar collapses; keeping them stops the shore lights jumping on scroll.
      if (nextWidth !== width) lights = makeLights(nextWidth);
      width = nextWidth;
      const boxes = avoid
        ? Array.from(document.querySelectorAll(avoid), (el) => {
            const r = el.getBoundingClientRect();
            return new DOMRect(r.left, r.top + window.scrollY, r.width, r.height);
          })
        : [];
      placeLights(lights, width, height, boxes);
    };

    const tick = (ms: number) => {
      last = ms / 1000;
      draw(cx, width, height, lights, last);
      frame = requestAnimationFrame(tick);
    };

    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };

    // Animate only while visible, allowed and not paused; otherwise leave one still frame.
    const sync = () => {
      stop();
      if (motion.matches || document.hidden || !inView || getMotion() !== "running")
        draw(cx, width, height, lights, last);
      else frame = requestAnimationFrame(tick);
    };

    const onResize = () => {
      resize();
      sync();
    };

    resize();
    sync();
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", sync);
    motion.addEventListener("change", sync);
    const unsubscribe = subscribeMotion(sync);
    const anchor = activeWhile ? document.querySelector(activeWhile) : null;
    const observer = anchor
      ? new IntersectionObserver(([entry]) => {
          inView = entry?.isIntersecting ?? true;
          sync();
        })
      : null;
    if (anchor) observer?.observe(anchor);
    return () => {
      observer?.disconnect();
      unsubscribe();
      stop();
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", sync);
      motion.removeEventListener("change", sync);
    };
  }, [avoid, activeWhile]);

  return <canvas ref={ref} className="river" aria-hidden="true" />;
}
