import { BetaCta, SecondaryCta } from "@/components/beta/beta-cta";
import { BetaPanel } from "@/components/beta/beta-panel";
import { HoldStage } from "@/components/landing/hold-stage";
import { Developers, Faq, HowItWorks, ProblemTable, Rules } from "@/components/landing/sections";
import { River } from "@/components/river";
import { MockBadge, TxLink } from "@/components/ui";
import "./landing.css";
import { config } from "@/lib/arrha/config";
import { PROOF_CONTRACTS, PROOF_RUN, accountUrl, contractUrl, shorten } from "@/lib/testnet-proof";

/** Escrow against an Arrha hold, row by row (audit L-04: a comparison, not four cards). */
const COMPARISON = [
  {
    topic: "Where the money sits",
    escrow: "In the escrow contract, out of the payer's wallet.",
    arrha: "In the payer's own wallet until the merchant captures it.",
  },
  {
    topic: "What keeps it reserved",
    escrow: "The escrow holds the funds.",
    arrha:
      "A guard on the wallet refuses any spend that would dip into held funds, even one the payer signs.",
  },
  {
    topic: "What the merchant can take",
    escrow: "What the escrow terms release.",
    arrha: "Up to the approved amount, never more. The rest stays free in the payer's wallet.",
  },
  {
    topic: "Who approves",
    escrow: "The payer, once, to fund it.",
    arrha: "The payer's passkey, for every hold. There are no automatic payments.",
  },
  {
    topic: "When it ends",
    escrow: "When the escrow is settled.",
    arrha:
      "At expiry the chain refuses any capture and the money is free again, with nobody needing to act.",
  },
] as const;

function ExplorerIcon() {
  return (
    <svg className="tx-link-icon" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
      <path d="M4.5 2.5h5v5M9.5 2.5 3 9" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/** A contract or account on stellar.expert: the short id and an explorer icon. */
function ExplorerLink({ href, id, name }: { href: string; id: string; name: string }) {
  return (
    <a
      className="tx-link"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${name} ${id} on stellar.expert, opens in a new tab`}
    >
      <code>{shorten(id)}</code>
      <ExplorerIcon />
    </a>
  );
}

export default function Home() {
  const isMock = config.backend === "mock";

  return (
    <div className="landing">
      <River
        avoid=".land-hero h1, .land-kicker, .land-lede, .land-actions"
        activeWhile=".land-hero"
      />

      <section className="land-hero" aria-labelledby="hero-title">
        <div className="land-head">
          <p className="land-kicker">Card-style holds for USDC payments</p>
          <h1 id="hero-title">Reserve now. Charge only what was used.</h1>
        </div>
        <div className="land-copy">
          <p className="land-lede">
            For payments whose final amount comes later: a hotel stay, a car rental, a charging
            session, an AI agent&apos;s job. The customer approves a hold with a passkey and the
            money stays in their own wallet. The merchant captures what was used and releases the
            rest, or the hold ends on its own.
          </p>
          <div className="land-actions">
            <div className="land-cta">
              <BetaCta />
              <SecondaryCta />
            </div>
            <p className="land-hint">Testnet prototype. Built on Stellar. Not audited.</p>
          </div>
        </div>
        <div className="land-stage">
          <HoldStage />
        </div>
        {isMock && (
          <p className="land-mode" data-testid="landing-mode">
            <MockBadge title="Mock backend: holds and balances are not on chain" /> This build runs
            the mock backend: holds are simulated in your browser. The testnet records below are
            real.
          </p>
        )}
      </section>

      <section className="land-section" id="problem" aria-labelledby="problem-title">
        <h2 id="problem-title" className="land-h2">
          The bill comes after the service.
        </h2>
        <p className="land-sub">
          Cards solved this decades ago with holds. With stablecoins today the customer pays the
          maximum up front and waits for the merchant to send the difference back, or locks it away
          in escrow. With a hold, only what was used ever moves. The same payments with a hold, in
          USDC:
        </p>
        <ProblemTable />
      </section>

      <section className="land-section" id="how" aria-labelledby="how-title">
        <h2 id="how-title" className="land-h2">
          Three steps, on the real screens.
        </h2>
        <p className="land-sub">
          The hotel example: 200 held at check-in, 140 captured, 60 released.
        </p>
        <HowItWorks />
      </section>

      <section className="land-section" id="rules" aria-labelledby="rules-title">
        <h2 id="rules-title" className="land-h2">
          Rules the contract enforces.
        </h2>
        <p className="land-sub">
          Not promises in an app: checks on chain that hold even if the app, the merchant or the
          payer tries otherwise. Each one next to what you see when it applies.
        </p>
        <Rules />
      </section>

      <section className="land-section" aria-labelledby="diff-title">
        <h2 id="diff-title" className="land-h2">
          A hold, not a transfer.
        </h2>
        <p className="land-sub">
          Escrow moves the money out of the payer&apos;s wallet. A hold leaves it there and reserves
          it.
        </p>
        <table className="land-compare">
          <thead>
            <tr>
              <td />
              <th scope="col">Escrow</th>
              <th scope="col">Arrha hold</th>
            </tr>
          </thead>
          <tbody>
            {COMPARISON.map((r) => (
              <tr key={r.topic}>
                <th scope="row">{r.topic}</th>
                <td data-label="Escrow">{r.escrow}</td>
                <td data-label="Arrha hold">{r.arrha}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="land-section" aria-labelledby="proof-title">
        <h2 id="proof-title" className="land-h2">
          Check it on chain.
        </h2>
        <p className="land-sub">
          Real Stellar testnet records, opened on stellar.expert. Test funds only. The run is the
          same flow with test amounts: 20 held, 5 captured, 15 released.
        </p>
        <div className="land-proof">
          <div className="land-card">
            <h3>Contracts and accounts</h3>
            <ul className="proof-list">
              {PROOF_CONTRACTS.map((c) => (
                <li key={c.id}>
                  <span className="proof-main">
                    <code className="proof-name">{c.name}</code>
                    <span className="proof-detail">{c.role}</span>
                  </span>
                  <ExplorerLink href={contractUrl(c.id)} id={c.id} name={`${c.name} contract`} />
                </li>
              ))}
              {PROOF_RUN.parties.map((p) => (
                <li key={p.id}>
                  <span className="proof-main">
                    <span className="proof-name">{p.role}</span>
                    <span className="proof-detail">Used in the staging run</span>
                  </span>
                  <ExplorerLink href={accountUrl(p.id)} id={p.id} name={p.role} />
                </li>
              ))}
            </ul>
          </div>
          <div className="land-card">
            <h3>A real hold, capture and release</h3>
            <p className="proof-run">{PROOF_RUN.label}</p>
            <ul className="proof-list">
              {PROOF_RUN.steps.map((s) => (
                <li key={s.step}>
                  <span className="proof-main">
                    <span className="proof-name">{s.step}</span>
                    <span className="proof-detail">{s.detail}</span>
                  </span>
                  <TxLink hash={s.hash} />
                </li>
              ))}
            </ul>
            <p className="proof-note">{PROOF_RUN.note}</p>
          </div>
        </div>
      </section>

      <section className="land-section" id="developers" aria-labelledby="dev-title">
        <h2 id="dev-title" className="land-h2">
          For developers: verify, capture, release.
        </h2>
        <p className="land-sub">
          A merchant integrates with a TypeScript SDK. The payer side is the passkey wallet in this
          app.
        </p>
        <Developers />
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
