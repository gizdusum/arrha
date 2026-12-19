import Link from "next/link";
import { BetaCta, SecondaryCta } from "@/components/beta/beta-cta";
import { BetaPanel } from "@/components/beta/beta-panel";
import { CloseSteps } from "@/components/landing/close-steps";
import { HoldSlider } from "@/components/landing/hold-slider";
import { LedgerFeed } from "@/components/landing/ledger-feed";
import { MomentPanel } from "@/components/landing/moment-panel";
import { SealReveal } from "@/components/landing/seal-reveal";
import { Developers, Faq, Rules } from "@/components/landing/sections";
import { UseCases } from "@/components/landing/use-cases";
import { Opening, OpeningTranscript } from "@/components/hero/opening";
import { MotionToggle } from "@/components/motion-toggle";
import { ExplorerLink } from "@/components/site/explorer-link";
import { MockBadge } from "@/components/ui";
import "../landing.css";
import { config } from "@/lib/arrha/config";
import { PROOF_CONTRACTS, contractUrl } from "@/lib/testnet-proof";

/**
 * The landing, design v4 (docs/design-v4-plan.md): the opening (an ordinary hotel booking that
 * Arri takes over in four moves, then the promise, `components/hero/opening.tsx`) and its
 * transcript, the hold in your hand, where it fits, the rules
 * on chain, live testnet records, developers, beta and answers. The footer is the layout's.
 */
export default function Home() {
  const isMock = config.backend === "mock";

  return (
    <div className="landing">
      {/* Pause, play or replay every loop on the page (html[data-landing-motion]). */}
      <div className="landing-motion-dock">
        <MotionToggle />
      </div>
      {/* The opening; the floating bar appears once it has scrolled away (SiteChrome). */}
      <Opening
        title="Reserve now. Charge only what was used."
        promise={
          <>
            <p className="opening-kicker">Card-style holds for USDC payments</p>
            <p className="opening-lede">
              For payments whose final amount comes later. The guest approves a hold with a passkey,
              the money stays in their own wallet, and the merchant captures only what was used.
            </p>
            <div className="land-cta">
              <BetaCta />
              <SecondaryCta />
            </div>
            <p className="opening-hint">Testnet prototype. Built on Stellar. Not audited.</p>
            {isMock && (
              <p className="land-mode" data-testid="landing-mode">
                <MockBadge title="Mock backend: holds and balances are not on chain" /> This build
                runs the mock backend: holds are simulated in your browser. The testnet records
                below are real.
              </p>
            )}
          </>
        }
      />
      <OpeningTranscript />

      {/* The seal press: the wordmark reveal between the story and how it works. */}
      <SealReveal />

      <section className="land-section" id="how" aria-labelledby="how-title">
        <p className="land-eyebrow">How a hold works</p>
        <h2 id="how-title" className="land-h2">
          Approve, hold, release.
        </h2>
        <CloseSteps />
        <h3 className="land-h3">The hold, in your hand: drag time across one stay.</h3>
        <p className="land-sub">
          Friday 15:00 to Monday noon at Hotel Galata. Watch the guest&apos;s wallet and the
          hotel&apos;s side as the hold is approved, tested, captured and released.
        </p>
        <HoldSlider />
        <p className="land-more">
          <Link href="/how-it-works">The full lifecycle, on the real screens</Link>
        </p>
      </section>

      <section className="land-section" id="uses" aria-labelledby="uses-title">
        <p className="land-eyebrow">Where it fits</p>
        <h2 id="uses-title" className="land-h2">
          Whenever the bill comes after the service.
        </h2>
        <p className="land-sub">
          Cards solved this long ago with holds. In USDC today the customer pays the maximum up
          front and waits for a refund, or locks the money in escrow. With a hold only what was used
          ever moves.
        </p>
        <UseCases />
      </section>

      <section className="land-section" id="rules" aria-labelledby="rules-title">
        <MomentPanel tone="night" mode="guarding">
          <p className="land-eyebrow">Safety: rules on chain</p>
          <h2 id="rules-title" className="land-h2">
            Checks the contract makes, every time.
          </h2>
          <p className="land-sub">
            They hold even if the app, the merchant or the payer tries otherwise. Each one sits next
            to what you see when it applies.
          </p>
        </MomentPanel>
        <Rules />
        <p className="land-more">
          <Link href="/safety">Contract IDs, wasm hashes and known limits</Link>
        </p>
      </section>

      <section className="land-section" id="live" aria-labelledby="live-title">
        <MomentPanel tone="dawn" mode="inspecting">
          <p className="land-eyebrow">On chain proof: live from testnet</p>
          <h2 id="live-title" className="land-h2">
            Recent holds, straight from the chain.
          </h2>
          <p className="land-sub">
            Read from the Arrha contract&apos;s events on Stellar testnet a moment ago. Test funds
            only. Each row opens its transaction on stellar.expert.
          </p>
        </MomentPanel>
        <LedgerFeed limit={5} compact />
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
        <p className="land-more">
          <Link href="/ledger">The full ledger</Link>
        </p>
      </section>

      <section className="land-section" id="developers" aria-labelledby="dev-title">
        <p className="land-eyebrow">Developers</p>
        <h2 id="dev-title" className="land-h2">
          Verify, capture, release.
        </h2>
        <p className="land-sub">
          A merchant integrates with a TypeScript SDK. The payer side is the passkey wallet in this
          app.
        </p>
        <Developers />
        <p className="land-more">
          <Link href="/developers">Quickstart and the contract interface</Link>
        </p>
      </section>

      <section className="land-section land-beta" id="beta" aria-labelledby="beta-title">
        <h2 id="beta-title" className="land-h2">
          Join the beta.
        </h2>
        <p className="land-sub">
          Arrha runs as a closed beta on Stellar testnet with test USDC. Ask for a code, or enter
          the one you have.
        </p>
        <BetaPanel />
      </section>

      <section className="land-section" id="faq" aria-labelledby="faq-title">
        <h2 id="faq-title" className="land-h2">
          Straight answers.
        </h2>
        <Faq />
      </section>
    </div>
  );
}
