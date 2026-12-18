import Link from "next/link";
import { ApprovalPreview } from "@/components/approval-preview";
import { HoldFlowDemo, HoldFlowSteps } from "@/components/hold-flow";
import { River } from "@/components/river";
import { MockBadge, TxLink } from "@/components/ui";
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

/** Illustrations of the pattern, not integrations: the page labels them "Example uses". */
const EXAMPLE_USES = [
  {
    title: "Stays and rentals",
    kicker: "Hotels, car rental",
    body: "Hold a deposit at check-in or pickup. At the end, capture the bill and release the rest.",
  },
  {
    title: "Pay as you go",
    kicker: "EV charging, parking",
    body: "Hold an upper limit when the session starts. Capture the metered amount when it ends.",
  },
  {
    title: "AI agents and APIs",
    kicker: "Agents, paid APIs",
    body: "The customer caps what an agent or an API may take for a job. The service captures what the job used, never more than the cap.",
  },
  {
    title: "Orders",
    kicker: "By weight, in parts",
    body: "Hold the order total. Capture once stock and weight are confirmed, or per shipment, and release what was not delivered.",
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
        <div className="land-title">
          <p className="land-kicker">Authorize now, capture later.</p>
          <h1 id="hero-title">
            Card-style holds for payments whose final amount is only known later.
          </h1>
        </div>
        <p className="land-lede">
          Arrha secures the payment without the money leaving the customer&apos;s wallet. The
          merchant or service captures only what was used; the rest is free again when the merchant
          releases it or the hold ends. In USDC, on Stellar testnet.
        </p>
        <div className="land-panel">
          <HoldFlowDemo />
        </div>
        <div className="land-actions">
          <div className="land-cta">
            <Link href="/merchant" className="btn btn-primary land-cta-btn">
              Open the merchant console
            </Link>
            <Link href="/wallet" className="btn land-cta-btn">
              Open the guest wallet
            </Link>
          </div>
          <p className="land-hint">
            Try both sides: the console on a laptop, the wallet on your phone.
          </p>
        </div>
        {isMock ? (
          <p className="land-mode" data-testid="landing-mode">
            <MockBadge title="Mock backend: holds and balances are not on chain" /> This build runs
            the mock backend: holds are simulated in your browser. The testnet records below are
            real.
          </p>
        ) : (
          <p className="land-mode" data-testid="landing-mode">
            Holds in this app are real Stellar testnet transactions with test USDC. No real funds.
          </p>
        )}
      </section>

      <section className="land-section" aria-labelledby="flow-title">
        <h2 id="flow-title" className="land-h2">
          200 held at check-in. 140 captured, 60 released.
        </h2>
        <p className="land-sub">How it works, for one hotel stay.</p>
        <div className="flow-layout">
          <HoldFlowSteps />
          <ApprovalPreview />
        </div>
      </section>

      <section className="land-section" aria-labelledby="uses-title">
        <h2 id="uses-title" className="land-h2">
          Anywhere the final amount comes later.
        </h2>
        <p className="land-sub">
          Examples of where a hold fits. The demo in this app shows the hotel case.
        </p>
        <ul className="land-uses">
          {EXAMPLE_USES.map((u) => (
            <li key={u.title}>
              <h3>{u.title}</h3>
              <p className="land-use-kicker">{u.kicker}</p>
              <p className="land-use-body">{u.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="land-section" aria-labelledby="diff-title">
        <h2 id="diff-title" className="land-h2">
          A hold, not a transfer.
        </h2>
        <p className="land-sub">How an Arrha hold differs from escrow.</p>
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

      <section className="land-end" aria-labelledby="end-title">
        <h2 id="end-title" className="land-h2">
          Try both sides.
        </h2>
        <p className="land-sub">
          Open the console on a laptop and ask for a hold. Scan its code with your phone and approve
          it in the wallet.
        </p>
        <div className="land-cta">
          <Link href="/merchant" className="btn btn-primary land-cta-btn">
            Open the merchant console
          </Link>
          <Link href="/wallet" className="btn land-cta-btn">
            Open the guest wallet
          </Link>
        </div>
      </section>
    </div>
  );
}
