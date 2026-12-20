"use client";

import { useEffect, useRef } from "react";
import { Mark } from "@/components/brand/mark";
import { docTop, subscribeClock, wakeClock } from "@/components/site/scroll-clock";
import { motionAllowed, subscribeMotion } from "@/lib/motion/pause";

const smooth = (x: number) => {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return t * t * (3 - 2 * t);
};

/**
 * The proof's theme moment (owner, 20 Dec): as the proof section scrolls in, the page floods
 * with Arri's star yellow, as if the theme changed, and the round Arrha seal rises in the middle
 * and presses down; on leaving, the night comes back.
 *
 * - Scroll linked through the site's one scroll clock. The amber never blends with the night:
 *   it is a clean circle that grows out of the seal (`--flood-r` at `--flood-x`/`--flood-y`, a
 *   clip-path on a fixed layer; the properties live on `.flood-layer`, never on <html>, and the
 *   layers are hidden while there is no flood) with a thin bright rim, and shrinks back on the way out, so
 *   every pixel is either night or amber. `--flood` (0 to 1) is the share of the way to a full
 *   screen; `--seal` on the section raises the seal. Places are measured on resize, not per
 *   frame.
 * - The ink changes once, at the flood's midpoint: `html[data-flood]` swaps the colour tokens
 *   for dark ink on amber (chrome.css), with a short colour transition while it switches.
 * - Under reduced motion and with the site's motion paused it is instant: flooded while the
 *   section holds the middle of the screen, night otherwise, the seal already pressed.
 * - Decorative: the layer and the seal are aria-hidden; nothing is said twice to a reader.
 */
export function ProofFlood({ target = "proof" }: { target?: string }) {
  const layerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const section = document.getElementById(target);
    const layer = layerRef.current;
    if (!section || !layer) return;
    const root = document.documentElement;
    const seal = section.querySelector<HTMLElement>(".proof-seal");
    let top = 0;
    let height = 0;
    let sealX = 0;
    let sealY = 0;
    let vw = 0;
    let flooded = false;
    let switchTimer = 0;
    const measure = () => {
      vw = root.clientWidth;
      top = docTop(section);
      height = section.offsetHeight;
      // The seal's place in the section, as laid out (its rise is a transform, not layout).
      if (seal) {
        sealX = seal.offsetLeft + seal.offsetWidth / 2 + section.getBoundingClientRect().left;
        sealY = seal.offsetTop + seal.offsetHeight / 2;
      } else {
        sealX = window.innerWidth / 2;
        sealY = 0;
      }
    };
    measure();
    // Written only when they change, and only on the flood's own layer (and the section for the
    // seal): a custom property on <html> would restyle the whole page every frame.
    const painted = new Map<string, string>();
    const set = (k: string, v: string, el: HTMLElement = layer) => {
      const key = el === layer ? k : `s${k}`;
      if (painted.get(key) === v) return;
      painted.set(key, v);
      el.style.setProperty(k, v);
    };
    const num = (v: number) => String(Math.round(v * 1000) / 1000);

    const off = subscribeClock(({ y, vh }) => {
      const t = top - y;
      const b = t + height;
      let flood: number;
      let seal: number;
      if (motionAllowed()) {
        // In as the section's top climbs from 85% to 50% of the screen; out as its bottom
        // climbs from 70% to 40%, so the night is back before the next section is read.
        const fin = smooth((vh * 0.85 - t) / (vh * 0.35));
        const fout = smooth((b - vh * 0.4) / (vh * 0.3));
        flood = Math.min(fin, fout);
        seal = smooth((fin - 0.15) / 0.75);
      } else {
        flood = t < vh * 0.5 && b > vh * 0.5 ? 1 : 0;
        seal = 1;
      }
      // The circle: from the seal's centre to the farthest corner of the screen. With no flood
      // the circle is empty wherever it sits, so its centre is not followed (no paint at all).
      set("--flood", num(flood));
      if (flood > 0) {
        const cy = t + sealY;
        const far = Math.hypot(
          Math.max(sealX, vw - sealX),
          Math.max(Math.abs(cy), Math.abs(vh - cy)),
        );
        set("--flood-r", `${(flood * far).toFixed(1)}px`);
        set("--flood-x", `${sealX.toFixed(1)}px`);
        set("--flood-y", `${cy.toFixed(1)}px`);
      } else set("--flood-r", "0px");
      layer.toggleAttribute("data-on", flood > 0);
      set("--seal", num(seal), section);
      const now = flood >= 0.5;
      if (now !== flooded) {
        flooded = now;
        if (motionAllowed()) {
          root.dataset.floodSwitch = "";
          window.clearTimeout(switchTimer);
          switchTimer = window.setTimeout(() => delete root.dataset.floodSwitch, 420);
        }
        if (now) root.dataset.flood = "";
        else delete root.dataset.flood;
      }
    });
    const ro = new ResizeObserver(() => {
      measure();
      wakeClock();
    });
    ro.observe(section);
    ro.observe(document.body);
    const offMotion = subscribeMotion(wakeClock);
    return () => {
      off();
      offMotion();
      ro.disconnect();
      window.clearTimeout(switchTimer);
      delete root.dataset.flood;
      delete root.dataset.floodSwitch;
      for (const k of ["--flood", "--flood-r", "--flood-x", "--flood-y"])
        layer.style.removeProperty(k);
    };
  }, [target]);

  return (
    <div className="flood-layer" ref={layerRef} aria-hidden="true">
      <div className="flood" aria-hidden="true" />
      <div className="flood-rim" aria-hidden="true" />
    </div>
  );
}

/** The round Arrha seal that rises and presses as the flood comes in. Decorative. */
export function ProofSeal() {
  return (
    <div className="proof-seal" aria-hidden="true" data-testid="proof-seal">
      <span className="proof-seal-ring" />
      <span className="proof-seal-disc">
        <Mark size={44} />
      </span>
    </div>
  );
}
