import type { Metadata } from "next";
import Link from "next/link";
import { BetaCta, SecondaryCta } from "@/components/beta/beta-cta";
import { MiniFlow } from "@/components/site/page-head";
import { PageFlow } from "@/components/site/page-flow";
import { SiteFrame } from "@/components/site/site-frame";

export const metadata: Metadata = {
  title: "Arrha: page not found",
};

/**
 * The 404 in the Bosphorus night style (audit A2-03), with Arri lost over a map: a mistyped or stale link is a likely judge
 * path, so it says what happened and offers the two ways into the product, through the beta gate when
 * it is on.
 */
export default function NotFound() {
  return (
    <SiteFrame>
      <PageFlow>
        <div className="lost" data-testid="not-found">
          <div className="lost-copy">
            <p className="lost-kicker">404, page not found</p>
            <h1>This page does not exist.</h1>
            <p className="lost-lede">
              The link may be mistyped or out of date. Nothing was held or charged.
            </p>
            <div className="land-cta">
              <BetaCta entry="/beta" />
              <SecondaryCta />
            </div>
            <p className="lost-home">
              <Link href="/">Back to the home page</Link>
            </p>
          </div>
          {/* A one-beat mini flow: the site's grammar, still. */}
          <div className="mf mf-n-1">
            <MiniFlow
              scene="lost"
              beats={[
                {
                  word: "Lost.",
                  line: "This page does not exist. Nothing was held or charged.",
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
