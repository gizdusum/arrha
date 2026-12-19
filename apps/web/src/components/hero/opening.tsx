import type { ReactNode } from "react";
import { CounterScene } from "@/components/arri/counter-scene";
import "./opening.css";

/**
 * The landing's opening (docs/design-v4-plan.md, "The idea: the counter").
 *
 * The promise first (the h1 and the calls to action, server-rendered, above the fold on a
 * phone), then the counter scene: an ordinary hotel booking page that Arri takes over in four
 * scroll-scrubbed moves (`CounterScene`, components/arri). `OpeningTranscript` below tells the
 * same story in words, for screen readers, without scripts and under reduced motion.
 */
export function Opening({ promise }: { promise: ReactNode }) {
  return (
    <section
      className="opening"
      aria-labelledby="hero-title"
      data-testid="opening"
      data-demo-shot="hero"
      data-nav-sentinel
    >
      <div className="opening-inner">
        <div className="opening-promise">{promise}</div>
      </div>
      <CounterScene embedded />
    </section>
  );
}

const BEATS = [
  {
    title: "Check-in",
    text: "Hotel Galata asks to hold 200 USDC until 22 Dec, 11:00.",
  },
  {
    title: "Authorize",
    text: "The guest approves with a passkey. The 200 stays in the guest's own wallet, sealed by the hold. Nothing moves yet.",
  },
  {
    title: "Capture",
    text: "Checkout: the hotel takes 140 for the stay. A try at 141 is refused by the contract: never more than the guest approved.",
  },
  {
    title: "Release",
    text: "The remaining 60 is free again in the guest's wallet, at once.",
  },
  {
    title: "Expiry, the other ending",
    text: "If the hotel never charges, the hold ends on its own at 22 Dec, 11:00 and all 200 is free again.",
  },
] as const;

/** The whole story in words: for screen readers, without scripts and under reduced motion. */
export function OpeningTranscript() {
  return (
    <section className="land-section opening-story" id="transcript" aria-labelledby="story-title">
      <p className="land-eyebrow">One stay, five moments</p>
      <h2 id="story-title" className="land-h2">
        One stay, two possible endings.
      </h2>
      <ol className="opening-beats" data-testid="story-transcript">
        {BEATS.map((b, i) => (
          <li key={b.title}>
            <span className="opening-beat-n">{String(i + 1).padStart(2, "0")}</span>
            <h3>{b.title}</h3>
            <p>{b.text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
