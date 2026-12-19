import type { Metadata } from "next";
import { UseCases } from "@/components/landing/use-cases";
import { PageHead } from "@/components/site/page-head";
import { PageFlow } from "@/components/site/page-flow";
import "../../landing.css";

export const metadata: Metadata = {
  title: "Use cases: Arrha",
  description: "Where a hold fits: whenever the final amount is known only after the service.",
};

export default function UseCasesPage() {
  return (
    <PageFlow>
      <div className="doc doc-wide">
        <PageHead
          scene="choosing"
          eyebrow="Use cases"
          title="Whenever the bill comes after the service."
          beats={[
            {
              word: "Stay.",
              line: "A hotel holds 200, then takes the bill.",
              arri: "explaining",
              screen: "approve",
            },
            {
              word: "Charge.",
              line: "A charger holds the most a session could cost.",
              arri: "timekeeping",
              framing: "full",
            },
            {
              word: "Budget.",
              line: "An agent spends inside a limit you signed.",
              arri: "guarding",
              framing: "full",
            },
          ]}
        >
          With a hold, only what was used ever moves.
        </PageHead>

        <section className="doc-section" aria-labelledby="uses-title">
          <h2 id="uses-title" className="sr-only">
            Where it fits
          </h2>
          <UseCases />
        </section>
      </div>
    </PageFlow>
  );
}
