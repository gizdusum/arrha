import type { Metadata } from "next";
import Link from "next/link";
import { Arri } from "@/components/arri/arri";
import { HeroStage } from "@/components/page-hero/page-hero";
import { GuestQr } from "./guest-qr";
import { RecentHolds } from "./recent-holds";
import "./home.css";

export const metadata: Metadata = { title: "Arrha: beta workspace", robots: { index: false } };

/**
 * The beta home (design v4, "Two worlds"; design/v4/beta-home): where the door leads. Four
 * steps drawn as one route (request, guest approves, charge, done), one primary action, the
 * guest wallet by QR for a phone, the "201 of 200" limit in one picture, and this browser's
 * recent holds.
 */
export default function BetaHome() {
  return (
    <div className="home" data-testid="beta-home">
      <header className="home-intro">
        <div>
          <p className="home-kicker">Test money only, no real dollars</p>
          <h1>Beta workspace</h1>
          <p className="home-lede">
            A hotel deposit from both sides, in about two minutes. You play the desk and the guest.
          </p>
        </div>
        <HeroStage scene="choosing" closeup />
      </header>

      <section className="home-panel home-scenario" aria-labelledby="scenario-title">
        <div className="home-scenario-main">
          <p className="home-kicker home-kicker-amber">Try it · room 204</p>
          <h2 id="scenario-title">Check in at Hotel Galata</h2>
          <ol className="home-flow" aria-label="The hold, step by step">
            <li>
              <span className="home-flow-num" aria-hidden="true">
                1
              </span>
              <span className="home-flow-name">Request</span>
              <strong>
                $200 <small>test USDC</small>
              </strong>
              <span className="home-flow-who">The desk asks to hold the deposit.</span>
            </li>
            <li>
              <span className="home-flow-num" aria-hidden="true">
                2
              </span>
              <span className="home-flow-name">Guest approves</span>
              <strong>
                Face ID <small>or fingerprint</small>
              </strong>
              <span className="home-flow-who">The money stays in the guest&apos;s wallet.</span>
            </li>
            <li>
              <span className="home-flow-num" aria-hidden="true">
                3
              </span>
              <span className="home-flow-name">Charge</span>
              <strong>$140</strong>
              <span className="home-flow-who">At checkout, only what was used.</span>
            </li>
            <li>
              <span className="home-flow-num" aria-hidden="true">
                4
              </span>
              <span className="home-flow-name">Done</span>
              <strong>$60</strong>
              <span className="home-flow-who">The rest is free again for the guest.</span>
            </li>
          </ol>
          <div className="home-actions">
            <Link className="btn btn-primary" href="/app/demo" data-testid="start-demo">
              Start the guided demo
            </Link>
            <Link className="btn btn-ghost" href="/merchant">
              Start at the front desk
            </Link>
            {/* A computer: the guest wallet in a second window, or the QR for a phone. A phone
                is already the guest's device: one direct button, no QR to scan with itself. */}
            <a className="btn btn-ghost home-beside" href="/wallet" target="_blank" rel="noopener">
              Open the guest wallet beside it
              <span className="sr-only"> (opens in a new window)</span>
            </a>
            <a className="btn btn-ghost home-phone-only" href="/wallet" data-testid="guest-direct">
              Open the guest wallet
            </a>
          </div>
        </div>
        <GuestQr />
      </section>

      <section className="home-panel home-limit" aria-labelledby="limit-title">
        <Arri state="refusing" size={72} />
        <div>
          <h2 id="limit-title">Try to charge $201 of the $200</h2>
          <svg
            className="home-limit-bar"
            viewBox="0 0 204 12"
            preserveAspectRatio="none"
            width="100%"
            height="12"
            aria-hidden="true"
          >
            <rect className="home-limit-ok" x="0" y="0" width="200" height="12" />
            <rect className="home-limit-no" x="200" y="0" width="4" height="12" />
          </svg>
          <p>
            The guest approved $200, so the network refuses $201 and nothing moves. The limit is
            kept by the network itself, not by this page.
          </p>
        </div>
      </section>

      <RecentHolds />
    </div>
  );
}
