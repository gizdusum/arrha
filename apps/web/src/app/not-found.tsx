import type { Metadata } from "next";
import Link from "next/link";
import { BetaCta, SecondaryCta } from "@/components/beta/beta-cta";
import { MiniFlow } from "@/components/site/page-head";
import { PageFlow } from "@/components/site/page-flow";
import { getT } from "@/lib/i18n/server";
import { SiteFrame } from "@/components/site/site-frame";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Arrha: page not found") };
}

/**
 * The 404 in the Bosphorus night style (audit A2-03), with Arri lost over a map: a mistyped or stale link is a likely judge
 * path, so it says what happened and offers the two ways into the product, through the beta gate when
 * it is on.
 */
export default async function NotFound() {
  const t = await getT();
  return (
    <SiteFrame>
      <PageFlow>
        <div className="lost" data-testid="not-found">
          <div className="lost-copy">
            <p className="lost-kicker">{t("404, page not found")}</p>
            <h1>{t("This page does not exist.")}</h1>
            <p className="lost-lede">
              {t("The link may be mistyped or out of date. Nothing was held or charged.")}
            </p>
            <div className="land-cta">
              <BetaCta entry="/beta" />
              <SecondaryCta />
            </div>
            <p className="lost-home">
              <Link href="/">{t("Back to the home page")}</Link>
            </p>
          </div>
          {/* A one-beat mini flow: the site's grammar, still. */}
          <div className="mf mf-n-1">
            <MiniFlow
              scene="lost"
              beats={[
                {
                  word: t("Lost."),
                  line: t("This page does not exist. Nothing was held or charged."),
                  arri: "lost",
                },
              ]}
            />
          </div>
        </div>
      </PageFlow>
    </SiteFrame>
  );
}
