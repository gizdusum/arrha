import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { LiveRegionProvider } from "@/components/ui/live-region";
import { I18nProvider } from "@/lib/i18n/client";
import { getLocale, getT } from "@/lib/i18n/server";
import { TR } from "@/lib/i18n/tr";
import { SITE_URL } from "@/lib/site";
import { SITE_DESCRIPTION } from "@/lib/slogan";
import "./globals.css";
import "./chrome.css";
import "./brand.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Arrha - Secure the promise, not the money."),
    description: t(SITE_DESCRIPTION),
    metadataBase: new URL(SITE_URL),
    // The link preview; each page's own title and description are filled in by Next.
    openGraph: {
      type: "website",
      siteName: "Arrha",
      locale: t.locale === "tr" ? "tr_TR" : "en_US",
      images: [{ url: "/emblem/preview.jpg", width: 1200, height: 630, alt: "Arrha" }],
    },
    twitter: { card: "summary_large_image", site: "@arrhaapp" },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0a0a0a",
  colorScheme: "dark",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Every page renders per request, for the proxy's per-request CSP nonce (lib/csp.ts): Next
  // puts it on its inline scripts while rendering, and a page built ahead of time would carry
  // none, so the policy would block its bootstrap and it could not hydrate.
  await connection();
  const locale = await getLocale();
  const t = await getT();
  return (
    // theme-init.js sets data-theme on <html> before the first paint (no flash of the other
    // theme); React is told that attribute is not its own.
    <html lang={locale} suppressHydrationWarning>
      <head>
        {/* Synchronous on purpose: it must run before the body paints. A file from the site,
            so script-src 'self' allows it without the nonce. */}
        {/* eslint-disable-next-line @next/next/no-sync-scripts */}
        <script src="/theme-init.js" />
      </head>
      <body>
        <I18nProvider locale={locale} dictionary={locale === "tr" ? TR : null}>
          <LiveRegionProvider>
            <a href="#main" className="skip-link">
              {t("Skip to content")}
            </a>
            {/* Each world brings its own frame with a <main id="main">: the public site
              (SiteFrame), the door (/beta) and the beta app (AppShell). */}
            {children}
          </LiveRegionProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
