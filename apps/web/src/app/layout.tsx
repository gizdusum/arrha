import type { Metadata, Viewport } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { LiveRegionProvider } from "@/components/ui/live-region";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteLinks, SiteMenu } from "@/components/site/site-menu";
import { SiteNav } from "@/components/ui/site-nav";
import "./globals.css";
import "./chrome.css";

export const metadata: Metadata = {
  title: "Arrha: card-style holds for stablecoins",
  description:
    "Authorize now, capture later, in USDC. Card-style holds. Built on Stellar. Testnet only.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#050b12",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // theme-init.js sets data-theme on <html> before the first paint (no flash of the other
    // theme); React is told that attribute is not its own.
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Synchronous on purpose: it must run before the body paints. A file, so CSP allows it. */}
        {/* eslint-disable-next-line @next/next/no-sync-scripts */}
        <script src="/theme-init.js" />
      </head>
      <body>
        <LiveRegionProvider>
          <a href="#main" className="skip-link">
            Skip to content
          </a>
          <header className="topbar">
            <div className="topbar-inner">
              <Link href="/" className="wordmark">
                Arrha
                <span className="wordmark-dot" aria-hidden="true">
                  .
                </span>
              </Link>
              <SiteLinks />
              <SiteNav />
              <span className="badge badge-net" title="Stellar testnet. No real funds.">
                <span className="badge-net-text">Testnet</span>
              </span>
              <SiteMenu />
            </div>
          </header>
          <main className="page" id="main" tabIndex={-1}>
            {children}
          </main>
          <SiteFooter />
        </LiveRegionProvider>
      </body>
    </html>
  );
}
