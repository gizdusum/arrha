import Link from "next/link";
import { BetaCta, SecondaryCta } from "@/components/beta/beta-cta";
import { BetaPanel } from "@/components/beta/beta-panel";
import { LedgerFeed } from "@/components/landing/ledger-feed";
import { Story } from "@/components/landing/story/story";
import { PointerLife } from "@/components/landing/pointer-life";
import { PageFlow } from "@/components/site/page-flow";
import { MotionToggle } from "@/components/motion-toggle";
import { ExplorerLink } from "@/components/site/explorer-link";
import { MockBadge } from "@/components/ui";
import "../landing.css";
import { config } from "@/lib/arrha/config";
import { PROOF_CONTRACTS, contractUrl } from "@/lib/testnet-proof";

/**
 * The landing, short: the scroll story (`components/landing/story`: the wordmark, a tiny star
 * that grows into Arri, one hold played out in motion, back to the star) and the promise, a
 * short proof, the beta. Everything else has its own page (how it works, use cases, safety,
 * ledger, developers, answers), linked from the bar and the footer. The footer is the layout's.
 */
export default function Home() {
  const isMock = config.backend === "mock";

  return (
    <PageFlow>
      <div className="landing">
        {/* Pause, play or replay every loop on the page (html[data-landing-motion]). */}
        <div className="landing-motion-dock">
          <MotionToggle />
        </div>
        {/* The opening; the floating bar appears once it has scrolled away (SiteChrome). */}
        <Story title="Reserve now. Charge only what was used.">
          <p className="story-kicker">Card-style holds for USDC payments</p>
          <p className="story-lede">
            Approve a hold with a passkey. The money stays in your wallet. The merchant takes only
            what was used.
          </p>
          <div className="land-cta">
            <BetaCta />
            <SecondaryCta />
          </div>
          <p className="story-hint">Testnet prototype. Built on Stellar. Not audited.</p>
          {isMock && (
            <p className="land-mode" data-testid="landing-mode">
              <MockBadge title="Mock backend: holds and balances are not on chain" /> This build
              runs the mock backend: holds are simulated in your browser. The testnet records below
              are real.
            </p>
          )}
        </Story>
        <PointerLife />

        {/* The proof, short: the rest lives on its own pages (nav and footer). */}
        <section className="land-section land-trust" id="proof" aria-labelledby="proof-title">
          <h2 id="proof-title" className="land-h2">
            On chain, and open to check.
          </h2>
          <ul className="proof-facts">
            <li>
              <Link href="/safety">The contract refuses any charge above the hold</Link>
            </li>
            <li>
              <Link href="/ledger">Every hold is a public testnet record</Link>
            </li>
            <li>
              <Link href="/safety#limits">Testnet only. Not audited.</Link>
            </li>
          </ul>
          <LedgerFeed limit={3} compact />
          <ul className="live-contracts">
            {PROOF_CONTRACTS.map((c) => (
              <li key={c.id}>
                <span className="proof-main">
                  <code className="proof-name">{c.name}</code>
                  <span className="proof-detail">{c.role}</span>
                </span>
                <ExplorerLink href={contractUrl(c.id)} id={c.id} name={`${c.name} contract`} />
              </li>
            ))}
          </ul>
        </section>

        <section className="land-section land-beta" id="beta" aria-labelledby="beta-title">
          <h2 id="beta-title" className="land-h2">
            Join the beta.
          </h2>
          <p className="land-sub">A closed beta on Stellar testnet, with test USDC.</p>
          <BetaPanel />
        </section>
      </div>
    </PageFlow>
  );
}
