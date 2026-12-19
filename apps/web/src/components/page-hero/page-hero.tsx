"use client";

import { useEffect, useRef, useState } from "react";
import { formatDateTime } from "@/components/ui";
import { formatUsdc } from "@/lib/arrha/amount";
import type { ContractsReport } from "@/lib/public-chain/contracts";
import type { Feed } from "@/lib/public-chain/feed";
import { ArriInMode, type ArriMode } from "./arri-mode";
import { Scene, type SceneLive, type SceneName } from "./scenes";
import "./page-hero.css";

/** Which Arri mode each scene carries (terms reads too, then signs). */
const MODE: Record<SceneName, ArriMode> = {
  choosing: "choosing",
  explaining: "explaining",
  guarding: "guarding",
  inspecting: "inspecting",
  building: "building",
  stargazing: "stargazing",
  posing: "posing",
  reading: "reading",
  signing: "reading",
  lost: "lost",
};

/** Live reads for the scenes that show one, through this app's cached GET routes (no relay). */
function useLive(name: SceneName): SceneLive {
  const [live, setLive] = useState<SceneLive>({});
  useEffect(() => {
    const ctl = new AbortController();
    if (name === "inspecting") {
      fetch("/api/chain/ledger", { signal: ctl.signal, headers: { accept: "application/json" } })
        .then((r) => (r.ok ? (r.json() as Promise<Feed>) : Promise.reject(new Error())))
        .then((feed) => {
          const i = feed.ok ? feed.items[0] : undefined;
          if (!i) {
            setLive({ event: null });
            return;
          }
          const n = formatUsdc(BigInt(i.amount));
          const what = i.kind === "hold" ? "held" : i.kind === "capture" ? "captured" : "released";
          setLive({
            event: { kind: i.kind.toUpperCase(), what: `${n} ${what}`, when: formatDateTime(i.at) },
          });
        })
        .catch(() => {
          if (!ctl.signal.aborted) setLive({ event: null });
        });
    }
    if (name === "guarding") {
      fetch("/api/chain/contracts", { signal: ctl.signal })
        .then((r) => (r.ok ? (r.json() as Promise<ContractsReport>) : Promise.reject(new Error())))
        .then((rep) => {
          if (!rep.ok) {
            setLive({ match: null });
            return;
          }
          const ok = rep.contracts.filter((c) => c.wasm !== null && c.wasm === c.expectedWasm);
          setLive({ match: { ok: ok.length, of: rep.contracts.length } });
        })
        .catch(() => {
          if (!ctl.signal.aborted) setLive({ match: null });
        });
    }
    return () => ctl.abort();
  }, [name]);
  return live;
}

/**
 * A page's hero stage: the scene's illustration set with Arri in the page's mode in front.
 * Decorative (the page's own words say the same), so hidden from assistive technology.
 *
 * Motion: an entrance that plays once and a short action (CSS, page-hero.css); a scroll-linked
 * parallax of the three layers while the hero leaves the screen (`--hero-p`, 0 to 1, set from
 * one passive scroll listener, only while the stage is on screen). Under reduced motion every
 * layer is still and the scene shows its finished frame.
 */
export function HeroStage({ scene, closeup = false }: { scene: SceneName; closeup?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const live = useLive(scene);

  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    let on = false;
    const paint = () => {
      frame = 0;
      const r = el.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, -r.top / Math.max(1, r.height)));
      el.style.setProperty("--hero-p", p.toFixed(3));
    };
    const onScroll = () => {
      if (on && !frame) frame = requestAnimationFrame(paint);
    };
    const io = new IntersectionObserver(([e]) => {
      on = e?.isIntersecting ?? false;
      if (on) onScroll();
    });
    io.observe(el);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      io.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  return (
    <div
      ref={ref}
      className={`hero-stage hero-${scene}${closeup ? " hero-closeup" : ""}`}
      data-testid="hero-stage"
      data-scene={scene}
      aria-hidden="true"
    >
      <svg className="hs-svg" viewBox="0 0 480 360" focusable="false">
        <Scene name={scene} live={live} />
      </svg>
      <div className="hs-near">
        <ArriInMode mode={MODE[scene]} closeup={closeup} size={closeup ? 220 : 140} />
      </div>
    </div>
  );
}
