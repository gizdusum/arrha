import type { ReactNode } from "react";
import { Wordmark } from "@/components/brand/mark";
import { SiteEnter } from "./site-enter";
import { SiteBackdrop } from "./site-backdrop";
import { SiteFooter } from "./site-footer";
import { SitePause } from "./motion-switch";
import { SiteLinks, SiteMenu } from "./site-menu";

/**
 * The public world's frame (design v4, "Two worlds"): the top bar with the site links, the way
 * into the beta, the testnet badge and the menu, then the page, then the rich footer. The beta
 * app has its own shell (components/app-shell) and the door its own mast.
 */
export function SiteFrame({ children }: { children: ReactNode }) {
  return (
    <>
      <SiteBackdrop />
      <header className="topbar">
        <div className="topbar-inner">
          <Wordmark />
          <SiteLinks />
          <SiteEnter />
          <span className="badge badge-net" title="Stellar testnet. No real funds.">
            <span className="badge-net-text">Testnet</span>
          </span>
          <SiteMenu />
        </div>
      </header>
      <SitePause />
      <main className="page" id="main" tabIndex={-1}>
        {children}
      </main>
      <SiteFooter />
    </>
  );
}
