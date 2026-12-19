import type { Metadata } from "next";
import { PageHead } from "@/components/site/page-head";
import { PageFlow } from "@/components/site/page-flow";

export const metadata: Metadata = {
  title: "Roadmap: Arrha",
  description: "What Arrha has built on testnet, and what comes next in 2027.",
};

type State = "done" | "next" | "later";

const ITEMS: readonly { state: State; title: string; text: string }[] = [
  {
    state: "done",
    title: "Hold policy and wallet factory on testnet",
    text: "Authorize, capture, release and expiry, enforced by a Soroban policy on passkey smart wallets, with adversarial tests. No admin and no upgrade path.",
  },
  {
    state: "done",
    title: "Merchant SDK",
    text: "verifyHold, capture and release builders, tested against testnet.",
  },
  {
    state: "done",
    title: "Merchant console and guest wallet",
    text: "A front desk that requests, captures and releases, and a passkey wallet that approves holds, with fee sponsorship on testnet.",
  },
  {
    state: "next",
    title: "Professional audit",
    text: "Before any mainnet deployment. Until then Arrha stays on testnet with test USDC.",
  },
  {
    state: "next",
    title: "Pilot merchants",
    text: "Hotels, charging operators and AI agent platforms trying holds on testnet with their own flows.",
  },
  {
    state: "next",
    title: "SDK on npm and hosted docs",
    text: "Today the SDK is used from this repository.",
  },
  {
    state: "later",
    title: "Several devices per wallet",
    text: "Today every signer on the wallet's main rule must sign; a one-of-several design is not built.",
  },
  {
    state: "later",
    title: "Mainnet",
    text: "Only after the audit, with real USDC, and with the same rule: every hold approved by the payer's own passkey.",
  },
];

const WORD: Record<State, string> = { done: "Built", next: "Next", later: "Later" };

export default function RoadmapPage() {
  return (
    <PageFlow>
      <div className="doc">
        <PageHead
          scene="stargazing"
          eyebrow="Roadmap"
          title="Built, next, and later."
          beats={[
            { word: "Built.", line: "What exists today.", arri: "building" },
            { word: "Next.", line: "What comes next.", arri: "stargazing" },
            { word: "Later.", line: "What does not exist yet.", arri: "dozing" },
          ]}
        >
          Started on 14 December 2026. What exists today, and what does not yet.
        </PageHead>

        <section className="doc-section" aria-labelledby="road-title">
          <h2 id="road-title" className="sr-only">
            Roadmap items
          </h2>
          <ol className="roadmap-list">
            {ITEMS.map((i) => (
              <li key={i.title} className="roadmap-item">
                <span className={`roadmap-state roadmap-${i.state}`}>{WORD[i.state]}</span>
                <span>
                  <strong>{i.title}.</strong> {i.text}
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </PageFlow>
  );
}
