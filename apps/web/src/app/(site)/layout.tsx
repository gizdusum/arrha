import localFont from "next/font/local";
import type { ReactNode } from "react";
import { SiteChrome } from "@/components/site/site-chrome";
import "../site.css";

/**
 * Manrope, self-hosted (OFL, src/fonts/manrope): display headings on the public site only. The
 * money screens keep the system sans. next/font preloads it and sizes the fallback to match, so
 * the swap does not move the page.
 */
const display = localFont({
  src: "../../fonts/manrope/manrope-latin-wght-normal.woff2",
  weight: "200 800",
  display: "swap",
  variable: "--arrha-display-local",
  fallback: ["ui-sans-serif", "system-ui", "sans-serif"],
});

/**
 * The landing and the public pages behind the footer. Adds the floating bar and smooth
 * scrolling (SiteChrome); the money screens (/wallet, /merchant) are outside this group and
 * stay still.
 */
export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <div className={`site-page ${display.variable}`}>
      <SiteChrome />
      {children}
    </div>
  );
}
