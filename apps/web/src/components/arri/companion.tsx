"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Arri } from "./arri";
import { readArriHidden, setArriHidden, subscribeArri } from "./arri-pref";

/** How long one peek stays before Arri ducks back. */
const PEEK_MS = 2600;
/** The quietest gap between two peeks. */
const GAP_MS = 9000;
/** Arri's size at the edge; it shows only where the gutter beside the content is this wide. */
const SIZE = 64;

interface Peek {
  key: number;
  side: "left" | "right";
  top: number;
}

/**
 * The site companion (docs/design-v4-plan.md, companion rules): while a visitor reads the public
 * pages, Arri peeks in from the side of the screen, at most once per section, and ducks back.
 *
 * - Decorative: the whole layer is `aria-hidden` and takes no pointer events.
 * - Never over text or actions: it appears only in the empty gutter beside the content column,
 *   so on screens without a gutter wide enough (phones, narrow windows) it does not appear.
 * - Only on the public site (it is mounted by the (site) layout); never on the door or inside
 *   the beta, so never on a screen where someone signs.
 * - "Hide Arri" in the footer is remembered; under reduced motion Arri appears as a still
 *   (no slide), and disappears without motion.
 */
export function ArriCompanion() {
  const hidden = useSyncExternalStore(subscribeArri, readArriHidden, () => true);
  const [peek, setPeek] = useState<Peek | null>(null);
  const last = useRef(0);
  // The (site) layout stays mounted across client navigation: watch the sections of the page
  // that is shown now, and forget those of the last one.
  const path = usePathname();

  useEffect(() => {
    if (hidden) return;
    const seen = new WeakSet<Element>();
    const timers = new Set<number>();
    let count = 0;

    // The empty space beside the content column (main is centred, its padding is empty too).
    const gutter = () => {
      const main = document.querySelector<HTMLElement>("main#main");
      if (!main) return 0;
      return main.getBoundingClientRect().left + parseFloat(getComputedStyle(main).paddingLeft);
    };

    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting || seen.has(e.target)) continue;
          const now = Date.now();
          if (now - last.current < GAP_MS || document.hidden) continue;
          if (gutter() < SIZE + 16) continue;
          seen.add(e.target);
          last.current = now;
          count += 1;
          const top = Math.round(window.innerHeight * (count % 2 ? 0.38 : 0.56));
          setPeek({ key: now, side: count % 2 ? "right" : "left", top });
          const t = window.setTimeout(() => setPeek(null), PEEK_MS);
          timers.add(t);
        }
      },
      { threshold: 0.35 },
    );
    // Sections on the landing and the public pages, after the opening. A section that already
    // has its own Arri (the close-up steps, a moment panel) gets no second one in the gutter.
    document.querySelectorAll("main#main section:not(:first-of-type)").forEach((s) => {
      if (!s.querySelector(".arri")) io.observe(s);
    });
    return () => {
      io.disconnect();
      for (const t of timers) window.clearTimeout(t);
      setPeek(null);
    };
  }, [hidden, path]);

  if (hidden || !peek) return null;
  return (
    <div className="arri-companion" aria-hidden="true" data-testid="arri-companion">
      <div
        key={peek.key}
        className={`arri-peek arri-peek-${peek.side}`}
        ref={(el) => el?.style.setProperty("--peek-top", `${peek.top}px`)}
      >
        <Arri state="peek" size={SIZE} />
      </div>
    </div>
  );
}

/** The footer's remembered switch: one fixed name, its state as pressed or not. */
export function ArriSwitch() {
  const hidden = useSyncExternalStore(subscribeArri, readArriHidden, () => false);
  return (
    <button
      type="button"
      className="arri-switch"
      data-testid="arri-switch"
      aria-pressed={hidden}
      onClick={() => setArriHidden(!hidden)}
    >
      Hide Arri
    </button>
  );
}
