import type { Metadata, Viewport } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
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
        <header className="topbar">
          <Link href="/" className="wordmark">
            Arrha
            <span className="wordmark-dot" aria-hidden="true">
              .
            </span>
          </Link>
          <nav aria-label="Personas">
            <Link href="/merchant">Merchant</Link>
            <Link href="/wallet">Guest wallet</Link>
          </nav>
          <span className="badge badge-net" title="Stellar testnet. No real funds.">
            Testnet
          </span>
        </header>
        <main className="page">{children}</main>
        <footer className="footer">Built on Stellar · Testnet only · No real funds</footer>
      </body>
    </html>
  );
}
