import type { Metadata } from "next";
import Link from "next/link";
import { BetaPanel } from "@/components/beta/beta-panel";
import "../landing.css";

export const metadata: Metadata = { title: "Arrha: join the beta", robots: { index: false } };

/**
 * The beta entry on its own page: src/proxy.ts sends anyone who opens the app without access
 * here, with `?next=` naming where they were going. The logic is in use-beta-unlock.ts.
 */
export default function BetaPage() {
  return (
    <div className="beta-page">
      <header className="beta-head">
        <p className="land-kicker">Closed beta on Stellar testnet</p>
        <h1>Join the Arrha beta.</h1>
        <p className="land-lede">
          Card-style holds for USDC: reserve now, charge only what was used. The beta uses test USDC
          with no value. Ask for a code, or enter the one you have to open the merchant desk.
        </p>
      </header>
      <BetaPanel codeFirst />
      <p className="beta-back">
        <Link href="/#how">How Arrha works</Link>
      </p>
    </div>
  );
}
