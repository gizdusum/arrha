import type { ReactNode } from "react";
import { SiteChrome } from "@/components/site/site-chrome";
import "../site.css";

/**
 * The landing and the public pages behind the footer. Adds the floating bar and smooth
 * scrolling (SiteChrome); the money screens (/wallet, /merchant) are outside this group and
 * stay still.
 */
export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <div className="site-page">
      <SiteChrome />
      {children}
    </div>
  );
}
