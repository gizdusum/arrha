import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { LiveRegionProvider } from "@/components/ui/live-region";
import "./globals.css";
import "./chrome.css";
import "./brand.css";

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
          {/* Each world brings its own frame with a <main id="main">: the public site
              (SiteFrame), the door (/beta) and the beta app (AppShell). */}
          {children}
        </LiveRegionProvider>
      </body>
    </html>
  );
}
