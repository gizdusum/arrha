import Link from "next/link";
import { BetaCta, SecondaryCta } from "@/components/beta/beta-cta";
import { BetaPanel } from "@/components/beta/beta-panel";
import { ArriEntrance } from "@/components/hero/arri-entrance";
import { LedgerFeed } from "@/components/landing/ledger-feed";
import { Story } from "@/components/landing/story/story";
import { PointerLife } from "@/components/landing/pointer-life";
import { ProofFlood, ProofSeal } from "@/components/landing/proof-flood";
import { PageFlow } from "@/components/site/page-flow";
import { ExplorerLink } from "@/components/site/explorer-link";
import { MockBadge } from "@/components/ui";
import "../landing.css";
import { config } from "@/lib/arrha/config";
import { getT } from "@/lib/i18n/server";
import { SLOGAN } from "@/lib/slogan";
import { PROOF_CONTRACTS, contractUrl } from "@/lib/testnet-proof";

/**
 * The landing, short: the scroll story (`components/landing/story`: the wordmark, a tiny star
 * that grows into Arri, one hold played out in motion, back to the star) and the promise, a
 * short proof, the beta. Everything else has its own page (how it works, use cases, safety,
 * ledger, developers, answers), linked from the bar and the footer. The footer is the layout's.
 */
export default async function Home() {
  const t = await getT();
  const isMock = config.backend === "mock";

  return (
    <PageFlow>
      <div className="landing">
        {/* The opening; the floating bar appears once it has scrolled away (SiteChrome). */}
        <Story title={t(SLOGAN)} entrance={<ArriEntrance />}>
          <div className="land-cta">
            <BetaCta />
            <SecondaryCta />
          </div>
          <p className="story-hint">{t("Testnet prototype. Built on Stellar. Not audited.")}</p>
          {isMock && (
            <p className="land-mode" data-testid="landing-mode">
              <MockBadge title={t("Mock backend: holds and balances are not on chain")} />{" "}
              {t(
                "This build runs the mock backend: holds are simulated in your browser. The testnet records below are real.",
              )}
            </p>
          )}
        </Story>
        <PointerLife />
        <ProofFlood />

        {/* The proof, short: the rest lives on its own pages (nav and footer). */}
        <section className="land-section land-trust" id="proof" aria-labelledby="proof-title">
          <ProofSeal />
          <h2 id="proof-title" className="land-h2">
            {t("On chain, and open to check.")}
          </h2>
          <ul className="proof-facts">
            <li>
              <Link href="/safety">{t("The contract refuses any charge above the hold")}</Link>
            </li>
            <li>
              <Link href="/ledger">{t("Every hold is a public testnet record")}</Link>
            </li>
          </ul>
          <LedgerFeed limit={3} compact />
          <ul className="live-contracts">
            {PROOF_CONTRACTS.map((c) => (
              <li key={c.id}>
                <span className="proof-main">
                  <code className="proof-name">{c.name}</code>
                  <span className="proof-detail">{t(c.role)}</span>
                </span>
                <ExplorerLink
                  t={t}
                  href={contractUrl(c.id)}
                  id={c.id}
                  name={t("{name} contract", { name: c.name })}
                />
              </li>
            ))}
          </ul>
        </section>

        <section className="land-section land-beta" id="beta" aria-labelledby="beta-title">
          <h2 id="beta-title" className="land-h2">
            {t("Join the beta.")}
          </h2>
          <p className="land-sub">{t("A closed beta on Stellar testnet, with test USDC.")}</p>
          <BetaPanel />
        </section>
      </div>
    </PageFlow>
  );
}
