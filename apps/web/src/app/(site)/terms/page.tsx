import type { Metadata } from "next";
import { PageHead } from "@/components/site/page-head";
import { PageFlow } from "@/components/site/page-flow";

export const metadata: Metadata = {
  title: "Terms: Arrha",
  description: "The terms of the Arrha testnet beta.",
};

export default function TermsPage() {
  return (
    <PageFlow>
      <div className="doc">
        <PageHead
          scene="signing"
          eyebrow="Terms"
          title="A testnet beta, on these terms."
          beats={[
            { word: "Testnet.", line: "What this is: a testnet beta.", arri: "pointing" },
            { word: "Fair.", line: "What we ask of you.", arri: "signing" },
            { word: "As is.", line: "No warranty.", arri: "shrugging" },
          ]}
        >
          Using this site means accepting the points below.
        </PageHead>

        <section className="doc-section" aria-labelledby="what-title">
          <h2 id="what-title">What this is</h2>
          <ul>
            <li>
              A prototype on Stellar testnet. Test USDC has no value, and nothing here moves real
              money.
            </li>
            <li>
              It is not audited and may change, break or be reset at any time, including the
              contracts, the wallets made here and their balances.
            </li>
            <li>It is not a bank, a payment service or financial advice.</li>
          </ul>
        </section>

        <section className="doc-section" aria-labelledby="you-title">
          <h2 id="you-title">What we ask of you</h2>
          <ul>
            <li>Use testnet funds only. Never send real assets to an address shown here.</li>
            <li>
              Do not try to overload the fee sponsor or the faucet, or to get around the beta gate.
              Report a weakness to us instead; we are glad to hear it.
            </li>
            <li>Keep your beta code to yourself.</li>
          </ul>
        </section>

        <section className="doc-section" aria-labelledby="no-title">
          <h2 id="no-title">No warranty</h2>
          <p>
            The beta is provided as it is, without any warranty. To the extent the law allows, we
            are not liable for any loss from using it. The source code is published under the Apache
            License 2.0, which has its own terms.
          </p>
        </section>

        <section className="doc-section" aria-labelledby="name-title">
          <h2 id="name-title">Names</h2>
          <p>
            Arrha is built on Stellar. It is not made, endorsed or operated by the Stellar
            Development Foundation or by Circle.
          </p>
        </section>
      </div>
    </PageFlow>
  );
}
