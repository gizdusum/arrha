import type { Metadata } from "next";
import { Suspense } from "react";
import { BetaForm } from "./beta-form";

export const metadata: Metadata = { title: "Arrha: beta access", robots: { index: false } };

/** The beta gate's code page (src/proxy.ts sends locked visitors here). */
export default function BetaPage() {
  return (
    <div className="stack narrow">
      <div className="page-head">
        <div>
          <p className="page-kicker">Closed beta</p>
          <h1>Beta access</h1>
        </div>
      </div>
      <Suspense>
        <BetaForm />
      </Suspense>
    </div>
  );
}
