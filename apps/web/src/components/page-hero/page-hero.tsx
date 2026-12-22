"use client";

import { useEffect, useRef, useState } from "react";
import { formatDateTime } from "@/components/ui";
import { useT } from "@/lib/i18n/client.tsx";
import type { T } from "@/lib/i18n/translate.ts";
import { formatUsdc } from "@/lib/arrha/amount";
import type { ContractsReport } from "@/lib/public-chain/contracts";
import type { Feed, FeedItem } from "@/lib/public-chain/feed";
import { Arri, type ArriMode, type ArriState, type PhoneScreen } from "@/components/arri";
import { Scene, type SceneLive, type SceneName } from "./scenes";
import { docTop, subscribeClock, wakeClock } from "@/components/site/scroll-clock";
import { motionAllowed, subscribeMotion } from "@/lib/motion/pause";
import { Shared } from "@/components/site/page-flow";
import "./page-hero.css";

/** Which Arri mode each scene carries. */
/** Close-up scenes: Arri's face, points and a big phone fill the stage. */
const CLOSE = new Set<SceneName>(["explaining", "choosing"]);

/** Which way Arri looks, so it faces the scene's subject. */
const FACING: Record<SceneName, "left" | "right"> = {
  choosing: "right",
  explaining: "right",
  guarding: "right",
  inspecting: "left",
  building: "right",
  stargazing: "right",
  posing: "left",
  reading: "right",
  signing: "right",
  lost: "right",
};

const MODE: Record<SceneName, ArriMode> = {
  choosing: "choosing",
  explaining: "explaining",
  guarding: "guarding",
  inspecting: "inspecting",
  building: "building",
  stargazing: "stargazing",
  posing: "posing",
  reading: "reading",
  signing: "signing",
  lost: "lost",
};

/** The newest record as the scene shows it: "HOLD", "20.00 held", and when. */
function newest(i: FeedItem, t: T) {
  const amount = t.number(formatUsdc(BigInt(i.amount)));
  const when = formatDateTime(i.at, { t });
  if (i.kind === "hold")
    return { kind: t("HOLD##tag"), what: t("{amount} held", { amount }), when };
  if (i.kind === "capture") {
    return { kind: t("CAPTURE##tag"), what: t("{amount} captured", { amount }), when };
  }
  return { kind: t("RELEASE##tag"), what: t("{amount} released", { amount }), when };
}

/** Live reads for the scenes that show one, through this app's cached GET routes (no relay). */
function useLive(name: SceneName): SceneLive {
  const t = useT();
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
          setLive({ event: newest(i, t) });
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
  }, [name, t]);
  return live;
}

/**
 * A page's hero stage: the scene's illustration set with Arri in the page's mode in front.
 * Decorative (the page's own words say the same), so hidden from assistive technology.
 *
 * Motion: an entrance that plays once and a short action (CSS, page-hero.css), and the scrub:
 * on the site's one scroll clock (components/site/scroll-clock.ts) it sets `--p` (0 to 1) on the hero's
 * track, which drives the kinetic word, the glass card, the dawn light and the layers'
 * parallax. Only while on screen. Under reduced motion or with motion paused (the footer's
 * control) every layer is still and the scene shows its finished frame (`--p: 1`).
 */
/** Arri in one beat of a page's mini flow: a state, the phone's screen, the framing. */
export interface ArriPose {
  arri?: ArriState;
  screen?: PhoneScreen;
  framing?: "full" | "closeup";
}

export function HeroStage({
  scene,
  closeup = false,
  poses,
}: {
  scene: SceneName;
  closeup?: boolean;
  /**
   * One Arri per beat of the page's mini flow, stacked and crossfaded on the same scrub as the
   * beat's word and line (page-hero.css, "The mini flow"), so each beat shows a different Arri.
   */
  poses?: readonly ArriPose[];
}) {
  const ref = useRef<HTMLDivElement>(null);
  const live = useLive(scene);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // In a subpage hero the scrub runs over its track (pinned on wide screens); elsewhere (the
    // 404, the beta home) only the parallax runs, while the stage leaves the screen.
    const track = el.closest<HTMLElement>(".hero-track");
    const hero = track?.querySelector<HTMLElement>(".page-hero") ?? null;
    const visual = el.closest<HTMLElement>(".hero-visual");
    // Layout is measured on resize only (the clock's rule): a frame reads no layout.
    let pinned = false;
    let trackTop = 0;
    let trackH = 1;
    let visualTop = 0;
    let elTop = 0;
    let elH = 1;
    const measure = () => {
      pinned = hero ? getComputedStyle(hero).position === "sticky" : false;
      if (track) {
        trackTop = docTop(track);
        trackH = track.offsetHeight;
      }
      // The visual's own top only matters in the flow (not pinned), where it scrolls normally.
      visualTop = docTop(visual ?? el);
      elTop = docTop(el);
      elH = el.offsetHeight;
    };
    measure();
    const ro = new ResizeObserver(() => {
      measure();
      wakeClock();
    });
    ro.observe(document.body);

    let on = true;
    const io = new IntersectionObserver(([e]) => {
      on = e?.isIntersecting ?? false;
      if (on) wakeClock();
    });
    io.observe(track ?? el);

    const paint = (y: number, vh: number) => {
      if (!motionAllowed()) {
        // Still: the finished frame.
        track?.style.setProperty("--p", "1");
        el.style.setProperty("--hero-p", "0");
        return;
      }
      if (!on) return;
      if (track) {
        // Pinned: over the track. In the flow (phones): over the first screen of scrolling
        // once the visual is on screen, so the beats play while it passes, first to last.
        const p = pinned
          ? (y - trackTop) / Math.max(1, trackH - vh)
          : (y - Math.max(0, visualTop - vh)) / (vh * 0.9);
        const c = Math.min(1, Math.max(0, p));
        track.style.setProperty("--p", c.toFixed(3));
        el.style.setProperty("--hero-p", c.toFixed(3));
      } else {
        const p = Math.min(1, Math.max(0, (y - elTop) / Math.max(1, elH)));
        el.style.setProperty("--hero-p", p.toFixed(3));
      }
    };
    const offClock = subscribeClock(({ y, vh }) => {
      paint(y, vh);
    });
    const offMotion = subscribeMotion(() => {
      // Pausing changes the hero's position (sticky or not): measure again.
      measure();
      paint(window.scrollY, window.innerHeight);
    });
    return () => {
      io.disconnect();
      ro.disconnect();
      offClock();
      offMotion();
    };
  }, []);

  // How it works: Arri's phone asks to approve, then shows the hold. Still frames show the
  // end of the story (held) at once.
  const close = closeup || CLOSE.has(scene);
  const [screen, setScreen] = useState<PhoneScreen>("approve");
  useEffect(() => {
    if (scene !== "explaining") return;
    const t = window.setTimeout(
      () => {
        setScreen("held");
      },
      motionAllowed() ? 2400 : 0,
    );
    return () => {
      window.clearTimeout(t);
    };
  }, [scene]);

  return (
    <div
      ref={ref}
      className={`hero-stage hero-${scene}${close ? " hero-closeup" : ""}`}
      data-testid="hero-stage"
      data-scene={scene}
      aria-hidden="true"
    >
      <svg className="hs-svg" viewBox="0 0 480 360" focusable="false">
        <Scene name={scene} live={live} />
      </svg>
      <div className="hs-near">
        <Shared name="arri">
          {poses && poses.length > 1 ? (
            <div className="hs-poses">
              {poses.map((pose, i) => {
                const near = (pose.framing ?? (close ? "closeup" : "full")) === "closeup";
                return (
                  <div key={i} className="hs-pose" data-b={i}>
                    <Arri
                      mode={pose.arri ?? MODE[scene]}
                      framing={near ? "closeup" : "full"}
                      facing={FACING[scene]}
                      {...(pose.screen ? { screen: pose.screen } : {})}
                      size={near ? 260 : 180}
                      look="pointer"
                    />
                  </div>
                );
              })}
            </div>
          ) : (
            <Arri
              mode={MODE[scene]}
              framing={close ? "closeup" : "full"}
              facing={FACING[scene]}
              {...(scene === "explaining" ? { screen } : {})}
              size={close ? 260 : 180}
              look="pointer"
            />
          )}
        </Shared>
      </div>
    </div>
  );
}
