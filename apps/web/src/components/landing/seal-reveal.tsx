"use client";

import { useEffect, useRef } from "react";
import { Mark } from "@/components/brand/mark";
import {
  docTop,
  follow,
  progress,
  subscribeClock,
  wakeClock,
  type Spring,
} from "@/components/site/scroll-clock";
import { motionAllowed, subscribeMotion } from "@/lib/motion/pause";
import "./scroll-v2.css";

/**
 * The seal press, our wordmark reveal (scroll system v2, beat 3): on scroll the gold ring drops,
 * turns a quarter turn to face the reader, the Arrha mark appears inside it with a soft flash,
 * then the wordmark types in beside it.
 *
 * One number drives it all: `--sp`, the scroll progress through the pinned track, smoothed by a
 * spring on the shared scroll clock; the CSS maps ranges of it to each move. Without scripts,
 * under reduced motion and while the site's motion is paused it is the sealed end state,
 * unpinned (the pin is keyed on html[data-js] and data-motion, both set before first paint).
 * Decorative: the wordmark is in the bar and the footer, so the whole block is aria-hidden.
 */
export function SealReveal() {
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    // The pin itself is CSS (html[data-js] and motion allowed), so nothing shifts on hydration.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Paused (lib/motion/pause.ts): the sealed end state, the CSS default, until resumed.
    let paused = !motionAllowed();
    let top = 0;
    let length = 0;
    const measure = () => {
      top = docTop(track);
      length = track.offsetHeight;
      wakeClock();
    };
    measure();
    // Its own size, and the page's: content above it can change height (a font swap).
    const ro = new ResizeObserver(measure);
    ro.observe(track);
    ro.observe(document.body);
    const s: Spring = { x: 0, v: 0 };
    let near = false;
    let fresh = true;
    const io = new IntersectionObserver(
      ([e]) => {
        near = e?.isIntersecting ?? false;
        if (near) wakeClock();
      },
      { rootMargin: "50% 0px" },
    );
    io.observe(track);
    const off = subscribeClock(({ y, vh, dt }) => {
      if (!near || paused) return false;
      const target = progress(y, top - vh * 0.15, length - vh * 0.85);
      // Arriving mid-track (a reload, the back button): start where the scroll already is.
      if (fresh) {
        s.x = target;
        s.v = 0;
        fresh = false;
      }
      const moving = follow(s, target, dt, 90);
      track.style.setProperty("--sp", s.x.toFixed(4));
      return moving;
    });
    const offMotion = subscribeMotion(() => {
      paused = !motionAllowed();
      if (paused) {
        track.style.removeProperty("--sp");
      } else {
        // Resumed: the pin is back, so measure again and start where the scroll is.
        fresh = true;
        measure();
      }
    });
    return () => {
      off();
      offMotion();
      io.disconnect();
      ro.disconnect();
    };
  }, []);

  return (
    <div className="seal-reveal" ref={trackRef} aria-hidden="true" data-testid="seal-reveal">
      <div className="seal-reveal-stage">
        <div className="seal-reveal-lockup">
          <div className="seal-reveal-ring">
            <span className="seal-reveal-flash" />
            <svg className="seal-reveal-band" viewBox="-50 -50 100 100">
              <circle r="44" fill="none" stroke="#6b3c0e" strokeWidth="9" />
              <circle r="44" fill="none" stroke="#ffd27a" strokeWidth="4.5" />
              <path
                d="M-30-24A38 38 0 0 1-8-38"
                fill="none"
                stroke="#fff8ea"
                strokeWidth="2.4"
                strokeLinecap="round"
                opacity=".75"
              />
            </svg>
            <span className="seal-reveal-mark">
              <Mark size={64} />
            </span>
          </div>
          <p className="seal-reveal-word">
            <span>
              Arrha<span className="seal-reveal-dot">.</span>
            </span>
            <span className="seal-reveal-caret" />
          </p>
        </div>
      </div>
    </div>
  );
}
