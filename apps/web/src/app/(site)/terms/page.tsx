import type { Metadata } from "next";
import { PageHead } from "@/components/site/page-head";
import { PageFlow } from "@/components/site/page-flow";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Terms: Arrha"),
    description: t("The terms of the Arrha testnet beta."),
  };
}

export default async function TermsPage() {
  const t = await getT();
  return (
    <PageFlow>
      <div className="doc">
        <PageHead
          scene="signing"
          eyebrow={t("Terms")}
          title={t("A testnet beta, on these terms.")}
          beats={[
            { word: t("Testnet."), line: t("What this is: a testnet beta."), arri: "pointing" },
            { word: t("Fair."), line: t("What we ask of you."), arri: "signing" },
            { word: t("As is."), line: t("No warranty."), arri: "shrugging" },
          ]}
        >
          {t("Using this site means accepting the points below.")}
        </PageHead>

        {t.locale === "tr" && (
          <p className="proof-note" data-testid="translated-note">
            {t(
              "This page is a translation. If it differs from the English text, the English text is the binding one.",
            )}
          </p>
        )}

        <section className="doc-section" aria-labelledby="what-title">
          <h2 id="what-title">{t("What this is")}</h2>
          <ul>
            <li>
              {t(
                "A prototype on Stellar testnet. Test USDC has no value, and nothing here moves real money.",
              )}
            </li>
            <li>
              {t(
                "It is not audited and may change, break or be reset at any time, including the contracts, the wallets made here and their balances.",
              )}
            </li>
            <li>{t("It is not a bank, a payment service or financial advice.")}</li>
          </ul>
        </section>

        <section className="doc-section" aria-labelledby="you-title">
          <h2 id="you-title">{t("What we ask of you")}</h2>
          <ul>
            <li>{t("Use testnet funds only. Never send real assets to an address shown here.")}</li>
            <li>
              {t(
                "Do not try to overload the fee sponsor or the faucet, or to get around the beta gate. Report a weakness to us instead; we are glad to hear it.",
              )}
            </li>
            <li>{t("Keep your beta code to yourself.")}</li>
          </ul>
        </section>

        <section className="doc-section" aria-labelledby="no-title">
          <h2 id="no-title">{t("No warranty")}</h2>
          <p>
            {t(
              "The beta is provided as it is, without any warranty. To the extent the law allows, we are not liable for any loss from using it. The source code is published under the Apache License 2.0, which has its own terms.",
            )}
          </p>
        </section>

        <section className="doc-section" aria-labelledby="name-title">
          <h2 id="name-title">{t("Names")}</h2>
          <p>
            {t(
              "Arrha is built on Stellar. It is not made, endorsed or operated by the Stellar Development Foundation or by Circle.",
            )}
          </p>
        </section>
      </div>
    </PageFlow>
  );
}
