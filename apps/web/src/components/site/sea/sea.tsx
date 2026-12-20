"use client";

import { useEffect, useRef } from "react";
import { motionAllowed, subscribeMotion } from "@/lib/motion/pause";
import { createSea, type Sea, type SeaTheme } from "./sea-gl";

/**
 * The night sea, live: a WebGL canvas over the water's still frame (chrome.css, `.bd-sea`). The
 * still is a stylesheet background, so it shows first, without JS, under reduced motion, while
 * the site is paused, without WebGL and on weak devices; the canvas fades in over it only once
 * its first frame is drawn, and it starts at the still's own moment (STILL_T), so the hand-over
 * is seamless.
 *
 * A WebGL that runs on the CPU (SwiftShader, llvmpipe: no GPU, or a GPU blocklisted) keeps the
 * still too: animating there would cost far more than it gives.
 *
 * Cost: one full-screen triangle, at most 30 frames a second and 1.5 device pixels per CSS
 * pixel (fewer on big screens), drawn only while the tab is visible, motion is allowed and the
 * proof's amber flood is not covering the night. Its size comes from a ResizeObserver, so a
 * frame does no layout work.
 */

/** The moment the still frames were rendered at (scripts/render-sea-stills.mjs). */
const STILL_T = 7.5;
const FRAME_MS = 1000 / 30;
const MAX_DPR = 1.5;
/** Past this many device pixels the drawing buffer scales down; the water is soft anyway. */
const MAX_PIXELS = 1.8e6;

function weakDevice(): boolean {
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  };
  return (
    (nav.hardwareConcurrency > 0 && nav.hardwareConcurrency <= 2) ||
    (nav.deviceMemory !== undefined && nav.deviceMemory <= 2) ||
    nav.connection?.saveData === true
  );
}

const themeOf = (): SeaTheme =>
  document.documentElement.dataset.theme === "dawn" ? "dawn" : "night";

export function SeaCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || weakDevice()) return;
    let sea: Sea | null = null;
    let raf = 0;
    let last = 0;
    let t = STILL_T;
    let shown = false;
    const root = document.documentElement;
    const narrowQ = window.matchMedia("(max-width: 700px)");

    const running = () =>
      sea !== null && !document.hidden && motionAllowed() && !root.hasAttribute("data-flood");

    const frame = (now: number) => {
      raf = 0;
      if (!sea || !running()) return;
      raf = requestAnimationFrame(frame);
      if (now - last < FRAME_MS - 2) return;
      // Time only moves while the sea is drawn, so a pause holds the very frame it stopped on.
      t += last ? Math.min(now - last, 100) / 1000 : 0;
      last = now;
      sea.draw(t);
      if (!shown) {
        shown = true;
        canvas.dataset.live = "";
      }
    };
    const wake = () => {
      if (raf || !running()) return;
      last = 0;
      raf = requestAnimationFrame(frame);
    };

    // The first frame waits for a moment when motion is allowed: until then, the still stays.
    const start = () => {
      if (sea || !motionAllowed() || document.hidden) return;
      sea = createSea(canvas);
      if (!sea) {
        stop();
        return;
      }
      sea.setTheme(themeOf());
      sea.setLights(narrowQ.matches);
      size();
      wake();
    };

    let w = 0;
    let h = 0;
    const size = () => {
      if (!sea || !w || !h) return;
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      const scale = Math.min(dpr, Math.sqrt(MAX_PIXELS / (w * h)));
      sea.resize(w * scale, h * scale);
      if (shown) sea.draw(t);
    };
    const ro = new ResizeObserver(([entry]) => {
      if (!entry) return;
      w = entry.contentRect.width;
      h = entry.contentRect.height;
      size();
    });
    ro.observe(canvas);

    const onTheme = new MutationObserver(() => {
      if (!sea) return;
      sea.setTheme(themeOf());
      if (shown) sea.draw(t);
    });
    onTheme.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    const onNarrow = () => {
      if (!sea) return;
      sea.setLights(narrowQ.matches);
      if (shown) sea.draw(t);
    };
    narrowQ.addEventListener("change", onNarrow);

    const onChange = () => {
      start();
      wake();
    };
    const offMotion = subscribeMotion(onChange);
    document.addEventListener("visibilitychange", onChange);
    // The flood ends by removing its attribute: the sea picks up again.
    const onFlood = new MutationObserver(wake);
    onFlood.observe(root, { attributes: true, attributeFilter: ["data-flood"] });
    start();

    function stop() {
      cancelAnimationFrame(raf);
      raf = 0;
      ro.disconnect();
      onTheme.disconnect();
      onFlood.disconnect();
      narrowQ.removeEventListener("change", onNarrow);
      offMotion();
      document.removeEventListener("visibilitychange", onChange);
    }
    return () => {
      stop();
      sea?.dispose();
    };
  }, []);

  return <canvas ref={ref} className="bd-sea-live" aria-hidden="true" />;
}
