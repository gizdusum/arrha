"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { motionAllowed, subscribeMotion } from "@/lib/motion/pause";
import { pointerFine, subscribePointer, subscribePointerKind } from "./pointer-clock";

/** The ghost screens (site.css, "Surfaces"): every card and panel on the public pages. */
const GHOST = [
  ".land-card",
  ".slider-control",
  ".slider-panel",
  ".rule",
  ".dev-code",
  ".doc-code",
  ".faq",
  ".cases",
  ".use",
  ".doc-card",
  ".roadmap-item",
  ".feed",
  ".live-contracts",
  ".beta-card",
  ".moment-card",
  ".proof-facts a",
]
  .map((s) => `main#main ${s}`)
  .join(", ");

/** How far from a card's edge the pointer still lights its hairline. */
const REACH = 220;

/**
 * The ghost screens' edge light: their star-yellow hairline brightens where the pointer is
 * near. One shared pointer listener (pointer-clock.ts); only the cards on screen are measured,
 * all reads before all writes, and only the custom properties the hairline reads are written
 * (`--gx`, `--gy` in the card's own pixels, `--glow` 0 to 1), through the CSSOM.
 *
 * Fine pointers only, and only while motion is allowed: touch, reduced motion and the site's
 * pause keep the plain hairline.
 */
export function GhostLight() {
  const path = usePathname();

  useEffect(() => {
    const shown = new Set<HTMLElement>();
    const lit = new Set<HTMLElement>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const el = e.target as HTMLElement;
        if (e.isIntersecting) shown.add(el);
        else shown.delete(el);
      }
    });
    document.querySelectorAll<HTMLElement>(GHOST).forEach((el) => io.observe(el));

    const dark = (el: HTMLElement) => {
      for (const k of ["--gx", "--gy", "--glow"]) el.style.removeProperty(k);
      lit.delete(el);
    };

    let off: (() => void) | null = null;
    const sync = () => {
      const want = pointerFine() && motionAllowed();
      if (want && !off) {
        off = subscribePointer(({ x, y }) => {
          const near: [HTMLElement, number, number, number][] = [];
          for (const el of shown) {
            const r = el.getBoundingClientRect();
            const dx = Math.max(r.left - x, 0, x - r.right);
            const dy = Math.max(r.top - y, 0, y - r.bottom);
            const d = Math.hypot(dx, dy);
            if (d < REACH) near.push([el, x - r.left, y - r.top, 1 - d / REACH]);
          }
          const now = new Set(near.map(([el]) => el));
          for (const el of lit) if (!now.has(el)) dark(el);
          for (const [el, gx, gy, glow] of near) {
            el.style.setProperty("--gx", `${gx.toFixed(0)}px`);
            el.style.setProperty("--gy", `${gy.toFixed(0)}px`);
            el.style.setProperty("--glow", glow.toFixed(2));
            lit.add(el);
          }
        });
      } else if (!want && off) {
        off();
        off = null;
        for (const el of [...lit]) dark(el);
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
      for (const el of [...lit]) dark(el);
    };
  }, [path]);

  return null;
}
