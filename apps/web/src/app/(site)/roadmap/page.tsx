import type { Metadata } from "next";
import { PageHead } from "@/components/site/page-head";
import { PageFlow } from "@/components/site/page-flow";
import { getT } from "@/lib/i18n/server";
import { msg } from "@/lib/i18n/translate.ts";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Roadmap: Arrha"),
    description: t("What Arrha has built on testnet, and what comes next in 2027."),
  };
}

type State = "done" | "next" | "later";

const ITEMS: readonly { state: State; title: string; text: string }[] = [
  {
    state: "done",
    title: msg("Hold policy and wallet factory on testnet"),
    text: msg(
      "Authorize, capture, release and expiry, enforced by a Soroban policy on passkey smart wallets, with adversarial tests. No admin and no upgrade path.",
    ),
  },
  {
    state: "done",
    title: msg("Merchant SDK"),
    text: msg(
      "ArrhaMerchant handles holds by the merchant's own booking id. Under it: verifyHold, capture and release builders and an event feed. All have run on testnet.",
    ),
  },
  {
    state: "done",
    title: msg("Merchant console and guest wallet"),
    text: msg(
      "A front desk that requests, captures and releases, and a passkey wallet that approves holds, with fee sponsorship on testnet.",
    ),
  },
  {
    state: "next",
    title: msg("Professional audit"),
    text: msg("Before any mainnet deployment. Until then Arrha stays on testnet with test USDC."),
  },
  {
    state: "next",
    title: msg("Pilot merchants"),
    text: msg(
      "Hotels, charging operators and AI agent platforms trying holds on testnet with their own flows.",
    ),
  },
  {
    state: "next",
    title: msg("SDK on npm and hosted docs"),
    text: msg("Today the SDK is used from this repository."),
  },
  {
    state: "later",
    title: msg("Several devices per wallet"),
    text: msg(
      "Today every signer on the wallet's main rule must sign; a one-of-several design is not built.",
    ),
  },
  {
    state: "later",
    title: msg("Mainnet"),
    text: msg(
      "Only after the audit, with real USDC, and with the same rule: every hold approved by the payer's own passkey.",
    ),
  },
];

const WORD: Record<State, string> = {
  done: msg("Built"),
  next: msg("Next##roadmap"),
  later: msg("Later"),
};

export default async function RoadmapPage() {
  const t = await getT();
  return (
    <PageFlow>
      <div className="doc">
        <PageHead
          scene="stargazing"
          eyebrow={t("Roadmap")}
          title={t("Built, next, and later.")}
          beats={[
            { word: t("Built."), line: t("What exists today."), arri: "building" },
            { word: t("Next."), line: t("What comes next."), arri: "stargazing" },
            { word: t("Later."), line: t("What does not exist yet."), arri: "dozing" },
          ]}
        >
          {t("Started on 14 December 2026. What exists today, and what does not yet.")}
        </PageHead>

        <section className="doc-section" aria-labelledby="road-title">
          <h2 id="road-title" className="sr-only">
            {t("Roadmap items")}
          </h2>
          <ol className="roadmap-list">
            {ITEMS.map((i) => (
              <li key={i.title} className="roadmap-item">
                <span className={`roadmap-state roadmap-${i.state}`}>{t(WORD[i.state])}</span>
                <span>
                  <strong>{t(i.title)}.</strong> {t(i.text)}
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </PageFlow>
  );
}
