import { BetaCta, SecondaryCta } from "@/components/beta/beta-cta";
import { BetaPanel } from "@/components/beta/beta-panel";
import { ArriEntrance } from "@/components/hero/arri-entrance";
import { Story } from "@/components/landing/story/story";
import { PointerLife } from "@/components/landing/pointer-life";
import { Night } from "@/components/landing/night/night";
import { PageFlow } from "@/components/site/page-flow";
import { MockBadge } from "@/components/ui";
import "../landing.css";
import { config } from "@/lib/arrha/config";
import { getT } from "@/lib/i18n/server";
import { SLOGAN } from "@/lib/slogan";

/**
 * The landing, short: the scroll story (`components/landing/story`: the wordmark, a tiny star
 * that grows into Arri, one hold played out in motion, back to the star) and the promise, a
 * night with Arri (`components/landing/night`: five scenes on why it can be trusted, with the
 * newest public record), the beta. Everything else has its own page (how it works, use cases, safety,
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

        {/* One night at the hotel: why the hold can be trusted, in five scenes. */}
        <Night />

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
