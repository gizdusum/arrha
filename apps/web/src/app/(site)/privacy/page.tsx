import type { Metadata } from "next";
import { PageHead } from "@/components/site/page-head";
import { PageFlow } from "@/components/site/page-flow";
import { rich } from "@/lib/i18n/rich";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Privacy: Arrha"),
    description: t("What the Arrha testnet beta keeps, where, and for how long."),
  };
}

export default async function PrivacyPage() {
  const t = await getT();
  return (
    <PageFlow>
      <div className="doc">
        <PageHead
          scene="reading"
          eyebrow={t("Privacy")}
          title={t("What this beta keeps about you.")}
          beats={[
            { word: t("Yours."), line: t("What stays in your own browser."), arri: "hush" },
            {
              word: t("Public."),
              line: t("What the blockchain makes public."),
              arri: "inspecting",
            },
            { word: t("Kept."), line: t("What our server keeps, and why."), arri: "guarding" },
          ]}
        >
          {t("A testnet prototype from a small team in Istanbul, Türkiye.")}
        </PageHead>

        {t.locale === "tr" && (
          <p className="proof-note" data-testid="translated-note">
            {t(
              "This page is a translation. If it differs from the English text, the English text is the binding one.",
            )}
          </p>
        )}

        <section className="doc-section" aria-labelledby="browser-title">
          <h2 id="browser-title">{t("In your own browser")}</h2>
          <ul>
            <li>
              {t(
                "Your passkey stays on your device. We never see it, and it never leaves the device.",
              )}
            </li>
            <li>
              {t(
                "This site keeps your wallet's address and the holds you have seen in your browser's storage. Clearing the site's data removes them. The front desk's testnet merchant key is kept for that tab only and is gone when you close it.",
              )}
            </li>
            <li>{t("Your theme choice (night or dawn) is kept the same way.")}</li>
            <li>
              {rich(
                t,
                "With a beta code, a cookie named <c>arrha_beta</c> remembers that you are in the beta for up to 30 days. It holds no personal data.",
                { c: (c) => <code>{c}</code> },
              )}
            </li>
          </ul>
        </section>

        <section className="doc-section" aria-labelledby="chain-title">
          <h2 id="chain-title">{t("On the blockchain")}</h2>
          <p>
            {t(
              "Holds, captures and releases are Stellar testnet transactions. They are public by nature: anyone can see a wallet address and its amounts on an explorer. They contain no name or email.",
            )}
          </p>
        </section>

        <section className="doc-section" aria-labelledby="server-title">
          <h2 id="server-title">{t("On our server")}</h2>
          <ul>
            <li>
              {t(
                "The fee sponsor records wallet addresses it sponsored and counts requests to apply its rate limits.",
              )}
            </li>
            <li>
              {t(
                "The web server keeps short technical logs (address, time, page) to keep the site secure, without query strings, for at most 14 days.",
              )}
            </li>
            <li>{t("No analytics, no trackers, no third-party scripts or fonts.")}</li>
          </ul>
        </section>

        <section className="doc-section" aria-labelledby="list-title">
          <h2 id="list-title">{t("The beta list")}</h2>
          <p>
            {rich(
              t,
              "If you ask for a beta code we store your email address, the time and the notice you agreed to, only to send you a code and one launch notice. The full notice, with your rights and how to have your email deleted, is at <a>arrha.app/privacy</a>.",
              { a: (c) => <a href="https://arrha.app/privacy/">{c}</a> },
            )}
          </p>
        </section>
      </div>
    </PageFlow>
  );
}
