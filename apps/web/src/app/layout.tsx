import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { LiveRegionProvider } from "@/components/ui/live-region";
import { SITE_DESCRIPTION } from "@/lib/slogan";
import "./globals.css";
import "./chrome.css";
import "./brand.css";

export const metadata: Metadata = {
  title: "Arrha - Pay the real amount.",
  description: SITE_DESCRIPTION,
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#050b12",
  colorScheme: "dark",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Every page renders per request, for the proxy's per-request CSP nonce (lib/csp.ts): Next
  // puts it on its inline scripts while rendering, and a page built ahead of time would carry
  // none, so the policy would block its bootstrap and it could not hydrate.
  await connection();
  return (
    // theme-init.js sets data-theme on <html> before the first paint (no flash of the other
    // theme); React is told that attribute is not its own.
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Synchronous on purpose: it must run before the body paints. A file from the site,
            so script-src 'self' allows it without the nonce. */}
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
