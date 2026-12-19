"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { jumpTo } from "@/components/site/site-chrome";
import "./river-scene.css";
import { BEATS, CHAPTER_AT, drawRiver, type RiverAssets, storyAt } from "./river-draw";

/**
 * The landing's opening scene (design/v4/scene-river, "A pledge on the water"): one stay at
 * Hotel Galata told on the Bosphorus at night, in five beats, scrubbed by scroll. The promise
 * (`opening`: the h1 and the ways in) is the first beat's words; later beats replace it.
 *
 * - **Still first.** The server renders the still: the night plate, Fener, the opening words and
 *   both amounts. That is also what no JavaScript, reduced motion and a short viewport get; the
 *   story is told in words by the transcript after the scene ("Read the story").
 * - **Enhanced** in the browser: the section becomes a tall track, the stage sticks, and the
 *   canvas redraws once per scroll, resize or image load, only while the scene is on screen and
 *   the tab is visible (no frame loop). The extra plates load only then.
 * - CSP-safe: no inline style attributes; the two scene variables are set through the CSSOM.
 */
export function RiverScene({ opening, id = "hero-title" }: { opening: ReactNode; id?: string }) {
  const journey = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const chapter = useRef<HTMLParagraphElement>(null);
  const open = useRef<HTMLDivElement>(null);
  const beat = useRef<HTMLDivElement>(null);
  const headline = useRef<HTMLParagraphElement>(null);
  const lede = useRef<HTMLParagraphElement>(null);
  const guest = useRef<HTMLElement>(null);
  const guestNote = useRef<HTMLElement>(null);
  const hotel = useRef<HTMLElement>(null);
  const spoken = useRef<HTMLParagraphElement>(null);
  const progress = useRef<HTMLElement>(null);
  const jump = useRef<(i: number) => void>(() => undefined);
  const [enhanced, setEnhanced] = useState(false);
  const [wide, setWide] = useState(false);

  // Still or enhanced: reduced motion, a short viewport or no canvas keep the still.
  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce), (max-height: 535px)");
    const narrow = window.matchMedia("(max-width: 700px)");
    const sync = () => {
      const can = Boolean(canvas.current?.getContext("2d"));
      setEnhanced(can && !still.matches);
      setWide(!narrow.matches);
    };
    sync();
    still.addEventListener("change", sync);
    narrow.addEventListener("change", sync);
    return () => {
      still.removeEventListener("change", sync);
      narrow.removeEventListener("change", sync);
    };
  }, []);

  useEffect(() => {
    const section = journey.current;
    const box = stage.current;
    const cv = canvas.current;
    const openEl = open.current;
    const context = cv?.getContext("2d");
    if (!enhanced || !section || !box || !cv || !context) return;

    const lantern = new Image();
    lantern.src = "/fener/front-small.webp";
    const mark = new Image();
    mark.src = "/emblem/mark.svg";
    const assets: RiverAssets = { lantern, mark };
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

    let frame = 0;
    let visible = false;
    let shown = "";
    let announce = false;
    let fade: Animation | null = null;

    const setText = (el: HTMLElement | null, text: string) => {
      if (el && el.textContent !== text) el.textContent = text;
    };

    const render = () => {
      frame = 0;
      if (!visible || document.hidden) return;
      const bounds = section.getBoundingClientRect();
      const width = box.clientWidth;
      const height = box.clientHeight;
      const run = bounds.height - height;
      const p = run > 0 ? Math.max(0, Math.min(1, -bounds.top / run)) : 0;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const bw = Math.round(width * dpr);
      const bh = Math.round(height * dpr);
      if (cv.width !== bw || cv.height !== bh) {
        cv.width = bw;
        cv.height = bh;
      }
      context.setTransform(dpr, 0, 0, dpr, 0, 0);

      const s = storyAt(p);
      section.style.setProperty("--dawn", s.dawn.toFixed(3));
      section.style.setProperty("--reflection", s.reflection.toFixed(2));
      const stamp = `${String(s.index)}|${s.headline}|${s.guest}|${s.guestNote}|${s.hotel}`;
      if (stamp !== shown || announce) {
        const headlineChanged = headline.current?.textContent !== s.headline;
        shown = stamp;
        section.dataset.beat = String(s.index);
        if (openEl) openEl.inert = s.index > 0;
        setText(chapter.current, s.chapter);
        setText(headline.current, s.headline);
        setText(lede.current, s.lede);
        setText(guest.current, s.guest);
        setText(guestNote.current, s.guestNote);
        setText(hotel.current, s.hotel);
        progress.current?.querySelectorAll("button").forEach((b, i) => {
          if (i === s.index) b.setAttribute("aria-current", "step");
          else b.removeAttribute("aria-current");
        });
        if (headlineChanged && s.index > 0 && !reduced.matches && beat.current) {
          fade?.cancel();
          fade = beat.current.animate([{ opacity: 0.5 }, { opacity: 1 }], {
            duration: 180,
            easing: "ease-out",
          });
        }
        if (announce && spoken.current) {
          spoken.current.textContent =
            s.index === 0 ? "Check-in. The guest has 200 USDC." : `${s.headline} ${s.lede}`;
          announce = false;
        }
      }
      drawRiver(context, width, height, p, assets);
    };

    const schedule = () => {
      if (!frame && visible && !document.hidden) frame = requestAnimationFrame(render);
    };
    const stop = () => {
      fade?.cancel();
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    };

    const io = new IntersectionObserver(([e]) => {
      visible = e?.isIntersecting ?? false;
      if (visible) schedule();
      else stop();
    });
    io.observe(section);
    // Paint the first frame without waiting for the observer's first report.
    const first = section.getBoundingClientRect();
    visible = first.bottom > 0 && first.top < window.innerHeight;
    schedule();
    const ro = new ResizeObserver(schedule);
    ro.observe(box);
    const onVisibility = () => (document.hidden ? stop() : schedule());
    window.addEventListener("scroll", schedule, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    lantern.addEventListener("load", schedule);
    mark.addEventListener("load", schedule);

    jump.current = (i: number) => {
      const at = CHAPTER_AT[i] ?? 0;
      const bounds = section.getBoundingClientRect();
      announce = true;
      jumpTo(window.scrollY + bounds.top + (bounds.height - box.clientHeight) * at);
      schedule();
    };

    return () => {
      stop();
      io.disconnect();
      ro.disconnect();
      window.removeEventListener("scroll", schedule);
      document.removeEventListener("visibilitychange", onVisibility);
      lantern.removeEventListener("load", schedule);
      mark.removeEventListener("load", schedule);
      jump.current = () => undefined;
      section.style.removeProperty("--dawn");
      section.style.removeProperty("--reflection");
      delete section.dataset.beat;
      if (openEl) openEl.inert = false;
    };
  }, [enhanced]);

  const first = BEATS[0];
  return (
    <section
      ref={journey}
      className={`river${enhanced ? " river-enhanced" : ""}`}
      aria-labelledby={id}
      data-nav-sentinel
      data-testid="river"
      data-mode={enhanced ? "enhanced" : "still"}
    >
      <div className="river-stage" ref={stage}>
        <div className="river-world" aria-hidden="true">
          <picture>
            <source media="(max-width: 700px)" srcSet="/river/night-compact.webp" />
            {}
            <img
              className="river-plate"
              src="/river/night.webp"
              width={1600}
              height={900}
              alt=""
              fetchPriority="high"
            />
          </picture>
          {enhanced && wide ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                className="river-plate river-shore"
                src="/river/shore.webp"
                alt=""
                decoding="async"
              />
              <div className="river-water-mask">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  className="river-plate river-water"
                  src="/river/water.webp"
                  alt=""
                  decoding="async"
                />
              </div>
            </>
          ) : null}
          {enhanced ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                className="river-plate river-lights"
                src="/river/lights.webp"
                alt=""
                decoding="async"
              />
              <picture>
                <source media="(max-width: 700px)" srcSet="/river/dawn-compact.webp" />
                {}
                <img
                  className="river-plate river-dawn"
                  src="/river/dawn.webp"
                  alt=""
                  decoding="async"
                />
              </picture>
            </>
          ) : null}
          <canvas ref={canvas} className="river-canvas" hidden={!enhanced} />
          <div className="river-shade" />
        </div>

        <div className="river-content">
          <div className="river-copy">
            <p className="river-chapter" aria-hidden="true" ref={chapter}>
              {`01 / 05 \u00b7 ${first?.label ?? ""}`}
            </p>
            <div className="river-open" ref={open}>
              {opening}
            </div>
            <div className="river-beat" aria-hidden="true" ref={beat}>
              <p className="river-headline" ref={headline}>
                {first?.title}
              </p>
              <p className="river-beat-lede" ref={lede}>
                {first?.detail}
              </p>
            </div>
          </div>
          <div className="river-waterline" aria-hidden="true">
            <div className="river-shore-label">
              <span>Guest wallet</span>
              <strong ref={guest}>200 USDC</strong>
              <small ref={guestNote}>Free to spend</small>
            </div>
            <div className="river-shore-label">
              <span>Hotel Galata</span>
              <strong ref={hotel}>0 USDC</strong>
              <small>Received</small>
            </div>
          </div>
          <div className="river-bottom">
            <span className="river-sample">
              Test USDC<span className="river-sample-context"> · example</span>
            </span>
            <a className="river-read" href="#transcript">
              Read the story
            </a>
            <nav
              className="river-progress"
              aria-label="Story chapters"
              hidden={!enhanced}
              ref={progress}
            >
              {BEATS.map((b, i) => (
                <button
                  key={b.label}
                  type="button"
                  aria-current={i === 0 ? "step" : undefined}
                  onClick={() => jump.current(i)}
                >
                  <span className="sr-only">{b.label}</span>
                </button>
              ))}
            </nav>
            <p className="sr-only" role="status" ref={spoken} />
          </div>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          className="river-still-fener"
          src="/fener/front-small.webp"
          width={336}
          height={336}
          alt=""
          aria-hidden="true"
          hidden={enhanced}
        />
      </div>
    </section>
  );
}

/** The story in words: the scene's transcript, and the whole of it without JS or motion. */
export function RiverTranscript() {
  return (
    <section
      className="river-transcript"
      id="transcript"
      tabIndex={-1}
      aria-labelledby="story-title"
    >
      <p className="land-eyebrow">Hotel Galata · test USDC</p>
      <h2 id="story-title" className="land-h2">
        One stay, two possible endings.
      </h2>
      <ol data-testid="story-transcript">
        <li>
          <strong>Check-in</strong>
          <p>The guest has 200 USDC available in this example. Hotel Galata has received 0.</p>
        </li>
        <li>
          <strong>Authorize</strong>
          <p>
            The guest approves 200 USDC with a passkey. The funds stay in their wallet, reserved for
            Hotel Galata until 10:00.
          </p>
        </li>
        <li>
          <strong>Capture</strong>
          <p>
            The hotel charges 140 USDC. A further attempt to capture 141 is refused because only 60
            remains reserved.
          </p>
        </li>
        <li>
          <strong>Release</strong>
          <p>
            The hotel releases the remaining 60 USDC. It is free to spend again in the guest wallet.
          </p>
        </li>
        <li>
          <strong>Expiry, if nothing is captured</strong>
          <p>At 10:00 the full 200 USDC becomes available again. The hotel receives 0.</p>
        </li>
      </ol>
    </section>
  );
}
