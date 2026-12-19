import type { Metadata } from "next";
import { Faq } from "@/components/landing/sections";
import { PageHead } from "@/components/site/page-head";
import { PageFlow } from "@/components/site/page-flow";
import "../../landing.css";

export const metadata: Metadata = {
  title: "Straight answers: Arrha",
  description: "Short answers about holds, wallets, fees, limits and the testnet beta.",
};

export default function FaqPage() {
  return (
    <PageFlow>
      <div className="doc doc-wide">
        <PageHead
          scene="reading"
          eyebrow="Answers"
          title="Straight answers."
          beats={[
            { word: "Ask.", line: "What a hold is, and what it is not.", arri: "reading" },
            { word: "Yours.", line: "The money stays in your wallet.", arri: "guarding" },
            { word: "Plain.", line: "Testnet only. Not audited.", arri: "shrugging" },
          ]}
        >
          Holds, wallets, fees and limits, in a few lines each.
        </PageHead>

        <section className="doc-section" id="faq" aria-labelledby="faq-title">
          <h2 id="faq-title" className="sr-only">
            Straight answers
          </h2>
          <Faq />
        </section>
      </div>
    </PageFlow>
  );
}
