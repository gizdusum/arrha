import type { Metadata } from "next";
import { UseCases } from "@/components/landing/use-cases";
import { PageHead } from "@/components/site/page-head";
import { PageFlow } from "@/components/site/page-flow";
import { getT } from "@/lib/i18n/server";
import "../../landing.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Use cases: Arrha"),
    description: t("Where a hold fits: whenever the final amount is known only after the service."),
  };
}

export default async function UseCasesPage() {
  const t = await getT();
  return (
    <PageFlow>
      <div className="doc doc-wide">
        <PageHead
          scene="choosing"
          eyebrow={t("Use cases")}
          title={t("Whenever the bill comes after the service.")}
          beats={[
            {
              word: t("Stay."),
              line: t("A hotel holds 200, then takes the bill."),
              arri: "explaining",
              screen: "approve",
            },
            {
              word: t("Charge.##electric car"),
              line: t("A charger holds the most a session could cost."),
              arri: "timekeeping",
              framing: "full",
            },
            {
              word: t("Budget."),
              line: t("An agent spends inside a limit you signed."),
              arri: "guarding",
              framing: "full",
            },
          ]}
        >
          {t("With a hold, only what was used ever moves.")}
        </PageHead>

        <section className="doc-section" aria-labelledby="uses-title">
          <h2 id="uses-title" className="sr-only">
            {t("Where it fits")}
          </h2>
          <UseCases />
        </section>
      </div>
    </PageFlow>
  );
}
