import type { ReactNode } from "react";
import { ArriCompanion } from "@/components/arri/companion";
import { SiteChrome } from "@/components/site/site-chrome";
import { SiteFrame } from "@/components/site/site-frame";
import { display } from "@/fonts/display";
import "../site.css";

/**
 * The landing and the public pages behind the footer. Adds the floating bar and smooth
 * scrolling (SiteChrome); the money screens (/wallet, /merchant) are outside this group and
 * stay still.
 */
export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <SiteFrame>
      <div className={`site-page ${display.variable}`}>
        <SiteChrome />
        {children}
        <ArriCompanion />
      </div>
    </SiteFrame>
  );
}
