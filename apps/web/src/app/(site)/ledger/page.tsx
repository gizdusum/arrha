import type { Metadata } from "next";
import { LedgerFeed } from "@/components/landing/ledger-feed";
import { PageHead } from "@/components/site/page-head";
import { PageFlow } from "@/components/site/page-flow";
import { rich } from "@/lib/i18n/rich";
import { getT } from "@/lib/i18n/server";
import { TESTNET_POLICY_ID } from "@/lib/arrha/config";
import { contractUrl, shorten } from "@/lib/testnet-proof";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Ledger: Arrha"),
    description: t("Recent holds, captures and releases made through Arrha on Stellar testnet."),
  };
}

export default async function LedgerPage() {
  const t = await getT();
  return (
    <PageFlow>
      <div className="doc doc-wide">
        <PageHead
          scene="inspecting"
          eyebrow={t("Ledger")}
          title={t("Every recent hold, newest first.")}
          beats={[
            {
              word: t("On chain."),
              line: t("Every hold is a public testnet record."),
              arri: "inspecting",
            },
            {
              word: t("Read."),
              line: t("Holds, captures and releases, newest first."),
              arri: "reading",
            },
            { word: t("Test."), line: t("Test funds only."), arri: "pointing" },
          ]}
        >
          {t("Holds, captures and releases on Stellar testnet. Test funds only.")}
        </PageHead>

        <section className="doc-section" aria-labelledby="feed-title">
          <h2 id="feed-title" className="sr-only">
            {t("Recent events")}
          </h2>
          <LedgerFeed limit={30} />
        </section>

        <section className="doc-section" aria-labelledby="read-title">
          <h2 id="read-title">{t("How to read it")}</h2>
          <ul>
            <li>
              {rich(
                t,
                "<b>Hold</b>: a payer approved an amount for one merchant until an end time. Nothing moved.",
                { b: (c) => <strong>{c}</strong> },
              )}
            </li>
            <li>
              {rich(
                t,
                "<b>Capture</b>: the merchant took part or all of it; the row says what is still held.",
                { b: (c) => <strong>{c}</strong> },
              )}
            </li>
            <li>
              {rich(
                t,
                "<b>Release</b>: the merchant freed the rest before the end. A hold that simply runs out has no event: after its end the chain refuses any capture.",
                { b: (c) => <strong>{c}</strong> },
              )}
            </li>
          </ul>
          <p>
            {rich(
              t,
              "Source: events of the Arrha policy contract <a>{id}</a>, read through the public testnet RPC and cached for a minute. The RPC keeps about seven days of events, so older holds are on stellar.expert only. Anyone can create hold records with a wallet of their own; a merchant checks a hold on chain before trusting it (see safety).",
              {
                a: (c) => (
                  <a
                    href={contractUrl(TESTNET_POLICY_ID)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <code>{c}</code>
                  </a>
                ),
              },
              { id: shorten(TESTNET_POLICY_ID) },
            )}
          </p>
        </section>
      </div>
    </PageFlow>
  );
}
