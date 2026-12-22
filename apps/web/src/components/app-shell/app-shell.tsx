import type { ReactNode } from "react";
import { ArriWorkGhost } from "@/components/arri/arri-work-ghost";
import { Wordmark } from "@/components/brand/mark";
import { MotionToggle } from "@/components/motion-toggle";
import { LangToggle } from "@/components/site/lang-toggle";
import { ThemeToggle } from "@/components/site/theme-toggle";
import { getT } from "@/lib/i18n/server";
import { AppMore } from "./app-more";
import { AppNav, LeaveBeta } from "./app-nav";

/**
 * The beta app's shell (design v4, "Two worlds"), shared by the beta home (/app), the front
 * desk (/merchant) and the guest wallet (/wallet): its own navigation, the beta badge, the
 * testnet note and the way out of the beta. A product frame, not the marketing site: no site
 * links, no rich footer, no smooth scrolling. A top bar on phones and tablets, a side rail on
 * wide screens.
 */
export async function AppShell({ children }: { children: ReactNode }) {
  const t = await getT();
  return (
    <div className="app-world">
      <header className="topbar app-bar">
        <div className="topbar-inner app-bar-inner">
          <Wordmark href="/app" />
          <span className="app-chip" title={t("Closed beta on Stellar testnet")}>
            Beta
          </span>
          <AppNav />
          <span className="badge badge-net" title={t("Stellar testnet. No real funds.")}>
            <span className="badge-net-text">Testnet</span>
          </span>
          <LangToggle className="app-lang" />
          <ThemeToggle className="app-theme" />
          <span className="app-leave-wide">
            <LeaveBeta />
          </span>
          {/* Phones (beta UX phase 2): the mark, a small testnet chip and one "More" menu. */}
          <span className="app-more-wrap">
            <AppMore />
          </span>
        </div>
      </header>
      <main className="page app-page" id="main" tabIndex={-1}>
        {children}
      </main>
      <footer className="app-foot" data-testid="app-foot">
        <p>
          {t("Testnet prototype. Built on Stellar. Not audited. Test USDC only, no real funds.")}
        </p>
        {/* WCAG 2.2.2: the landing's shared control (html[data-landing-motion]) pauses Arri's
            loops in the beta, which also stop by themselves after three cycles. */}
        <p className="app-foot-tools">
          <MotionToggle />
        </p>
      </footer>
      {/* Arri keeps the visitor company while an action is with the network. */}
      <ArriWorkGhost />
    </div>
  );
}
