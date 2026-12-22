"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { docTop, progress, subscribeClock, wakeClock } from "@/components/site/scroll-clock";
import { useT } from "@/lib/i18n/client";
import { msg, type T } from "@/lib/i18n/translate";
import { motionAllowed, subscribeMotion } from "@/lib/motion/pause";
import { Arri, type ArriState } from "./arri";
import { Bell, HotelPhoto, KeyTag, SceneRing, Skyline } from "./scene-art";
import "./counter-scene.css";

/**
 * The landing's opening: it starts as an ordinary hotel booking page, then Arri bursts in and
 * shows, in four moves, what happens to the deposit with Arrha. Scroll-scrubbed with a sticky
 * stage: the page colour follows scroll progress (night to dawn) and each step is a discrete
 * beat with its own timing, so the acting stays crisp whatever the scroll speed.
 *
 * - No dependencies: CSS plus this small script. Nothing is styled in the server-rendered markup
 *   (CSP style-src 'self' refuses style attributes there); progress and positions are set at
 *   runtime through the CSSOM (`style.setProperty`), which that policy allows.
 * - Without scripts the stage does not pin: it shows the booking page as a still
 *   (`html[data-js]`, set by /theme-init.js, turns pinning on).
 * - Reduced motion: no pinning; the four moves are four still panels, rendered only then.
 * - Off screen: the scroll handler idles and every animation pauses.
 * - The money never goes to Arri: the ring seals 200 inside the guest's own wallet, 140 crosses
 *   to the hotel's till, the grab at 61 more (201 of 200) bounces back, the ring lifts off the 60.
 */

/** 0 booking page, 1 Arri arrives, 2 seal, 3 keep time, 4 capture 140, 5 refuse 61 more (201 of 200), 6 release. */
export type CounterStep = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** Where each step starts, as a share of the pinned scroll. */
const STARTS = [0, 0.1, 0.24, 0.4, 0.55, 0.68, 0.83] as const;

export function stepAt(p: number): CounterStep {
  let s = 0;
  for (let i = 0; i < STARTS.length; i++) if (p >= (STARTS[i] ?? 1)) s = i;
  return s as CounterStep;
}

const ARRI_BY_STEP: ArriState[] = [
  "peek",
  "greeting",
  "sealing",
  "timekeeping",
  "timekeeping",
  "refusing",
  "releasing",
];

interface Caption {
  kicker: string;
  line: string;
}

/** The four moves (the lines are the plan's, lightly tightened). Step 1 is Arri's entrance. */
export const COUNTER_CAPTIONS: (Caption | null)[] = [
  null,
  { kicker: msg("Hold on"), line: msg("That deposit? Let me show you what it really does.") },
  {
    kicker: msg("1 of 4 · Seal and hold"),
    line: msg("Held, not taken. The 200 stays in your own wallet."),
  },
  { kicker: msg("2 of 4 · Keep time"), line: msg("Until 22 Dec, 11:00. Not a minute longer.") },
  {
    kicker: msg("3 of 4 · Guard the capture"),
    line: msg("Only what was used: 140 crosses to the hotel."),
  },
  {
    kicker: msg("3 of 4 · Guard the capture"),
    line: msg("201 of 200? Never more than you approved."),
  },
  { kicker: msg("4 of 4 · Let go"), line: msg("The rest is yours again.") },
];

/** The four still panels under reduced motion: one per move. */
const STILLS: CounterStep[] = [2, 3, 5, 6];

const money = (n: number, t: T) => t.number(n.toFixed(2));

function walletFor(step: CounterStep) {
  if (step < 2) return { balance: 500, free: 500, held: 0 };
  if (step < 4) return { balance: 500, free: 300, held: 200 };
  if (step < 6) return { balance: 360, free: 300, held: 60 };
  return { balance: 360, free: 360, held: 0 };
}

function deskStatus(step: CounterStep): { label: string; tone: string } {
  switch (step) {
    case 0:
    case 1:
      return { label: msg("Deposit asked"), tone: "ask" };
    case 2:
      return { label: msg("Held"), tone: "held" };
    case 3:
      return { label: msg("Held until 22 Dec, 11:00"), tone: "held" };
    case 4:
      return { label: msg("Took 140.00"), tone: "ok" };
    case 5:
      return { label: msg("61.00 refused"), tone: "no" };
    case 6:
      return { label: msg("Done. 60.00 released"), tone: "done" };
  }
}

/** The wallet's activity, newest first; each line appears at its step. */
const ACTIVITY: { from: CounterStep; text: string; tone: string }[] = [
  { from: 6, text: msg("60.00 released to you"), tone: "free" },
  { from: 5, text: msg("61.00 more was refused: 201 of 200"), tone: "no" },
  { from: 4, text: msg("Hotel Galata took 140.00"), tone: "ok" },
  { from: 2, text: msg("You approved a 200.00 hold with your passkey"), tone: "held" },
];

function Phone({ step }: { step: CounterStep }) {
  const t = useT();
  const w = walletFor(step);
  return (
    <div className="cs-phone">
      <div className="cs-phone-bar">
        <span>21:40</span>
        <span className="cs-phone-notch" />
        <span>5G</span>
      </div>
      <div className="cs-phone-screen">
        <p className="cs-k">{t("Your wallet")}</p>
        <p className="cs-balance">
          <span className="cs-num">{money(w.balance, t)}</span>{" "}
          <span className="cs-unit">USDC</span>
        </p>
        <div className="cs-bar" data-held={w.held}>
          <span className="cs-bar-free" />
          <span className="cs-bar-held" />
        </div>
        <ul className="cs-rows">
          <li>
            <span>{t("Free")}</span>
            <span className="cs-num">{money(w.free, t)}</span>
          </li>
          <li className="cs-row-held" data-on={w.held > 0 ? "" : undefined}>
            <span>
              {t("Held for Hotel Galata")}
              <small className="cs-until">{t("until 22 Dec, 11:00")}</small>
            </span>
            <span className="cs-num cs-held-amt" data-anchor="held">
              {step >= 2 && step < 6 ? money(w.held, t) : money(step === 6 ? 0 : 200, t)}
            </span>
          </li>
        </ul>
        <ul className="cs-activity">
          {ACTIVITY.map((a) => (
            <li key={a.from} data-tone={a.tone} data-on={step >= a.from ? "" : undefined}>
              {t(a.text)}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Desk({ step }: { step: CounterStep }) {
  const t = useT();
  const status = deskStatus(step);
  return (
    <div className="cs-desk">
      <div className="cs-sign">
        <span className="cs-sign-name">Hotel Galata</span>
        <span className="cs-sign-sub">{t("Front desk")}</span>
      </div>
      <div className="cs-desk-keys">
        <KeyTag />
        <KeyTag />
      </div>
      <div className="cs-desk-card">
        <p className="cs-k">{t("Room 204 · 2 nights")}</p>
        <p className="cs-desk-line">
          {t("Deposit")} <span className="cs-num">{money(200, t)}</span>{" "}
          <span className="cs-unit">USDC</span>
        </p>
        <span className="cs-pill" data-tone={status.tone}>
          {t(status.label)}
        </span>
        <dl className="cs-desk-facts">
          <div>
            <dt>{t("Guest")}</dt>
            <dd>{t("Passkey wallet")}</dd>
          </div>
          <div>
            <dt>{t("Ends")}</dt>
            <dd>{t("22 Dec, 11:00")}</dd>
          </div>
          <div>
            <dt>{t("Can take")}</dt>
            <dd>{t("Up to {amount}", { amount: money(200, t) })}</dd>
          </div>
        </dl>
      </div>
      <div className="cs-counter">
        <Bell />
        <div className="cs-till">
          <span className="cs-k">{t("Received")}</span>
          <span className="cs-num" data-anchor="till">
            {money(step >= 4 ? 140 : 0, t)}
          </span>
        </div>
      </div>
    </div>
  );
}

function Booking() {
  const t = useT();
  return (
    <div className="cs-booking">
      <HotelPhoto />
      <div className="cs-booking-body">
        <p className="cs-booking-where">{t("Karaköy, Istanbul")}</p>
        <p className="cs-booking-name">Hotel Galata</p>
        <p className="cs-booking-room">{t("Bosphorus view double")}</p>
        <dl className="cs-booking-dates">
          <div>
            <dt>{t("Check-in")}</dt>
            <dd>{t("Sun 20 Dec")}</dd>
          </div>
          <div>
            <dt>{t("Check-out")}</dt>
            <dd>{t("Tue 22 Dec")}</dd>
          </div>
        </dl>
        <p className="cs-booking-meta">{t("2 nights · 2 guests · breakfast included")}</p>
        <ul className="cs-booking-perks">
          <li>{t("Free cancellation until 18 Dec")}</li>
          <li>{t("Pay at the hotel")}</li>
        </ul>
        <span className="cs-reserve">{t("Reserve")}</span>
        <p className="cs-booking-note">{t("A deposit of 200 will be held on your card.")}</p>
      </div>
    </div>
  );
}

/**
 * The stage itself, drawn for one step. Used pinned (step follows scroll) and as a still panel.
 * Travel paths are measured from the real layout, so the ring and the money land on the right
 * amounts at every width.
 */
export function CounterSet({ step }: { step: CounterStep }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  // On the seal step Arri swings the ring overhead, then throws it (the flight starts at 0.7 s).
  const ring = step === 2 ? "throw" : step > 2 && step < 6 ? "away" : "wrist";

  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    // Offsets, not client rects: the layout position ignores the entrance transforms.
    const measure = () => {
      if (canvas.offsetWidth === 0) return;
      const at = (sel: string) => {
        const el = canvas.querySelector<HTMLElement>(sel);
        if (!el) return;
        let x = el.offsetWidth / 2;
        let y = el.offsetHeight / 2;
        let node: HTMLElement | null = el;
        while (node && node !== canvas) {
          x += node.offsetLeft;
          y += node.offsetTop;
          node = node.offsetParent as HTMLElement | null;
        }
        return { x, y };
      };
      const set = (name: string, pt: { x: number; y: number } | undefined) => {
        if (!pt) return;
        canvas.style.setProperty(`--${name}-x`, `${pt.x.toFixed(1)}px`);
        canvas.style.setProperty(`--${name}-y`, `${pt.y.toFixed(1)}px`);
      };
      set("held", at('[data-anchor="held"]'));
      set("till", at('[data-anchor="till"]'));
      set("hand", at(".cs-hand"));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="cs-frame" aria-hidden="true">
      <div className="cs-canvas" ref={ref} data-step={step}>
        <Booking />
        <Phone step={step} />
        <Desk step={step} />
        {step < 2 ? (
          <div className="cs-peek">
            <Arri mode="hush" size={160} />
          </div>
        ) : null}
        <div className="cs-arri-home">
          <span className="cs-hand" />
        </div>
        <div className="cs-arri">
          <Arri state={ARRI_BY_STEP[step] ?? "idle"} size={240} ring={ring} />
        </div>
        <div className="cs-ring">
          <SceneRing />
        </div>
        <span className="cs-chip cs-chip-140">{money(140, t)}</span>
        <span className="cs-chip cs-chip-141">
          +{money(61, t)}
          <span className="cs-stamp">{t("Refused")}</span>
        </span>
        <span className="cs-time-tag">{t("until 22 Dec, 11:00")}</span>
      </div>
    </div>
  );
}

function CaptionView({ caption, live }: { caption: Caption; live?: boolean }) {
  const t = useT();
  return (
    <div className="cs-caption" aria-hidden={live ? "true" : undefined}>
      <p className="cs-caption-kicker">{t(caption.kicker)}</p>
      <p className="cs-caption-line">{t(caption.line)}</p>
    </div>
  );
}

/**
 * One giant word per move, which the ring or Arri acts on (scroll system v2): the ring closes
 * around Held., the word turns over like the hourglass on Until., the +61 bounces off Never more.
 * and the ring lifts off Yours. as it warms to dawn.
 */
const WORD_BY_STEP: Partial<Record<CounterStep, string>> = {
  2: msg("Held."),
  3: msg("Until."),
  4: msg("Never more."),
  5: msg("Never more."),
  6: msg("Yours."),
};

function KineticWord({ word }: { word: string }) {
  const t = useT();
  const shown = t(word);
  return (
    // The moves in the CSS are keyed on the English word, whatever language is shown.
    <div className="cs-word" data-word={word.replace(/\W/g, "").toLowerCase()}>
      <p className="cs-word-text">
        {Array.from({ length: shown.length }, (_, i) => shown.charAt(i)).map((ch, i) =>
          ch === " " ? (
            <span key={i} className="cs-word-gap" />
          ) : (
            <span key={i} className="cs-word-ch">
              {ch}
            </span>
          ),
        )}
      </p>
      <svg className="cs-word-ring" viewBox="0 0 100 40" preserveAspectRatio="none">
        <ellipse cx="50" cy="20" rx="48" ry="17" pathLength={1} />
      </svg>
      <span className="cs-word-chip">+61</span>
    </div>
  );
}

export interface CounterSceneProps {
  /** Primary call to action (the beta door). */
  primary?: { href: string; label: string };
  /** Secondary call to action. */
  secondary?: { href: string; label: string };
  /** Replace the default promise block under the scene. */
  children?: ReactNode;
  /**
   * Inside the landing's opening: the opening's section, h1 and calls to action frame it and the
   * landing's transcript tells the story in words, so the scene adds neither.
   */
  embedded?: boolean;
}

/** Reduced motion or the site's pause control: the stills, not the scrub. */
const readStill = () => !motionAllowed();

export function CounterScene({
  primary = { href: "/beta", label: msg("Get a beta code") },
  secondary = { href: "#how", label: msg("How a hold works") },
  children,
  embedded = false,
}: CounterSceneProps) {
  const t = useT();
  const trackRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<CounterStep>(0);
  const still = useSyncExternalStore(subscribeMotion, readStill, () => false);

  useEffect(() => {
    const track = trackRef.current;
    const stage = stageRef.current;
    if (!track || !stage) return;
    // Reduced motion or paused: the track is hidden (counter-scene.css) and the scrub stops.
    // Read on change, not per frame; resuming repaints at once.
    let still = readStill();
    let active = false;
    let last = -1;
    // The track's place in the page, measured on resize (not per frame). `dirty` makes the next
    // frame paint even without a scroll: a reload or the back button can land mid-track.
    let top = 0;
    let length = 0;
    let dirty = true;
    const measure = () => {
      top = docTop(track);
      length = track.offsetHeight;
      dirty = true;
      wakeClock();
    };
    measure();
    // Its own size, and the page's: content above it can change height (a font swap).
    const ro = new ResizeObserver(measure);
    ro.observe(track);
    ro.observe(document.body);

    const off = subscribeClock(({ y, vh, moved }) => {
      if (!active || still || (!moved && !dirty)) return;
      dirty = false;
      const p = progress(y, top, length - vh);
      stage.style.setProperty("--p", p.toFixed(4));
      const s = stepAt(p);
      if (s !== last) {
        last = s;
        setStep(s);
      }
    });
    const io = new IntersectionObserver(([entry]) => {
      active = entry?.isIntersecting ?? false;
      stage.dataset.play = active ? "on" : "off";
      if (active) {
        dirty = true;
        wakeClock();
      }
    });
    io.observe(track);
    const offMotion = subscribeMotion(() => {
      still = readStill();
      if (!still) measure();
    });
    return () => {
      off();
      offMotion();
      io.disconnect();
      ro.disconnect();
    };
  }, []);

  const caption = COUNTER_CAPTIONS[step];

  const Root = embedded ? "div" : "section";

  return (
    <Root
      className="cs"
      aria-labelledby={embedded ? undefined : "cs-title"}
      data-testid="counter-scene"
      data-demo-shot="arri"
    >
      {embedded ? null : (
        <>
          <h2 id="cs-title" className="cs-sr">
            {t("What happens to a hotel deposit with Arrha")}
          </h2>
          {/* The story as text, for screen readers and anyone reading without the pictures. */}
          <ol className="cs-sr">
            {COUNTER_CAPTIONS.slice(2).map((c, i) =>
              c ? <li key={i}>{`${t(c.kicker)}. ${t(c.line)}`}</li> : null,
            )}
          </ol>
        </>
      )}

      <div className="cs-track" ref={trackRef} data-testid="counter-track">
        <div
          className="cs-stage"
          ref={stageRef}
          data-step={step}
          data-demo-shot={embedded ? "hero" : undefined}
          aria-hidden="true"
        >
          <div className="cs-sky">
            <span className="cs-sun" />
            <Skyline />
          </div>
          <div className="cs-words" aria-hidden="true">
            {WORD_BY_STEP[step] ? (
              <KineticWord key={WORD_BY_STEP[step]} word={WORD_BY_STEP[step]} />
            ) : null}
          </div>
          <CounterSet step={step} />
          <div className="cs-captions">
            {caption ? <CaptionView caption={caption} live key={step} /> : null}
            <p className="cs-hint" data-on={step === 0 ? "" : undefined}>
              {t("Scroll to see what happens to that deposit")}
            </p>
          </div>
          <ol className="cs-progress">
            {[2, 3, 4, 6].map((s, i) => (
              <li
                key={s}
                data-on={step >= s ? "" : undefined}
                data-current={step === s || (s === 4 && step === 5) ? "" : undefined}
              >
                {i + 1}
              </li>
            ))}
          </ol>
        </div>
      </div>

      {still ? (
        <ol className="cs-stills" data-testid="counter-stills" aria-hidden="true">
          {STILLS.map((s) => {
            const c = COUNTER_CAPTIONS[s];
            return (
              <li key={s} className="cs-still" data-testid={`counter-still-${String(s)}`}>
                <CounterSet step={s} />
                {c ? <CaptionView caption={c} /> : null}
              </li>
            );
          })}
        </ol>
      ) : null}

      {children ?? <CounterPromise primary={primary} secondary={secondary} full={!embedded} />}
    </Root>
  );
}

function CounterPromise({
  primary,
  secondary,
  full,
}: {
  primary: { href: string; label: string };
  secondary: { href: string; label: string };
  /**
   * False inside the landing: its promise follows with the title and the calls to action, so
   * only the other ending (the expiry) is offered here.
   */
  full: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <div className="cs-after">
      {full ? (
        <>
          <p className="cs-after-kicker">{t("Card-style holds for USDC")}</p>
          <p className="cs-after-title">{t("The deposit stays yours until the bill is final.")}</p>
          <p className="cs-after-body">
            {t(
              "The guest approves a limit with a passkey. The money stays in the guest's own wallet, sealed by a contract rule. The hotel can take up to that limit before it expires. Everything else is free again.",
            )}
          </p>
          <div className="cs-after-ctas">
            <a className="btn btn-primary" href={primary.href}>
              {t(primary.label)}
            </a>
            <a className="btn" href={secondary.href}>
              {t(secondary.label)}
            </a>
          </div>
          <p className="cs-after-note">
            {t("Testnet prototype. Test USDC only. Built on Stellar. Not audited.")}
          </p>
        </>
      ) : null}

      <button
        type="button"
        className="cs-expiry-toggle"
        aria-expanded={open}
        aria-controls="cs-expiry"
        onClick={() => setOpen((v) => !v)}
        data-testid="expiry-toggle"
      >
        {t("What if they never charge?")}
      </button>
      <div id="cs-expiry" className="cs-expiry" hidden={!open}>
        <Arri state="dozing" size={140} ring="away" />
        <div>
          <p className="cs-expiry-title">{t("Then the hold simply ends.")}</p>
          <p>
            {t(
              "At 22 Dec, 11:00 the sand runs out and the ring fades on its own. All 200 is free in the guest's wallet again, and from then on the contract refuses any charge. Nobody has to press anything.",
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
