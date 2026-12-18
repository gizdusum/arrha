import type { Metadata } from "next";
import Link from "next/link";
import { River } from "@/components/river";

export const metadata: Metadata = {
  title: "Arrha: page not found",
};

/**
 * The 404 in the Bosphorus night style (audit A2-03): a mistyped or stale link is a likely judge
 * path, so it says what happened and offers the two ways into the product.
 */
export default function NotFound() {
  return (
    <div className="lost" data-testid="not-found">
      <River avoid=".lost-copy" />
      <div className="lost-copy">
        <p className="lost-kicker">404, page not found</p>
        <h1>This page does not exist.</h1>
        <p className="lost-lede">
          The link may be mistyped or out of date. Nothing was held or charged.
        </p>
        <div className="land-cta">
          <Link href="/merchant" className="btn btn-primary land-cta-btn">
            Open the merchant console
          </Link>
          <Link href="/wallet" className="btn land-cta-btn">
            Open the guest wallet
          </Link>
        </div>
        <p className="lost-home">
          <Link href="/">Back to the home page</Link>
        </p>
      </div>
    </div>
  );
}
