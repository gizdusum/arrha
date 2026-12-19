"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Arri, VIEW_CLOSE, type PhoneScreen } from "@/components/arri/arri";
import { Phone } from "@/components/arri/arri-props";
import { readArriHidden, subscribeArri } from "@/components/arri/arri-pref";
import { docTop, subscribeClock, wakeClock } from "@/components/site/scroll-clock";
import "./scroll-v2.css";

const STEPS: { screen: PhoneScreen; title: string; body: string }[] = [
  {
    screen: "approve",
    title: "Approve a hold with a passkey.",
    body: "The hotel asks to hold up to 200. The guest checks the amount and the end date, then approves with Face ID or a fingerprint. A passkey is all it takes.",
  },
  {
    screen: "held",
    title: "The money stays in the guest's wallet.",
    body: "The 200 is marked held, not sent. The hotel can take up to that amount, only until the hold ends. A rule on chain stops the guest moving it away meanwhile.",
  },
  {
    screen: "released",
    title: "Capture what was used. The rest is free.",
    body: "At checkout the hotel takes 140. The other 60 is free again in the same moment, with nothing to refund and nobody to chase.",
  },
];

/**
 * Close-up "how it works" (scroll system v2, beat 4): a sticky split. The three steps scroll
 * on the left; on the right a close-up of Arri holds a phone whose screen swaps per step.
 * The step in view is read from the shared scroll clock against tops measured on resize.
 *
 * The steps are an ordered list a screen reader reads as text; the figure is decorative. When
 * Arri is hidden the phone stays (it carries the content), without the character around it.
 */
export function CloseSteps() {
  const listRef = useRef<HTMLOListElement>(null);
  const stickyRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const hidden = useSyncExternalStore(subscribeArri, readArriHidden, () => false);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const items = Array.from(list.children) as HTMLElement[];
    let mids: number[] = [];
    // Set on every measure, so a fresh layout is read once even if the page has not scrolled.
    let dirty = true;
    // Where the figure leaves: the bottom of its column, its own height and resting top, and the
    // bar's bottom edge. As its column scrolls away the figure fades out before it reaches the
    // bar, so the bar never cuts it.
    const sticky = stickyRef.current;
    let colBottom = 0;
    let stickyH = 0;
    let rest = 0;
    let bar = 0;
    const measure = () => {
      mids = items.map((el) => docTop(el) + el.offsetHeight / 2);
      const col = sticky?.parentElement;
      if (sticky && col) {
        colBottom = docTop(col) + col.offsetHeight;
        stickyH = sticky.offsetHeight;
        rest = parseFloat(getComputedStyle(sticky).top) || 0;
        bar = document.querySelector(".topbar-inner")?.getBoundingClientRect().bottom ?? 0;
      }
      dirty = true;
      wakeClock();
    };
    measure();
    // Its own size, and the page's: content above it can change height (a font swap).
    const ro = new ResizeObserver(measure);
    ro.observe(list);
    ro.observe(document.body);
    let last = -1;
    const off = subscribeClock(({ y, vh, moved }) => {
      if (!moved && !dirty) return;
      dirty = false;
      if (sticky) {
        // The figure's top on screen once its column pushes it up; at rest it sits at `rest`.
        const top = Math.min(rest, colBottom - stickyH - y);
        const span = Math.max(1, rest - bar);
        const on = Math.min(1, Math.max(0, (top - bar) / span));
        sticky.style.setProperty("--leave", on.toFixed(3));
      }
      // The step whose middle is nearest the reading line: a little above the middle on wide
      // screens, and below the close-up that rides at the top on a phone.
      const line = y + vh * (window.innerWidth < 720 ? 0.72 : 0.45);
      let best = 0;
      mids.forEach((m, i) => {
        if (Math.abs(m - line) < Math.abs((mids[best] ?? 0) - line)) best = i;
      });
      if (best !== last) {
        last = best;
        setActive(best);
      }
    });
    return () => {
      off();
      ro.disconnect();
    };
  }, []);

  const screen = STEPS[active]?.screen ?? "approve";

  return (
    <div className="close-steps" data-testid="close-steps">
      <ol className="close-steps-list" ref={listRef}>
        {STEPS.map((s, i) => (
          <li
            key={s.screen}
            className="close-step"
            data-active={i === active ? "" : undefined}
            data-testid={`close-step-${String(i + 1)}`}
          >
            <span className="close-step-n" aria-hidden="true">
              {String(i + 1).padStart(2, "0")}
            </span>
            <h3 className="close-step-title">{s.title}</h3>
            <p className="close-step-body">{s.body}</p>
          </li>
        ))}
      </ol>
      <div className="close-steps-media" aria-hidden="true">
        <div className="close-steps-sticky" data-screen={screen} ref={stickyRef}>
          <span className="close-steps-glow" />
          {hidden ? (
            // Arri hidden: the phone alone, the same size and place, and still (no mode, so
            // none of Arri's loops apply; scroll-v2.css stops the screen's own).
            <svg
              className="arri close-steps-arri close-steps-phone"
              data-framing="closeup"
              viewBox={VIEW_CLOSE}
              focusable="false"
            >
              <Phone screen={screen} x={0} y={60} tilt={-7} />
            </svg>
          ) : (
            <Arri
              mode="explaining"
              framing="closeup"
              screen={screen}
              size={380}
              className="close-steps-arri"
            />
          )}
        </div>
      </div>
    </div>
  );
}
