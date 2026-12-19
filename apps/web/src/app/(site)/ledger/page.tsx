import type { Metadata } from "next";
import { LedgerFeed } from "@/components/landing/ledger-feed";
import { PageHead } from "@/components/site/page-head";
import { PageFlow } from "@/components/site/page-flow";
import { TESTNET_POLICY_ID } from "@/lib/arrha/config";
import { contractUrl, shorten } from "@/lib/testnet-proof";

export const metadata: Metadata = {
  title: "Ledger: Arrha",
  description: "Recent holds, captures and releases made through Arrha on Stellar testnet.",
};

export default function LedgerPage() {
  return (
    <PageFlow>
      <div className="doc doc-wide">
        <PageHead
          scene="inspecting"
          eyebrow="Ledger"
          title="Every recent hold, newest first."
          beats={[
            {
              word: "On chain.",
              line: "Every hold is a public testnet record.",
              arri: "inspecting",
            },
            { word: "Read.", line: "Holds, captures and releases, newest first.", arri: "reading" },
            { word: "Test.", line: "Test funds only.", arri: "pointing" },
          ]}
        >
          Holds, captures and releases on Stellar testnet. Test funds only.
        </PageHead>

        <section className="doc-section" aria-labelledby="feed-title">
          <h2 id="feed-title" className="sr-only">
            Recent events
          </h2>
          <LedgerFeed limit={30} />
        </section>

        <section className="doc-section" aria-labelledby="read-title">
          <h2 id="read-title">How to read it</h2>
          <ul>
            <li>
              <strong>Hold</strong>: a payer approved an amount for one merchant until an end time.
              Nothing moved.
            </li>
            <li>
              <strong>Capture</strong>: the merchant took part or all of it; the row says what is
              still held.
            </li>
            <li>
              <strong>Release</strong>: the merchant freed the rest before the end. A hold that
              simply runs out has no event: after its end the chain refuses any capture.
            </li>
          </ul>
          <p>
            Source: events of the Arrha policy contract{" "}
            <a href={contractUrl(TESTNET_POLICY_ID)} target="_blank" rel="noopener noreferrer">
              <code>{shorten(TESTNET_POLICY_ID)}</code>
            </a>
            , read through the public testnet RPC and cached for a minute. The RPC keeps about seven
            days of events, so older holds are on stellar.expert only. Anyone can create hold
            records with a wallet of their own; a merchant checks a hold on chain before trusting it
            (see safety).
          </p>
        </section>
      </div>
    </PageFlow>
  );
}
