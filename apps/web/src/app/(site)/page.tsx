import { Fragment } from "react";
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
import { SLOGAN, SLOGAN_SUPPORT, sloganWords } from "@/lib/slogan";

/**
 * The landing, short: the scroll story (`components/landing/story`: the wordmark, a tiny star
 * that grows into Arri, one hold played out in motion, back to the star), one
 * night with Arri (`components/landing/night`: five scenes on why it can be trusted, with the
 * newest public record), the beta. Everything else has its own page (how it works, use cases, safety,
 * ledger, developers, answers), linked from the bar and the footer. The footer is the layout's.
 */
export default async function Home() {
  const t = await getT();
  const words = sloganWords(t);
  const isMock = config.backend === "mock";

  return (
    <PageFlow>
      <div className="landing">
        {/* The opening; the floating bar appears once it has scrolled away (SiteChrome). */}
        <Story title={t(SLOGAN)} entrance={<ArriEntrance />} />
        <PointerLife />

        {/* One night: why a promise can be trusted, in five scenes. */}
        <Night />

        {/* The finale: the night's last ring closes into the slogan's full stop. */}
        <section className="land-section land-beta" data-no-reveal="" aria-labelledby="beta-title">
          <div className="land-final" data-testid="finale">
            <p className="final-slogan">
              {words.map((w, i) => (
                <Fragment key={`${w.word}-${String(i)}`}>
                  {i > 0 ? " " : null}
                  <span className={w.key ? "st-key" : undefined}>
                    {i === words.length - 1 ? w.word.replace(/\.$/, "") : w.word}
                  </span>
                </Fragment>
              ))}
              <span className="st-key" data-night-end>
                .
              </span>
            </p>
            <p className="final-support">{t(SLOGAN_SUPPORT)}</p>
            <div className="land-cta">
              <BetaCta />
              <SecondaryCta />
            </div>
            <p className="final-hint">{t("Testnet prototype. Built on Stellar. Not audited.")}</p>
            <p className="final-hint">
              {t("The working demo is a hotel stay. The other uses on this page are examples.")}
            </p>
            {isMock && (
              <p className="land-mode" data-testid="landing-mode">
                <MockBadge title={t("Mock backend: holds and balances are not on chain")} />{" "}
                {t(
                  "This build runs the mock backend: holds are simulated in your browser. The newest hold in the night above is a real testnet record.",
                )}
              </p>
            )}
          </div>
          <div className="land-join" id="beta">
            <h2 id="beta-title" className="land-h2">
              {t("Apply for the beta.")}
            </h2>
            <p className="land-sub">
              {t(
                "Arrha is in a closed beta: only people with a beta code can use it. It runs on Stellar testnet, with test USDC.",
              )}
            </p>
            <BetaPanel />
          </div>
        </section>
      </div>
    </PageFlow>
  );
}
