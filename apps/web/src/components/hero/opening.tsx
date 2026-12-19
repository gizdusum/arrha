import type { ReactNode } from "react";
import { Arri } from "@/components/arri/arri";
import "./opening.css";

/**
 * The landing's opening (docs/design-v4-plan.md, "The idea: the counter").
 *
 * SWAP POINT. The scroll-scrubbed counter scene (the booking page that Arri takes over in four
 * moves) is built in its own branch as `CounterScene`. When it lands, render it here in place of
 * the still below and keep the rest of this file: `promise` (the h1 and the calls to action,
 * server-rendered) and `OpeningTranscript` (the written story for screen readers, no-JS and
 * reduced motion) stay as they are.
 *
 * Until then: the promise beside a still of the counter's first frame, an ordinary hotel booking
 * card with the deposit line, and Arri (slot) on its corner.
 */
export function Opening({ promise }: { promise: ReactNode }) {
  return (
    <section
      className="opening"
      aria-labelledby="hero-title"
      data-testid="opening"
      data-nav-sentinel
    >
      <div className="opening-inner">
        <div className="opening-promise">{promise}</div>
        <BookingStill />
      </div>
    </section>
  );
}

/** The counter's first frame: what the visitor already knows from booking a hotel. */
function BookingStill() {
  return (
    <figure className="booking" data-testid="booking-still">
      <div className="booking-card" aria-hidden="true">
        <div className="booking-photo">
          <span className="booking-sky" />
          <span className="booking-skyline" />
          <span className="booking-water" />
        </div>
        <div className="booking-body">
          <p className="booking-name">Hotel Galata</p>
          <p className="booking-meta">20 to 22 Dec · 2 nights · Room 204</p>
          <dl className="booking-sum">
            <div>
              <dt>Total</dt>
              <dd>140 USDC</dd>
            </div>
            <div>
              <dt>Deposit held at check-in</dt>
              <dd>200 USDC</dd>
            </div>
          </dl>
          <span className="booking-reserve">Reserve</span>
          <p className="booking-fine">
            A deposit of 200 will be held until 22 Dec, 11:00. You are charged only for what you
            use.
          </p>
        </div>
        <Arri state="peek" size={72} className="booking-arri" />
      </div>
      <figcaption className="booking-caption">
        A booking you have seen before. With Arrha the deposit stays in the guest&apos;s own wallet,
        under a hold the hotel cannot exceed.
      </figcaption>
    </figure>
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
