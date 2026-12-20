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
/** The most a call to action leans (px), before its spring's overshoot (about 1.4 times). */
const LEAN_X = 6;
const LEAN_Y = 3;
const OVERSHOOT = 1.4;

/**
 * How far an element may lean left and right without touching its neighbours in the same row:
 * half of each gap (a neighbour may lean toward it too), less a pixel, allowing for overshoot.
 */
function leanRoom(el: HTMLElement): { left: number; right: number } {
  const room = (gap: number) => Math.max(0, (gap / 2 - 1) / OVERSHOOT);
  let left = LEAN_X;
  let right = LEAN_X;
  const prev = el.previousElementSibling;
  const next = el.nextElementSibling;
  if (prev instanceof HTMLElement && prev.offsetTop === el.offsetTop)
    left = Math.min(left, room(el.offsetLeft - (prev.offsetLeft + prev.offsetWidth)));
  if (next instanceof HTMLElement && next.offsetTop === el.offsetTop)
    right = Math.min(right, room(next.offsetLeft - (el.offsetLeft + el.offsetWidth)));
  return { left, right };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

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
    // Targets, found again whenever the landing's markup changes (the beta panel's form renders
    // inside a Suspense boundary, after this effect has run).
    const magnetSet = new Set<HTMLElement>();
    const targets = new Set<HTMLElement>();
    const collect = () => {
      for (const el of document.querySelectorAll<HTMLElement>(MAGNETS)) magnetSet.add(el);
      for (const el of [...magnetSet, ...document.querySelectorAll<HTMLElement>(CARDS)]) {
        if (targets.has(el)) continue;
        targets.add(el);
        io.observe(el);
      }
      for (const el of targets) {
        if (el.isConnected) continue;
        targets.delete(el);
        magnetSet.delete(el);
        seen.delete(el);
        io.unobserve(el);
      }
    };
    collect();
    const landing = document.querySelector(".landing");
    const mo = new MutationObserver(collect);
    if (landing) mo.observe(landing, { childList: true, subtree: true });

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
      // Read every box first, then write. Each box is the element's own, without the lean or
      // tilt this module gave it: the centre less the current translation, the layout size.
      const reads = [...seen].map((el) => {
        const r = el.getBoundingClientRect();
        const m = new DOMMatrixReadOnly(getComputedStyle(el).transform);
        const width = el.offsetWidth;
        const height = el.offsetHeight;
        const cx = r.left + r.width / 2 - m.m41;
        const cy = r.top + r.height / 2 - m.m42;
        return {
          el,
          cx,
          cy,
          r: { left: cx - width / 2, top: cy - height / 2, width, height },
          room: magnetSet.has(el) ? leanRoom(el) : null,
        };
      });
      for (const { el, cx, cy, r, room } of reads) {
        if (room) {
          const dx = x - cx;
          const dy = y - cy;
          const near =
            Math.max(0, Math.abs(dx) - r.width / 2) ** 2 +
              Math.max(0, Math.abs(dy) - r.height / 2) ** 2 <
            REACH ** 2;
          if (near) {
            // A nudge, never a jump: a few pixels, and never into a neighbour.
            el.style.setProperty("--mx", clamp(dx * 0.22, -room.left, room.right).toFixed(1));
            el.style.setProperty("--my", clamp(dy * 0.28, -LEAN_Y, LEAN_Y).toFixed(1));
            el.dataset.near = "";
          } else if ("near" in el.dataset) rest(el);
        } else {
          const inside =
            x >= r.left && x <= r.left + r.width && y >= r.top && y <= r.top + r.height;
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
        for (const el of targets) rest(el);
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
      mo.disconnect();
      for (const el of targets) rest(el);
    };
  }, []);
  return null;
}
