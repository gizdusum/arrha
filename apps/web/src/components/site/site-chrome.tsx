"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { paced } from "@/lib/motion/pace";
import { motionAllowed, subscribeMotion } from "@/lib/motion/pause";

/**
 * The public site's behaviour, mounted by app/(site)/layout.tsx only (never on the money
 * screens):
 *
 * - **Floating bar.** On the landing the top bar is clear over the opening scene and floats as
 *   a pill once the scene has scrolled away (`data-nav` on <html>; the sentinel is the landing's
 *   opening section, `[data-nav-sentinel]`). Other public pages float from the start (CSS default). Only paint
 *   changes, never the bar's size, so nothing below it moves.
 * - **Smooth scrolling** with Lenis, loaded on demand from this app's own bundle. Off under
 *   `prefers-reduced-motion: reduce`, and switched off if that preference changes. Never on a
 *   touch-only device, which scrolls natively. Over the landing's pinned scenes (`[data-paced]`)
 *   a wheel has a top speed, so one flick never skips a scene (lib/motion/pace.ts).
 */
/** The live smooth scroller, if any: a jump must go through it, or it glides back. */
let scroller: { scrollTo(target: number, options: { immediate: boolean }): void } | null = null;

/** Jumps to `top` at once, through the smooth scroller when it runs. */
export function jumpTo(top: number) {
  if (scroller) scroller.scrollTo(top, { immediate: true });
  else window.scrollTo({ top, behavior: "instant" });
}

export function SiteChrome() {
  // The (site) layout stays mounted across client navigation, so the bar follows the page shown.
  const path = usePathname();

  // Scripts run: /theme-init.js marks this before the first paint, but if that file ever fails to
  // load (it once was missing from a release), the scroll scenes would lose their scroll length
  // (`html[data-js]` gives the tracks their height) and jump to their last frame on the first
  // wheel tick. Mark it here too, so a missing file costs the theme flash, never the scroll.
  useEffect(() => {
    document.documentElement.setAttribute("data-js", "");
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const sentinel = document.querySelector("[data-nav-sentinel]");
    if (!sentinel) {
      root.dataset.nav = "float";
      return () => {
        delete root.dataset.nav;
      };
    }
    // The sentinel is the opening section itself: it floats once none of it is left under the
    // bar. (A thin marker would miss a jump past it, which never crosses a threshold.)
    const io = new IntersectionObserver(
      ([e]) => {
        root.dataset.nav =
          e && !e.isIntersecting && e.boundingClientRect.top < 0 ? "float" : "clear";
      },
      { rootMargin: "-64px 0px 0px 0px" },
    );
    io.observe(sentinel);
    return () => {
      io.disconnect();
      delete root.dataset.nav;
    };
  }, [path]);

  useEffect(() => {
    const live: {
      lenis: { destroy(): void; scrollTo(t: number, o: { immediate: boolean }): void } | null;
      cancelled: boolean;
    } = {
      lenis: null,
      cancelled: false,
    };

    // Where the pinned scenes lie, read when the page's layout changes, never per wheel event.
    let paces: [number, number][] = [];
    const ro = new ResizeObserver(() => {
      paces = Array.from(document.querySelectorAll<HTMLElement>("[data-paced]"), (el) => {
        const r = el.getBoundingClientRect();
        return [r.top + window.scrollY, r.bottom + window.scrollY - window.innerHeight];
      });
    });
    ro.observe(document.body);

    // Touch only (a phone, a tablet without a trackpad): Lenis would leave touch scrolling
    // native anyway (syncTouch off) and only add a handler to every scroll event, so the
    // platform's own scrolling runs alone. A tablet with a trackpad or mouse keeps it.
    const touchOnly = () => !window.matchMedia("(any-pointer: fine)").matches;
    // A function, so the check is read again after the import resolves.
    const unwanted = () => live.cancelled || !motionAllowed() || touchOnly() || live.lenis !== null;

    async function start() {
      if (unwanted()) return;
      const { default: Lenis } = await import("lenis");
      if (unwanted()) return;
      const lenis = new Lenis({
        autoRaf: true,
        // In-page links glide too; the offset keeps targets clear of the floating bar.
        anchors: { offset: -72 },
        // Touch keeps the platform's own scrolling (momentum and rubber band on iPhone).
        syncTouch: false,
        virtualScroll: (data) => {
          if (!data.event.type.includes("wheel") || data.event.ctrlKey) return true;
          const at = lenis.animatedScroll;
          if (!paces.some(([from, to]) => at >= from && at < to)) return true;
          data.deltaY = paced(data.deltaY, lenis.targetScroll - at, window.innerHeight);
          return true;
        },
      });
      live.lenis = lenis;
      scroller = lenis;
    }
    function stop() {
      live.lenis?.destroy();
      live.lenis = null;
      scroller = null;
    }
    // Reduced motion or the site's pause control: native scrolling.
    const onChange = () => (motionAllowed() ? void start() : stop());

    void start();
    const off = subscribeMotion(onChange);
    return () => {
      live.cancelled = true;
      ro.disconnect();
      off();
      stop();
    };
  }, []);

  return null;
}
