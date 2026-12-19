"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Arri, type ArriMode } from "@/components/arri/arri";
import { useArriHidden } from "@/components/arri/hide";
import { docTop, progress, subscribeClock, wakeClock } from "@/components/site/scroll-clock";
import { motionAllowed, subscribeMotion } from "@/lib/motion/pause";
import "./scroll-v2.css";

/**
 * A moment panel (scroll system v2, beat 5): a full-bleed sky, from night to dawn by `tone`,
 * held still while one glass card with the section's heading rides over it. Arri stands at
 * the card's edge in the section's mode (guarding for Safety, inspecting for the chain proof).
 *
 * The scroll progress through the panel (`--mp`, 0 to 1) only brightens the sky and moves the
 * skyline a little; the card is ordinary content in the flow. Without scripts, under reduced
 * motion and while the site's motion is paused, it is the panel at rest.
 */
export function MomentPanel({
  tone,
  mode,
  children,
}: {
  tone: "night" | "dawn";
  mode: ArriMode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const hidden = useArriHidden();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let top = 0;
    let length = 0;
    // Set on every measure and on entering, so the sky is right before the first scroll.
    let dirty = true;
    const measure = () => {
      top = docTop(el);
      length = el.offsetHeight;
      dirty = true;
      wakeClock();
    };
    measure();
    // Its own size, and the page's: content above it can change height (a font swap).
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(document.body);
    let near = false;
    // Paused (lib/motion/pause.ts): the panel at rest until resumed.
    let paused = !motionAllowed();
    const io = new IntersectionObserver(([e]) => {
      near = e?.isIntersecting ?? false;
      if (near) {
        dirty = true;
        wakeClock();
      }
    });
    io.observe(el);
    const off = subscribeClock(({ y, vh, moved }) => {
      if (!near || paused || (!moved && !dirty)) return;
      dirty = false;
      el.style.setProperty("--mp", progress(y, top - vh, length + vh).toFixed(4));
    });
    const offMotion = subscribeMotion(() => {
      paused = !motionAllowed();
      if (paused) el.style.removeProperty("--mp");
      else measure();
    });
    return () => {
      off();
      offMotion();
      io.disconnect();
      ro.disconnect();
    };
  }, []);

  return (
    <div className="moment" data-tone={tone} ref={ref}>
      <div className="moment-sky" aria-hidden="true">
        <span className="moment-sun" />
        <svg className="moment-skyline" viewBox="0 0 1200 120" preserveAspectRatio="none">
          <path d="M0 120V92h60v-14h40v14h70V70l14-22 14 22v22h80V60a40 40 0 0 1 80 0v32h60V74h30v18h90V40l10-26 10 26v52h70V80h50v12h120V66a34 34 0 0 1 68 0v26h90V78h40v14h204v28z" />
        </svg>
      </div>
      <div className="moment-body">
        <div className="moment-card">
          {hidden ? null : (
            <div className="moment-arri" aria-hidden="true">
              <Arri mode={mode} size={170} facing="left" />
            </div>
          )}
          {children}
        </div>
      </div>
    </div>
  );
}
