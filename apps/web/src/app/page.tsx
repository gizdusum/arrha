import Link from "next/link";
import { HoldFlowDemo, HoldFlowSteps } from "@/components/hold-flow";
import { River } from "@/components/river";
import { MockBadge } from "@/components/ui";
import { config } from "@/lib/arrha/config";
import {
  PROOF_CONTRACTS,
  PROOF_RUN,
  accountUrl,
  contractUrl,
  shorten,
  txUrl,
} from "@/lib/testnet-proof";

const DIFFERENCES = [
  {
    title: "The money stays in the payer's wallet",
    body: "Escrow moves the funds into someone else's contract. An Arrha hold is a rule inside the payer's own smart wallet, and the USDC does not move until the merchant captures it.",
  },
  {
    title: "A guard enforces the hold",
    body: "The Arrha policy on the wallet refuses any spend that would dip into held funds, even one the payer signs. The merchant can capture up to the approved amount and never more.",
  },
  {
    title: "The payer's passkey signs",
    body: "Every hold is approved on the payer's own device with Face ID, a fingerprint or a PIN. There are no automatic payments.",
  },
  {
    title: "Expiry frees the funds",
    body: "Every hold has an end. After it, the chain refuses any capture and the money is free again, with nobody needing to act.",
  },
] as const;

export default function Home() {
  const isMock = config.backend === "mock";

  return (
    <div className="landing">
      <River />

      <section className="land-hero" aria-labelledby="hero-title">
        <div className="land-hero-text">
          <p className="eyebrow">Authorize now, capture later.</p>
          <h1 id="hero-title">
            Card-style holds for USDC. The money stays in the payer&apos;s wallet until capture.
          </h1>
          <p className="land-lede">
            A merchant asks for a hold, the payer approves it with a passkey, and the merchant
            captures what was spent. Until then the funds stay in the payer&apos;s own wallet,
            reserved and out of reach, on Stellar testnet.
          </p>
          <div className="land-cta">
            <Link href="/merchant" className="btn btn-primary land-cta-btn">
              Merchant console
            </Link>
            <Link href="/wallet" className="btn land-cta-btn">
              Guest wallet
            </Link>
          </div>
          <p className="land-hint">
            Try both sides: the console on a laptop, the wallet on your phone.
          </p>
          {isMock ? (
            <p className="land-mode" data-testid="landing-mode">
              <MockBadge title="Mock backend: holds and balances are not on chain" /> This build
              runs the mock backend: holds are simulated in your browser. The testnet records below
              are real.
            </p>
          ) : (
            <p className="land-mode" data-testid="landing-mode">
              Holds in this app are real Stellar testnet transactions with test USDC. No real funds.
            </p>
          )}
        </div>
        <HoldFlowDemo />
      </section>

      <section className="land-section" aria-labelledby="flow-title">
        <p className="eyebrow">One hotel stay</p>
        <h2 id="flow-title" className="land-h2">
          200 held at check-in. 140 captured, 60 released.
        </h2>
        <HoldFlowSteps />
      </section>

      <section className="land-section" aria-labelledby="diff-title">
        <p className="eyebrow">Not escrow</p>
        <h2 id="diff-title" className="land-h2">
          A hold, not a transfer.
        </h2>
        <ul className="land-diff">
          {DIFFERENCES.map((d) => (
            <li key={d.title} className="land-card">
              <h3>{d.title}</h3>
              <p>{d.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="land-section" aria-labelledby="proof-title">
        <p className="eyebrow">On testnet</p>
        <h2 id="proof-title" className="land-h2">
          Check it on chain.
        </h2>
        <p className="land-sub">
          Real Stellar testnet records, opened on stellar.expert. Test funds only.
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
                  <a
                    className="proof-link"
                    href={contractUrl(c.id)}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${c.name} contract ${c.id} on stellar.expert`}
                  >
                    {shorten(c.id)}
                  </a>
                </li>
              ))}
              {PROOF_RUN.parties.map((p) => (
                <li key={p.id}>
                  <span className="proof-main">
                    <span className="proof-name">{p.role}</span>
                    <span className="proof-detail">Used in the staging run</span>
                  </span>
                  <a
                    className="proof-link"
                    href={accountUrl(p.id)}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${p.role} ${p.id} on stellar.expert`}
                  >
                    {shorten(p.id)}
                  </a>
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
                  <a
                    className="proof-link"
                    href={txUrl(s.hash)}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${s.step} transaction ${s.hash} on stellar.expert`}
                  >
                    {shorten(s.hash)}
                  </a>
                </li>
              ))}
            </ul>
            <p className="proof-note">{PROOF_RUN.note}</p>
          </div>
        </div>
      </section>
    </div>
  );
}
