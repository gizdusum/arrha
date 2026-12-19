import type { Metadata } from "next";
import Link from "next/link";
import { HoldStage } from "@/components/landing/hold-stage";
import { HowItWorks } from "@/components/landing/sections";
import { CloseSteps } from "@/components/landing/close-steps";
import { HoldSlider } from "@/components/landing/hold-slider";
import { PageHead } from "@/components/site/page-head";
import { PageFlow } from "@/components/site/page-flow";
import { TxLink } from "@/components/ui";
import { PROOF_RUN } from "@/lib/testnet-proof";
import "../../landing.css";

export const metadata: Metadata = {
  title: "How it works: Arrha",
  description:
    "One hold's life on Arrha: authorize, capture, release, or expiry. Built on Stellar.",
};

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

const LIFE = [
  {
    name: "Request",
    text: "The merchant's desk asks for a hold: an amount, a token (USDC on testnet), and an end time of at most 31 days. It becomes a link or a QR code for the guest.",
  },
  {
    name: "Authorize",
    text: "The guest reads the terms in their wallet and approves with a passkey (Face ID, Touch ID or a device PIN). The wallet adds a hold rule for that merchant. No money moves.",
  },
  {
    name: "Hold",
    text: "While the hold is open, the wallet's guard refuses any spend that would reach into the held amount. The guest can still spend the rest freely.",
  },
  {
    name: "Capture",
    text: "The merchant takes what was used, once or in parts, up to the approved amount and only before the end time. The money moves from the guest's wallet to the merchant.",
  },
  {
    name: "Release or expiry",
    text: "The merchant releases what is left, or the end time passes and nothing more can be captured. Either way the rest is free again in the same wallet.",
  },
] as const;

export default function HowItWorksPage() {
  return (
    <PageFlow>
      <div className="doc doc-wide">
        <PageHead
          scene="explaining"
          eyebrow="How it works"
          title="One hold, from request to release."
          beats={[
            { word: "Approve.", line: "Approve a hold with a passkey.", screen: "approve" },
            { word: "Hold.", line: "The money stays in your wallet.", screen: "held" },
            {
              word: "Release.",
              line: "Only what was used moves. The rest is free.",
              screen: "released",
            },
          ]}
        >
          The money stays in the customer&apos;s wallet. Only what was used ever moves.
        </PageHead>

        <section className="doc-section" id="how" aria-labelledby="how-title">
          <h2 id="how-title">Approve, hold, release.</h2>
          <CloseSteps />
        </section>

        <section className="doc-section" aria-labelledby="time-title">
          <h2 id="time-title">Drag time across one stay.</h2>
          <p>Friday 15:00 to Monday noon at Hotel Galata.</p>
          <HoldSlider />
        </section>

        <section className="doc-section" aria-labelledby="life-title">
          <h2 id="life-title">The lifecycle</h2>
          <ol className="roadmap-list">
            {LIFE.map((s, i) => (
              <li key={s.name} className="roadmap-item">
                <span className="roadmap-state roadmap-next">
                  {i + 1}. {s.name}
                </span>
                <span>{s.text}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="doc-section" aria-labelledby="wallet-title">
          <h2 id="wallet-title">Do I need a crypto wallet app?</h2>
          <p>
            No. Your wallet is a smart account you open with a passkey: Face ID, Touch ID or your
            device PIN. There is nothing to install and no seed phrase to keep. On testnet a sponsor
            pays the network fees.
          </p>
        </section>

        <section className="doc-section" aria-labelledby="screens-title">
          <h2 id="screens-title">On the real screens</h2>
          <p>
            The front desk and the guest&apos;s phone, built from the app&apos;s own components.
            Pick a step, or let it play.
          </p>
          <HoldStage />
        </section>

        <section className="doc-section" aria-labelledby="steps-title">
          <h2 id="steps-title">Three steps, close up</h2>
          <HowItWorks />
        </section>

        <section className="doc-section" aria-labelledby="diff-title">
          <h2 id="diff-title">A hold, not a transfer</h2>
          <p>
            Escrow moves the money out of the payer&apos;s wallet. A hold leaves it there and
            reserves it.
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

        <section className="doc-section" aria-labelledby="run-title">
          <h2 id="run-title">A real run on testnet</h2>
          <p>
            {PROOF_RUN.label}. The same flow with test amounts: 20 held, 5 captured, 15 released.
          </p>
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
          <p>
            More recent holds are in the <Link href="/ledger">ledger</Link>; the contracts and their
            limits are on <Link href="/safety">safety</Link>.
          </p>
        </section>
      </div>
    </PageFlow>
  );
}
