"use client";

import { useEffect } from "react";
import {
  pointerFine,
  subscribePointer,
  subscribePointerKind,
} from "@/components/site/pointer-clock";
import { motionAllowed, subscribeMotion } from "@/lib/motion/pause";

/**
 * The landing's life under the mouse, below the story: the calls to action lean toward the
 * pointer when it comes near (magnetic), and the glass cards tilt a little toward it with a light
 * that follows it across their surface.
 *
 * - It listens through the site's one pointer source (pointer-clock.ts), which already delivers
 *   once per animation frame, so each delivery reads the rects of the elements on screen first and
 *   then writes, with no layout thrash.
 * - It writes CSS custom properties only; site.css turns them into transforms and eases them with
 *   a short spring-like transition.
 * - Nothing is written to an element until the pointer moves, so no attribute is added to markup
 *   React may still be hydrating (the beta form sits in a Suspense boundary).
 * - Fine pointers only, never with the site's motion paused or under reduced motion, and only for
 *   elements on screen (an IntersectionObserver keeps that set).
 */
const MAGNETS = ".landing .land-cta .btn, .landing .beta-panel .btn-primary";
const CARDS =
  ".landing .land-card, .landing .rule, .landing .beta-card, .landing .cases, .landing .live-contracts";
/** How near (px) the pointer must come for a call to action to lean toward it. */
const REACH = 110;

export function PointerLife() {
  useEffect(() => {
    const seen = new Set<HTMLElement>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const el = e.target as HTMLElement;
        if (e.isIntersecting) seen.add(el);
        else {
          seen.delete(el);
          rest(el);
        }
      }
    });
    const magnets = Array.from(document.querySelectorAll<HTMLElement>(MAGNETS));
    const cards = Array.from(document.querySelectorAll<HTMLElement>(CARDS));
    const magnetSet = new Set(magnets);
    for (const el of [...magnets, ...cards]) io.observe(el);

    function rest(el: HTMLElement) {
      if (!el.hasAttribute("data-near") && !el.style.length) return;
      el.style.removeProperty("--mx");
      el.style.removeProperty("--my");
      el.style.removeProperty("--tx");
      el.style.removeProperty("--ty");
      el.style.removeProperty("--hx");
      el.style.removeProperty("--hy");
      if (el.hasAttribute("data-near")) el.removeAttribute("data-near");
    }

    let off: (() => void) | null = null;
    const onPointer = ({ x, y }: { x: number; y: number }) => {
      // Read every rect first, then write.
      const reads = [...seen].map((el) => ({ el, r: el.getBoundingClientRect() }));
      for (const { el, r } of reads) {
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        if (magnetSet.has(el)) {
          const dx = x - cx;
          const dy = y - cy;
          const near =
            Math.max(0, Math.abs(dx) - r.width / 2) ** 2 +
              Math.max(0, Math.abs(dy) - r.height / 2) ** 2 <
            REACH ** 2;
          if (near) {
            el.style.setProperty("--mx", (dx * 0.22).toFixed(1));
            el.style.setProperty("--my", (dy * 0.28).toFixed(1));
            el.dataset.near = "";
          } else if ("near" in el.dataset) rest(el);
        } else {
          const inside = x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
          if (inside) {
            el.style.setProperty("--tx", ((x - cx) / (r.width / 2)).toFixed(3));
            el.style.setProperty("--ty", ((y - cy) / (r.height / 2)).toFixed(3));
            el.style.setProperty("--hx", `${(((x - r.left) / r.width) * 100).toFixed(1)}%`);
            el.style.setProperty("--hy", `${(((y - r.top) / r.height) * 100).toFixed(1)}%`);
            el.dataset.near = "";
          } else if ("near" in el.dataset) rest(el);
        }
      }
    };

    const sync = () => {
      const want = motionAllowed() && pointerFine();
      if (want && !off) off = subscribePointer(onPointer);
      else if (!want && off) {
        off();
        off = null;
        for (const el of [...magnets, ...cards]) rest(el);
      }
    };
    sync();
    const offMotion = subscribeMotion(sync);
    const offKind = subscribePointerKind(sync);
    return () => {
      off?.();
      offMotion();
      offKind();
      io.disconnect();
      for (const el of [...magnets, ...cards]) rest(el);
    };
  }, []);
  return null;
}
