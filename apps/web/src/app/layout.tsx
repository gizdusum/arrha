import type { Metadata, Viewport } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { LiveRegionProvider } from "@/components/ui/live-region";
import { SiteNav } from "@/components/ui/site-nav";
import "./globals.css";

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
    <html lang="en">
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
              <SiteNav />
              <span className="badge badge-net" title="Stellar testnet. No real funds.">
                <span className="badge-net-text">Testnet</span>
              </span>
            </div>
          </header>
          <main className="page" id="main" tabIndex={-1}>
            {children}
          </main>
          <footer className="footer">
            <span>Built on Stellar</span>
            <span>Testnet only</span>
            <span>No real funds</span>
            <span>Testnet prototype. Not audited.</span>
          </footer>
        </LiveRegionProvider>
      </body>
    </html>
  );
}
