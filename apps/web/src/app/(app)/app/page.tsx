import type { Metadata } from "next";
import Link from "next/link";
import { HeroStage } from "@/components/page-hero/page-hero";
import { GuestQr } from "./guest-qr";
import { RecentHolds } from "./recent-holds";
import "./home.css";

export const metadata: Metadata = { title: "Arrha: beta workspace", robots: { index: false } };

/**
 * The beta home (design v4, "Two worlds"; design/v4/beta-home): where the door leads. One
 * screen says what the two roles are, walks the Hotel Galata scenario (desk and wallet side by
 * side, or the wallet on a phone by QR) and lists this browser's recent holds.
 */
export default function BetaHome() {
  return (
    <div className="home" data-testid="beta-home">
      <header className="home-intro">
        <div>
          <p className="home-kicker">Stellar testnet · test USDC</p>
          <h1>Beta workspace</h1>
          <p className="home-lede">Run a hold from check-in to checkout, on both sides.</p>
        </div>
        <HeroStage scene="choosing" closeup />
      </header>

      <section className="home-panel home-scenario" aria-labelledby="scenario-title">
        <div className="home-scenario-main">
          <p className="home-kicker home-kicker-amber">Guided scenario · room 204</p>
          <h2 id="scenario-title">Check in at Hotel Galata</h2>
          <ol className="home-route" aria-label="The hold, step by step">
            <li>
              <span>Authorize</span>
              <strong>
                200 <small>USDC</small>
              </strong>
            </li>
            <li>
              <span>Capture</span>
              <strong>
                140 <small>USDC</small>
              </strong>
            </li>
            <li>
              <span>Release</span>
              <strong>
                60 <small>USDC</small>
              </strong>
            </li>
          </ol>
          <ol className="home-steps">
            <li>
              <strong>Front desk:</strong> request a 200 USDC hold for room 204 and share the link.
            </li>
            <li>
              <strong>Guest wallet:</strong> open the link and approve the hold with a passkey. The
              money stays in the guest&apos;s wallet.
            </li>
            <li>
              <strong>Front desk:</strong> at checkout, capture 140. Try 61 more (201 of the 200)
              and see the network refuse it.
            </li>
            <li>
              <strong>Front desk:</strong> release the remaining 60. The guest wallet shows it free
              again.
            </li>
          </ol>
          <div className="home-actions">
            <Link className="btn btn-primary" href="/merchant">
              Start at the front desk
            </Link>
            <a className="btn" href="/wallet" target="_blank" rel="noopener">
              Open the guest wallet beside it
              <span className="sr-only"> (opens in a new window)</span>
            </a>
          </div>
        </div>
        <GuestQr />
      </section>

      <div className="home-roles">
        <section className="home-panel" aria-labelledby="role-desk">
          <h2 id="role-desk">Front desk</h2>
          <p>Request the hold, verify it on chain, capture the final bill, release the rest.</p>
          <Link className="btn" href="/merchant">
            Open the front desk
          </Link>
        </section>
        <section className="home-panel" aria-labelledby="role-guest">
          <h2 id="role-guest">Guest wallet</h2>
          <p>Approve with a passkey and watch what is held, charged and free again.</p>
          <Link className="btn" href="/wallet">
            Open the guest wallet
          </Link>
        </section>
      </div>

      <RecentHolds />
    </div>
  );
}
