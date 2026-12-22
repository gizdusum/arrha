import type { Metadata } from "next";
import { Faq } from "@/components/landing/sections";
import { PageHead } from "@/components/site/page-head";
import { PageFlow } from "@/components/site/page-flow";
import { getT } from "@/lib/i18n/server";
import "../../landing.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Straight answers: Arrha"),
    description: t("Short answers about holds, wallets, fees, limits and the testnet beta."),
  };
}

export default async function FaqPage() {
  const t = await getT();
  return (
    <PageFlow>
      <div className="doc doc-wide">
        <PageHead
          scene="reading"
          eyebrow={t("Answers")}
          title={t("Straight answers.")}
          beats={[
            { word: t("Ask."), line: t("What a hold is, and what it is not."), arri: "reading" },
            { word: t("Yours."), line: t("The money stays in your wallet."), arri: "guarding" },
            { word: t("Plain."), line: t("Testnet only. Not audited."), arri: "shrugging" },
          ]}
        >
          {t("Holds, wallets, fees and limits, in a few lines each.")}
        </PageHead>

        <section className="doc-section" id="faq" aria-labelledby="faq-title">
          <h2 id="faq-title" className="sr-only">
            {t("Straight answers")}
          </h2>
          {t.locale === "tr" && (
            <div className="faq" data-testid="faq-turkiye">
              <details className="faq-item" open>
                <summary>{t("Can I use it at my hotel in Türkiye?")}</summary>
                <p>
                  {t(
                    "Not today. Arrha is a testnet demo that runs on test money. Under the Central Bank regulation of 2021, crypto assets may not be used in payments in Türkiye, directly or indirectly, so Arrha is not offered as a payment service here. We would like to hear how hotels and rental firms handle deposits today: write to hello@arrha.app. This is not legal advice.",
                  )}
                </p>
              </details>
            </div>
          )}
          <Faq />
        </section>
      </div>
    </PageFlow>
  );
}
