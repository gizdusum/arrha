"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { motionAllowed } from "@/lib/motion/pause";
import { subscribeClock } from "./scroll-clock";

/** Sections taller than this many children get no per-child stagger beyond it. */
const STAGGER_MAX = 6;

/**
 * Motion on the public site (mounted by app/(site)/layout.tsx only):
 *
 * - **Night to dawn.** On every page of the public site, the landing and the subpages alike, a
 *   fixed sky behind the page warms from night towards dawn as the visitor reads down to the
 *   end (`--dawn`, 0 to 1, on the sky layer, from the shared scroll clock). Only the backdrop changes:
 *   text sits on the same surfaces, so contrast is the night theme's. Off in the dawn theme
 *   (already day); the door and the beta app have no sky.
 * - **Reveal.** Sections below the first screen rise in once, as they come into view, their
 *   direct children in a short stagger. Only opacity and transform, so nothing shifts. Sections
 *   already on screen at load are never hidden, scripts off means no reveal at all, and under
 *   reduced motion nothing is hidden or moved. `data-no-reveal` keeps a section out: the landing's
 *   night and finale open in their own ring of light, and a fade would swallow its first moment.
 */
export function SiteMotion() {
  // The (site) layout stays mounted across client navigation: set up for the page shown now.
  const path = usePathname();

  const skyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    const sky = skyRef.current;
    if (!sky) return;
    // On every site page, not only the landing: the sky shows on all of them (site.css).
    // On the shared scroll clock (scroll-clock.ts), with every other scroll-linked part.
    // The page's height is read on resize only, not per frame. `--dawn` sits on the sky layer
    // itself (an opacity there), never on <html>, which would restyle the whole page per frame.
    let height = root.scrollHeight;
    let last = "";
    const ro = new ResizeObserver(() => (height = root.scrollHeight));
    ro.observe(document.body);
    const off = subscribeClock(({ y, vh, moved }) => {
      if (!moved) return;
      const max = height - vh;
      const p = (max > 0 ? Math.min(1, Math.max(0, y / max)) : 0).toFixed(3);
      if (p === last) return;
      last = p;
      sky.style.setProperty("--dawn", p);
    });
    return () => {
      off();
      ro.disconnect();
      sky.style.removeProperty("--dawn");
    };
  }, [path]);

  useEffect(() => {
    if (!motionAllowed()) return;
    const sections = Array.from(
      document.querySelectorAll<HTMLElement>("main#main section, main#main .reveal-block"),
    ).filter(
      (s) =>
        !s.parentElement?.closest("section, .reveal-block") && !s.hasAttribute("data-no-reveal"),
    );
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.add("is-revealed");
          io.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    for (const s of sections) {
      if (s.getBoundingClientRect().top < window.innerHeight) continue;
      Array.from(s.children).forEach((c, i) => {
        if (c instanceof HTMLElement) c.style.setProperty("--ri", String(Math.min(i, STAGGER_MAX)));
      });
      s.classList.add("reveal");
      io.observe(s);
    }
    return () => {
      io.disconnect();
      for (const s of sections) s.classList.remove("reveal", "is-revealed");
    };
  }, [path]);

  return <div className="site-sky" ref={skyRef} aria-hidden="true" />;
}
