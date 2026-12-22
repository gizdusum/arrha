"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  docTop,
  follow,
  subscribeClock,
  wakeClock,
  type Spring,
} from "@/components/site/scroll-clock";
import { motionAllowed, subscribeMotion } from "@/lib/motion/pause";
import { Arri } from "./arri";

/** Arri's width in the footer, where the travel ends (`.footer-arri` in chrome.css). */
const LAND = 96;
/** Its scale while it travels beside the text: 64 px wide. */
const TRAVEL = 2 / 3;
/** The gutter beside the content must be this wide (Arri, plus air) for it to travel. */
const GUTTER_MIN = LAND * TRAVEL + 24;
/** How long the hop to the other side stays hidden. */
const HOP_MS = 200;

interface Layout {
  /** Top of each section's heading in the document, in page order. */
  anchors: number[];
  /** Gutter width beside the content column. */
  gutter: number;
  vw: number;
  /** Where the footer starts, and the most the page can scroll. */
  footerTop: number;
  maxY: number;
  /** The footer slot's left and top in the document. */
  slotX: number;
  slotY: number;
}

/**
 * The site companion: on the landing and every public page, one Arri travels with the reader
 * and ends the page standing at the far left of the footer (`.footer-arri`), its closing pose.
 *
 * - It rides in the empty gutter beside the content column, next to the section being read:
 *   it follows that section's heading up the screen and stays there, then hops to the other
 *   side (out, then in; never across the text) when the next section takes over. It leans with
 *   the speed of the scroll, and its eyes follow the pointer (Arri's own `look`).
 * - It steps away while another Arri is on screen (the story, the night, a page head, a close-up), so
 *   there is never a second one beside it.
 * - Over the footer it glides into the footer's slot and grows to its size; at the very end it
 *   is the footer's own Arri, waving.
 * - Decorative: aria-hidden and no pointer events. Only where the gutter is wide enough; on a
 *   phone or a narrow window the footer's Arri alone closes the page. No script: the same.
 * - Reduced motion or the site's pause: it still keeps its place by the text, without the
 *   springs or the hop, and Arri's own loops hold their still pose.
 */
export function ArriCompanion() {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);
  const [landing, setLanding] = useState(false);
  // The (site) layout stays mounted across client navigation: measure the page shown now.
  const path = usePathname();

  useEffect(() => {
    const root = document.documentElement;
    const main = document.querySelector<HTMLElement>("main#main");
    const slot = document.querySelector<HTMLElement>("[data-arri-slot]");
    const footer = slot?.closest("footer");
    if (!main || !slot || !footer) return;

    let lay: Layout | null = null;
    const measure = () => {
      const r = main.getBoundingClientRect();
      const gutter = r.left + parseFloat(getComputedStyle(main).paddingLeft);
      const sections = Array.from(main.querySelectorAll<HTMLElement>("section")).filter(
        (s) => !s.parentElement?.closest("section"),
      );
      const s = slot.getBoundingClientRect();
      const vh = window.innerHeight;
      lay = {
        anchors: sections.map((sec) => docTop(sec.querySelector<HTMLElement>("h1, h2") ?? sec)),
        gutter,
        vw: window.innerWidth,
        footerTop: docTop(footer),
        maxY: Math.max(0, root.scrollHeight - vh),
        slotX: s.left + window.scrollX,
        slotY: s.top + window.scrollY,
      };
      const on = gutter >= GUTTER_MIN;
      setActive(on);
      if (on) root.dataset.arriTravel = "on";
      else delete root.dataset.arriTravel;
      wakeClock();
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(document.body);

    // Another Arri on screen (outside this layer): step away.
    const seen = new Set<Element>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) seen.add(e.target);
        else seen.delete(e.target);
      }
      ref.current?.toggleAttribute("data-away", seen.size > 0);
      wakeClock();
    });
    main.querySelectorAll("svg.arri, .nt-stage").forEach((a) => io.observe(a));

    const x: Spring = { x: Number.NaN, v: 0 };
    const y: Spring = { x: Number.NaN, v: 0 };
    const lean: Spring = { x: 0, v: 0 };
    let side: "left" | "right" = "right";
    let hop = 0;
    let lastY = window.scrollY;
    let wasLanding = false;

    const off = subscribeClock(({ y: sy, vh, dt }) => {
      const el = ref.current;
      if (!el || !lay || lay.gutter < GUTTER_MIN) return false;
      const still = !motionAllowed();
      const size = LAND * TRAVEL;

      // The section being read: the last whose heading has passed 60% of the screen.
      const line = sy + vh * 0.6;
      let i = 0;
      lay.anchors.forEach((a, k) => {
        if (a <= line) i = k;
      });
      // Over the footer: into its slot (far left) by the end of the page. Half a screen before
      // the footer it hops to the left gutter, so the way down never crosses the text.
      const start = Math.min(lay.footerTop - vh, lay.maxY);
      const q = lay.maxY > start ? Math.min(1, Math.max(0, (sy - start) / (lay.maxY - start))) : 1;
      const want: "left" | "right" = sy > start - vh * 0.5 || i % 2 ? "left" : "right";
      const tx = want === "right" ? lay.vw - lay.gutter / 2 - size / 2 : lay.gutter / 2 - size / 2;
      // Beside the heading as it rises, then kept between 30% and 62% of the screen.
      const head = (lay.anchors[i] ?? sy) - sy;
      const ty = Math.min(vh * 0.62, Math.max(vh * 0.3, head));

      let more = false;
      if (Number.isNaN(x.x) || still) {
        x.x = tx;
        y.x = ty;
        side = want;
      } else if (want !== side && !hop) {
        // Out on this side, in on the other: never across the text.
        el.setAttribute("data-hop", "");
        hop = window.setTimeout(() => {
          side = want;
          x.x = tx;
          x.v = 0;
          hop = 0;
          el.removeAttribute("data-hop");
          wakeClock();
        }, HOP_MS);
      }
      if (!still) {
        if (side === want) more = follow(x, tx, dt, 90) || more;
        more = follow(y, ty, dt, 90) || more;
        // Lean with the scroll's speed: a few degrees, back upright when it stops.
        const speed = dt > 0 ? (sy - lastY) / dt : 0;
        more = follow(lean, Math.max(-9, Math.min(9, speed / 140)), dt, 60) || more;
      } else {
        lean.x = 0;
      }
      lastY = sy;

      // Down the gutter to the slot's height, then the last quarter steps in and grows to the
      // footer's size: the slot's own row, empty but for Arri.
      const smooth = (t: number) => t * t * (3 - 2 * t);
      const e = smooth(q);
      const inward = smooth(Math.min(1, Math.max(0, (q - 0.75) / 0.25)));
      const px = x.x + (lay.slotX - x.x) * inward;
      const py = y.x + (lay.slotY - sy - y.x) * e;
      const scale = TRAVEL + (1 - TRAVEL) * inward;
      const rot = lean.x * (1 - e);
      el.style.setProperty(
        "transform",
        `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) rotate(${rot.toFixed(2)}deg) scale(${scale.toFixed(3)})`,
      );
      el.toggleAttribute("data-landing", q > 0);
      const nowLanding = q > 0.5;
      if (nowLanding !== wasLanding) {
        wasLanding = nowLanding;
        setLanding(nowLanding);
      }
      // Home: the footer's own Arri takes over, in the same place and pose.
      const home = q >= 0.999 || sy >= lay.maxY - 2;
      el.toggleAttribute("data-home", home);
      // Written only when it changes: an attribute on <html> invalidates style even when the
      // value is the same.
      if (home) {
        if (root.dataset.arriTravel !== "home") root.dataset.arriTravel = "home";
      } else if (root.dataset.arriTravel === "home") root.dataset.arriTravel = "on";
      return more;
    });
    const offMotion = subscribeMotion(wakeClock);
    wakeClock();

    return () => {
      off();
      offMotion();
      ro.disconnect();
      io.disconnect();
      if (hop) window.clearTimeout(hop);
      delete root.dataset.arriTravel;
      setLanding(false);
    };
  }, [path]);

  if (!active) return null;
  return (
    <div className="arri-companion" aria-hidden="true">
      <div className="arri-travel" ref={ref} data-testid="arri-companion">
        <Arri mode={landing ? "waving" : "idle"} size={LAND} look="pointer" />
      </div>
    </div>
  );
}
