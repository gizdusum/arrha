"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

/** Sections taller than this many children get no per-child stagger beyond it. */
const STAGGER_MAX = 6;

/**
 * Motion on the public site (mounted by app/(site)/layout.tsx only):
 *
 * - **Night to dawn.** On the landing, a fixed sky behind the page warms from night towards dawn
 *   as the visitor reads down to the end (`--dawn`, 0 to 1, on <html>). Only the backdrop
 *   changes: text sits on the same surfaces, so contrast is the night theme's. Off in the dawn
 *   theme (already day) and not drawn on other pages.
 * - **Reveal.** Sections below the first screen rise in once, as they come into view, their
 *   direct children in a short stagger. Only opacity and transform, so nothing shifts. Sections
 *   already on screen at load are never hidden, scripts off means no reveal at all, and under
 *   reduced motion nothing is hidden or moved.
 */
export function SiteMotion() {
  // The (site) layout stays mounted across client navigation: set up for the page shown now.
  const path = usePathname();

  useEffect(() => {
    const root = document.documentElement;
    if (!document.querySelector(".landing")) return;
    let frame = 0;
    const paint = () => {
      frame = 0;
      const max = root.scrollHeight - window.innerHeight;
      const p = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      root.style.setProperty("--dawn", p.toFixed(3));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };
    paint();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      root.style.removeProperty("--dawn");
    };
  }, [path]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const sections = Array.from(
      document.querySelectorAll<HTMLElement>("main#main section, main#main .reveal-block"),
    ).filter((s) => !s.parentElement?.closest("section, .reveal-block"));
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

  return <div className="site-sky" aria-hidden="true" />;
}
