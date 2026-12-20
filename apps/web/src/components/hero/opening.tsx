import type { ReactNode } from "react";
import { CounterScene } from "@/components/arri/counter-scene";
import "./opening.css";

/**
 * The landing's opening (docs/design-v4-plan.md, "The idea: the counter").
 *
 * It opens as an ordinary hotel booking page, with nothing about crypto on the first screen:
 * the counter scene (`CounterScene`, components/arri), which Arri takes over in four
 * scroll-scrubbed moves. Then the promise, as the calm landing after the story.
 *
 * The h1 is the first heading in the DOM but visually hidden at the top; the promise shows the
 * same words as an `aria-hidden` display line, so reading order, focus order and what is seen
 * all follow the same sequence. `OpeningTranscript` below tells the story in words, for screen
 * readers, without scripts and under reduced motion.
 */
export function Opening({ title, promise }: { title: string; promise: ReactNode }) {
  return (
    <section className="opening" aria-labelledby="hero-title" data-testid="opening">
      {/* The bar is clear over the first screen (the booking) and floats once it has gone. */}
      <div className="opening-first" data-nav-sentinel aria-hidden="true" />
      <h1 id="hero-title" className="sr-only">
        {title}
      </h1>
      <CounterScene embedded />
      <div className="opening-promise">
        <p className="opening-title" aria-hidden="true">
          {title}
        </p>
        {promise}
      </div>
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
    text: "Checkout: the hotel takes 140 for the stay. A try at 61 more, 201 of the 200, is refused by the network: never more than the guest approved.",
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
