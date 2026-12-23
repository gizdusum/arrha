"use client";

import Link from "next/link";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import {
  pointerFine,
  readPointer,
  subscribePointer,
  subscribePointerKind,
} from "@/components/site/pointer-clock";
import {
  docTop,
  follow,
  subscribeClock,
  wakeClock,
  type Spring,
} from "@/components/site/scroll-clock";
import { formatDateTime } from "@/components/ui";
import { formatUsdc } from "@/lib/arrha/amount";
import { useT } from "@/lib/i18n/client";
import { motionAllowed, subscribeMotion } from "@/lib/motion/pause";
import { weakDevice } from "@/lib/motion/weak-device";
import type { Feed, FeedItem } from "@/lib/public-chain/feed";
import { txUrl } from "@/lib/testnet-proof";
import { createNight, type NightGl } from "./night-gl";
import { STORY_TAIL } from "../story/story-model";
import {
  LIMIT,
  OVER,
  SCENES,
  USED,
  clamp01,
  clockText,
  frameAt,
  guardFigure,
  onStage,
  reach,
  readAt,
  smooth,
  type Scene,
} from "./night-model";
import "./night.css";

/**
 * "One night with Arri" (owner, 23 Dec): the landing's second movement. One night,
 * from a promise at dusk to the final amount at sunrise, in five full-screen pictures; each says one thing that is true of
 * Arrha and plays its figure (the limit, the refused 201, the newest public record, 140 of 200).
 *
 * - One sticky stage over a tall track. The scroll is never taken over: no snap, no pull back.
 *   The next scene opens inside a gold ring, the hold's own ring, from where Arri stands.
 * - No empty screen on either side: the first ring opens over the finished story, from where Arri
 *   stands in it (story-model.ts, STORY_TAIL), and the last one closes over the finale, into the full stop
 *   of the slogan (`[data-night-end]`).
 * - The pictures are plain <img>s and work alone. Where WebGL runs on a GPU, night-gl.ts draws
 *   the same files with their depth maps, so the camera moves into them and the pointer looks
 *   around; it fades in only once it has drawn.
 * - The words and links are real page content in reading order, never hidden from a screen
 *   reader. A link that takes the keyboard focus brings its own scene to the screen.
 * - Reduced motion, the site's pause, or no scripts: the same five scenes as a plain sequence
 *   (night.css), every figure finished.
 */
const TALL = "(max-aspect-ratio: 4/5)";
const RATIO = { wide: 1672 / 941, tall: 941 / 1672 } as const;
/** Screens of scroll before the first scene is read, and for the ring to close at the end. */
const LEAD = STORY_TAIL;
const CLOSE = 0.8;
const MAX_DPR = 1.75;
const MAX_PIXELS = 2.6e6;

const src = (s: Scene, shape: "wide" | "tall") => `/night/${s.id}-${shape}.webp`;
const depthSrc = (s: Scene, shape: "wide" | "tall") => `/night/${s.id}-${shape}-depth.webp`;

/** The newest hold on testnet, or null until (and unless) the chain answers. */
function useNewestHold(near: boolean): FeedItem | null {
  const [item, setItem] = useState<FeedItem | null>(null);
  useEffect(() => {
    if (!near) return;
    const ctl = new AbortController();
    fetch("/api/chain/ledger", { signal: ctl.signal, headers: { accept: "application/json" } })
      .then((r) => (r.ok ? (r.json() as Promise<Feed>) : null))
      .then((feed) => {
        if (feed?.ok) setItem(feed.items.find((i) => i.kind === "hold") ?? null);
      })
      .catch(() => undefined);
    return () => ctl.abort();
  }, [near]);
  return item;
}

function Figure({ id, near }: { id: Scene["id"]; near: boolean }): ReactNode {
  const t = useT();
  const hold = useNewestHold(near && id === "ledger");
  if (id === "promise")
    return (
      <p className="nt-figure">
        <b className="nt-n" data-n="limit">
          {LIMIT}
        </b>
        <span className="nt-unit">{t("test USDC, still in your wallet")}</span>
      </p>
    );
  if (id === "guard")
    return (
      <>
        <p className="nt-figure nt-guard" aria-hidden="true">
          <b className="nt-n" data-n="guard">
            {LIMIT}
          </b>
          <span className="nt-refused">{t("{n} refused", { n: String(OVER) })}</span>
        </p>
        <Link className="nt-link" href="/safety">
          {t("How the contract refuses it")}
        </Link>
      </>
    );
  if (id === "ledger")
    return (
      <>
        <p className="nt-figure nt-record" data-testid="night-record">
          {hold ? (
            <a href={txUrl(hold.txHash)} target="_blank" rel="noopener noreferrer">
              <span className="nt-live" aria-hidden="true" />
              <span>
                {t("Newest hold: {amount} test USDC", {
                  amount: t.number(formatUsdc(BigInt(hold.amount))),
                })}
              </span>
              <time dateTime={hold.at}>{formatDateTime(hold.at, { t })}</time>
            </a>
          ) : null}
        </p>
        <Link className="nt-link" href="/ledger">
          {t("Open the public ledger")}
        </Link>
      </>
    );
  if (id === "morning")
    return (
      <div className="nt-figure nt-split">
        <p>
          <b className="nt-n" data-n="used">
            {USED}
          </b>
          <span className="nt-unit">{t("charged")}</span>
        </p>
        <p>
          <b className="nt-n" data-n="free">
            {LIMIT - USED}
          </b>
          <span className="nt-unit">{t("free again")}</span>
        </p>
        <span className="nt-bar" aria-hidden="true">
          <i />
        </span>
      </div>
    );
  return null;
}

export function Night() {
  const t = useT();
  const trackRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);

  useEffect(() => {
    const track = trackRef.current;
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!track || !stage || !canvas) return;
    const root = document.documentElement;
    const all = <T extends HTMLElement>(sel: string) => [...stage.querySelectorAll<T>(sel)];
    const plates = all<HTMLElement>(".nt-plate");
    const images = all<HTMLImageElement>(".nt-plate img");
    const words = all<HTMLElement>(".nt-copy");
    const numbers = new Map(all<HTMLElement>("[data-n]").map((e) => [e.dataset.n ?? "", e]));
    const guard = stage.querySelector<HTMLElement>(".nt-guard");
    const time = stage.querySelector<HTMLElement>(".nt-time");
    const phases = all<HTMLElement>(".nt-phase");
    const rim = stage.querySelector<HTMLElement>(".nt-rim");
    const tallQ = window.matchMedia(TALL);

    let gl: NightGl | null = null;
    let glTried = false;
    let live = false;
    let on = false;
    let raf = 0;
    let odd = false;
    let last = 0;
    let clock = 0;
    let top = 0;
    let length = 0;
    let w = 1;
    let h = 1;
    let y = window.scrollY;
    let vh = window.innerHeight;
    const scroll: Spring = { x: Number.NaN, v: 0 };
    const px: Spring = { x: 0, v: 0 };
    const py: Spring = { x: 0, v: 0 };
    let tx = 0;
    let ty = 0;

    // Written only when they change; every write lands on one small element.
    const seen = new WeakMap<HTMLElement, Record<string, string>>();
    const css = (el: HTMLElement | null | undefined, k: string, v: string) => {
      if (!el) return;
      const m = seen.get(el) ?? {};
      if (m[k] === v) return;
      m[k] = v;
      seen.set(el, m);
      el.style.setProperty(k, v);
    };
    const text = (el: HTMLElement | null | undefined, v: string) => {
      if (el && el.textContent !== v) el.textContent = v;
    };
    const n3 = (v: number) => String(Math.round(v * 1000) / 1000);
    const shape = () => (tallQ.matches ? "tall" : "wide");

    /** Where Arri stands in the story (its star shares the place): followed while the ring opens
        there, because after a fast scroll Arri is still on the way. */
    let star: [number, number] | null = null;
    const starPoint = (): [number, number] | null => {
      const r = document
        .querySelector("[data-testid=story-track] .st-star")
        ?.getBoundingClientRect();
      return r && r.width > 0 ? [r.left + r.width / 2, r.top + r.height / 2] : null;
    };
    /** The slogan's full stop in the finale, in document pixels: the last ring closes there. */
    let stop: [number, number] | null = null;

    /** One frame. The numbers come from the scroll's spring, so it plays back as it played on. */
    const paint = () => {
      const s = scroll.x;
      const end = top + length - h;
      const open = smooth((s - top) / (vh * LEAD));
      const shut = smooth((s - (end - vh * CLOSE)) / (vh * CLOSE));
      const from = top + vh * LEAD;
      const p = clamp01((s - from) / Math.max(1, end - vh * CLOSE - from));
      const f = frameAt(p);
      const kind = shape();
      const spot = (i: number): [number, number] => {
        const sc = SCENES[i];
        return sc ? onStage(sc[kind], RATIO[kind], w, h) : [w / 2, h / 2];
      };

      // The section's own ring: it opens the night on the way in and closes it on the way out.
      if (open <= 0) star = null;
      else if (open < 1) star = starPoint() ?? star;
      const mix = (a: [number, number], b: [number, number], k: number): [number, number] => [
        a[0] + (b[0] - a[0]) * k,
        a[1] + (b[1] - a[1]) * k,
      ];
      const [ix, iy] =
        shut > 0 && stop
          ? mix(spot(SCENES.length - 1), [stop[0], stop[1] - s - Math.min(0, end - s)], shut)
          : mix(star ?? spot(0), spot(0), open);
      const iris = Math.min(open, 1 - shut);
      const whole = iris >= 0.999;
      const ir = whole ? reach(ix, iy, w, h) * 2 : iris * reach(ix, iy, w, h);
      const [rx, ry] = spot(f.next);
      const rr = f.ring * reach(rx, ry, w, h) * 1.02;
      const rimOf = (r: number) => Math.min(1, r * 12) * Math.min(1, (1 - r) * 5);

      if (live && gl) {
        const k = canvas.width / w;
        gl.draw({
          a: f.base,
          b: f.next,
          da: f.dolly[f.base] ?? 0,
          db: f.dolly[f.next] ?? 0,
          ring: [rx * k, ry * k, rr * k],
          iris: [ix * k, iy * k, ir * k],
          rim: rimOf(f.ring),
          irisRim: rimOf(iris),
          px: px.x,
          py: py.x,
          t: clock,
        });
      } else {
        plates.forEach((el, i) => {
          const shown = i === f.base || (i === f.next && f.ring > 0);
          css(el, "visibility", shown && iris > 0 ? "visible" : "hidden");
          if (!shown) return;
          const isNext = i === f.next && f.ring > 0 && i !== f.base;
          const [cx, cy, r] = isNext ? [rx, ry, rr] : [ix, iy, ir];
          css(
            el,
            "clip-path",
            whole && !isNext
              ? "none"
              : `circle(${r.toFixed(1)}px at ${cx.toFixed(1)}px ${cy.toFixed(1)}px)`,
          );
          css(images[i], "transform", `scale(${n3(1.03 + (f.dolly[i] ?? 0) * 0.07)})`);
        });
        const moving = f.ring > 0 ? f.ring : iris;
        const [mx, my, mr] = f.ring > 0 ? [rx, ry, rr] : [ix, iy, ir];
        css(rim, "opacity", n3(rimOf(moving)));
        css(rim, "transform", `translate(${mx.toFixed(1)}px, ${my.toFixed(1)}px)`);
        css(rim, "--r", `${mr.toFixed(1)}px`);
      }

      const said = clamp01((iris - 0.75) / 0.25);
      css(stage, "--said", n3(said));
      words.forEach((el, i) => {
        const o = (f.copy[i] ?? 0) * said;
        css(el, "opacity", n3(o));
        css(el, "transform", `translate3d(0, ${((1 - o) * 26).toFixed(1)}px, 0)`);
        css(el, "pointer-events", o > 0.6 ? "auto" : "none");
      });
      const fig = f.figure;
      text(numbers.get("limit"), String(Math.round(LIMIT * (fig[1] ?? 1))));
      const g = guardFigure(fig[2] ?? 1);
      text(numbers.get("guard"), String(g.value));
      guard?.toggleAttribute("data-over", g.value === OVER);
      guard?.toggleAttribute("data-refused", g.refused);
      const m = fig[4] ?? 1;
      text(numbers.get("used"), String(Math.round(USED * m)));
      text(numbers.get("free"), String(Math.round((LIMIT - USED) * m)));
      css(words[4], "--fill", n3(m));
      text(time, clockText(f.clock));
      css(stage, "--arc", n3((f.clock - (SCENES[0]?.clock ?? 0)) / 770));
      phases.forEach((el, i) => el.toggleAttribute("data-on", i === f.active));
      stage.dataset.scene = String(f.active);
      // Fully covered: the sea behind has nothing to show, so it stops drawing.
      const covers = whole && s >= top && s <= end;
      if (covers !== root.hasAttribute("data-night")) root.toggleAttribute("data-night", covers);
    };

    const step = (now: number) => {
      raf = 0;
      if (!on || document.hidden || !motionAllowed()) return;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      clock += dt;
      if (Number.isNaN(scroll.x) || Math.abs(scroll.x - y) > vh * 3) {
        scroll.x = y;
        scroll.v = 0;
      }
      // Springs settle on a share of the screen, so "at rest" means the same on every size.
      const rel: Spring = { x: scroll.x / vh, v: scroll.v };
      const a = follow(rel, y / vh, dt, 190);
      scroll.x = rel.x * vh;
      scroll.v = rel.v;
      const b = follow(px, tx, dt, 40);
      const c = follow(py, ty, dt, 40);
      const moving = a || b || c;
      odd = !odd;
      // At rest only the light breathes: half the frames are enough. Without WebGL, none.
      if (moving || dirty || (live && odd)) {
        dirty = false;
        paint();
      }
      if (moving || live) raf = requestAnimationFrame(step);
      else last = 0;
    };
    let dirty = true;
    const wake = () => {
      dirty = true;
      if (!raf && on) raf = requestAnimationFrame(step);
    };

    const measure = () => {
      top = docTop(track);
      length = track.offsetHeight;
      const mark = document.querySelector<HTMLElement>("[data-night-end]");
      stop = mark
        ? [
            mark.getBoundingClientRect().left + mark.offsetWidth / 2,
            docTop(mark) + mark.offsetHeight * 0.8,
          ]
        : null;
      const cw = stage.clientWidth || 1;
      const ch = stage.clientHeight || 1;
      if (cw !== w || ch !== h) {
        w = cw;
        h = ch;
        size();
      }
      wake();
    };
    const size = () => {
      if (!gl) return;
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      const k = Math.min(dpr, Math.sqrt(MAX_PIXELS / (w * h)));
      gl.resize(w * k, h * k);
    };

    // The same picture files the page shows, with their depth maps, one after the other.
    let round = 0;
    const loadAll = async () => {
      const mine = ++round;
      const kind = shape();
      for (const [i, sc] of SCENES.entries()) {
        const load = async (url: string) => {
          const im = new Image();
          im.src = url;
          await im.decode();
          return im;
        };
        try {
          const [pic, depth] = await Promise.all([load(src(sc, kind)), load(depthSrc(sc, kind))]);
          if (mine !== round || !gl) return;
          gl.load(i, pic, depth, RATIO[kind]);
        } catch {
          return; // A file did not come: the plain pictures stay.
        }
      }
      live = true;
      stage.dataset.gl = "";
      wake();
    };
    const startGl = () => {
      if (glTried || weakDevice() || !motionAllowed()) return;
      glTried = true;
      gl = createNight(canvas);
      if (!gl) return;
      size();
      void loadAll();
    };
    const stopGl = () => {
      live = false;
      delete stage.dataset.gl;
      wake();
    };
    const onLost = (e: Event) => {
      e.preventDefault();
      round++;
      gl = null;
      stopGl();
    };
    canvas.addEventListener("webglcontextlost", onLost);
    const onShape = () => {
      if (gl) {
        stopGl();
        void loadAll();
      }
    };
    tallQ.addEventListener("change", onShape);

    let pointerOff: (() => void) | null = null;
    const syncPointer = () => {
      const want = on && motionAllowed() && pointerFine();
      if (want && !pointerOff) {
        const aim = (q: { x: number; y: number }) => {
          tx = Math.max(-1, Math.min(1, (q.x / w) * 2 - 1));
          ty = Math.max(-1, Math.min(1, (q.y / h) * 2 - 1));
          wake();
        };
        const now = readPointer();
        if (now) aim(now);
        pointerOff = subscribePointer(aim);
      } else if (!want && pointerOff) {
        pointerOff();
        pointerOff = null;
        tx = 0;
        ty = 0;
      }
    };

    const off = subscribeClock((f) => {
      y = f.y;
      vh = f.vh;
      if (f.moved) wake();
    });
    const io = new IntersectionObserver(
      (entries) => {
        on = entries[entries.length - 1]?.isIntersecting ?? false;
        syncPointer();
        if (on) {
          startGl();
          setNear(true);
          last = 0;
          scroll.x = Number.NaN;
          wake();
        } else root.removeAttribute("data-night");
      },
      { rootMargin: "200% 0px" },
    );
    io.observe(track);
    const ro = new ResizeObserver(measure);
    ro.observe(track);
    ro.observe(stage);
    ro.observe(document.body);
    measure();

    // Still mode is the stylesheet's: take every live value away, so the finished figures show.
    const settle = () => {
      root.removeAttribute("data-night");
      for (const el of [...plates, ...images, ...words, stage, rim]) {
        el?.removeAttribute("style");
        if (el) seen.delete(el);
      }
      for (const [k, v] of [
        ["limit", LIMIT],
        ["guard", LIMIT],
        ["used", USED],
        ["free", LIMIT - USED],
      ] as const)
        text(numbers.get(k), String(v));
    };
    const onMotion = () => {
      syncPointer();
      if (motionAllowed()) {
        startGl();
        measure();
      } else settle();
    };
    const offMotion = subscribeMotion(onMotion);
    const offKind = subscribePointerKind(syncPointer);
    const onVisible = () => {
      last = 0;
      wake();
    };
    document.addEventListener("visibilitychange", onVisible);
    wakeClock();

    return () => {
      on = false;
      round++;
      cancelAnimationFrame(raf);
      off();
      offMotion();
      offKind();
      pointerOff?.();
      io.disconnect();
      ro.disconnect();
      tallQ.removeEventListener("change", onShape);
      canvas.removeEventListener("webglcontextlost", onLost);
      document.removeEventListener("visibilitychange", onVisible);
      root.removeAttribute("data-night");
      delete stage.dataset.gl;
      gl?.dispose();
    };
  }, []);

  /** The keyboard reaches a link in a scene that is not on screen: go to its scene. */
  const toScene = (i: number) => {
    const track = trackRef.current;
    if (!track || !motionAllowed() || stageRef.current?.dataset.scene === String(i)) return;
    const vh = window.innerHeight;
    const from = docTop(track) + vh * LEAD;
    const span = track.offsetHeight - (stageRef.current?.offsetHeight ?? vh) - vh * (LEAD + CLOSE);
    window.scrollTo({ top: from + readAt(i) * span, behavior: "instant" });
  };

  return (
    <section
      data-no-reveal=""
      className="night"
      id="proof"
      aria-labelledby="night-title"
      data-testid="night"
    >
      <h2 id="night-title" className="sr-only">
        {t("One night with Arri")}
      </h2>
      <div className="nt-track" ref={trackRef} data-paced="" data-testid="night-track">
        <div className="nt-stage" ref={stageRef} data-scene="0">
          <canvas className="nt-canvas" ref={canvasRef} aria-hidden="true" />
          <span className="nt-rim" aria-hidden="true" />
          <span className="nt-shade" aria-hidden="true" />
          <ol className="nt-scenes">
            {SCENES.map((s, i) => (
              <li key={s.id} className={`nt-scene nt-${s.id}`} data-testid="night-scene">
                <picture className="nt-plate">
                  <source
                    media={TALL}
                    srcSet={src(s, "tall")}
                    width={941}
                    height={1672}
                    type="image/webp"
                  />
                  {/* Decorative: the words beside it say what it shows. */}
                  {}
                  <img
                    src={src(s, "wide")}
                    alt=""
                    width={1672}
                    height={941}
                    loading="lazy"
                    decoding="async"
                  />
                </picture>
                <div className="nt-copy" onFocus={() => toScene(i)}>
                  <p className="nt-when">
                    <time>{clockText(s.clock)}</time> {t(s.phase)}
                  </p>
                  <h3 className="nt-line">{t(s.line)}</h3>
                  <p className="nt-sub">{t(s.sub)}</p>
                  <Figure id={s.id} near={near} />
                </div>
              </li>
            ))}
          </ol>
          {/* The night itself, as a dial: the star climbs its arc from check-in to checkout. */}
          <div className="nt-dial" aria-hidden="true">
            <svg viewBox="0 0 120 46">
              <path className="nt-arc" d="M6 42a54 40 0 0 1 108 0" pathLength={1} />
              <path className="nt-arc nt-arc-done" d="M6 42a54 40 0 0 1 108 0" pathLength={1} />
            </svg>
            <span className="nt-time">{clockText(SCENES[0]?.clock ?? 0)}</span>
            <span className="nt-phases">
              {SCENES.map((s, i) => (
                <Fragment key={s.id}>
                  <span className="nt-phase" data-on={i === 0 ? "" : undefined}>
                    {t(s.phase)}
                  </span>
                </Fragment>
              ))}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
