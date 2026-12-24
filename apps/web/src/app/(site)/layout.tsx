import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ArriCompanion } from "@/components/arri/companion";
import { GhostLight } from "@/components/site/ghost-light";
import { SiteChrome } from "@/components/site/site-chrome";
import { SiteMotion } from "@/components/site/site-motion";
import { SiteFrame } from "@/components/site/site-frame";
import { display, displayExt } from "@/fonts/display";
import { getLocale } from "@/lib/i18n/server";
import "../site.css";

/**
 * One address per page for search engines, whatever its query says. A Turkish page (`?lang=tr`)
 * is an address of its own and names none; the sitemap says which two belong together.
 */
export async function generateMetadata(): Promise<Metadata> {
  return (await getLocale()) === "tr" ? {} : { alternates: { canonical: "./" } };
}

/**
 * The landing and the public pages behind the footer. Adds the floating bar and smooth
 * scrolling (SiteChrome); the money screens (/wallet, /merchant) are outside this group and
 * stay still.
 */
export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <SiteFrame>
      <div className={`site-page ${display.variable} ${displayExt.variable}`}>
        <SiteChrome />
        <SiteMotion />
        <GhostLight />
        {children}
        <ArriCompanion />
      </div>
    </SiteFrame>
  );
}
