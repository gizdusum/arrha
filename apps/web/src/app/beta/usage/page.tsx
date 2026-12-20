import type { Metadata } from "next";
import { UsageReader } from "./usage-reader";
import "./usage.css";

export const metadata: Metadata = { title: "Arrha: beta usage", robots: { index: false } };

/**
 * The owner's beta usage view: not linked from anywhere, and it shows nothing until the admin
 * secret (`ARRHA_BETA_ADMIN_SECRET`, not a beta code) is entered. The counts come from
 * `POST /api/beta/usage`; the page itself holds no data.
 */
export default function BetaUsagePage() {
  return (
    <main className="usage-page" id="main">
      <h1>Beta usage</h1>
      <p className="usage-note">Counts per beta code label. No addresses or people are recorded.</p>
      <UsageReader />
    </main>
  );
}
