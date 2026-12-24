"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { useDialogBack } from "@/components/ui/use-dialog-back";
import { useT } from "@/lib/i18n/client.tsx";
import { LangToggle } from "./lang-toggle";
import { PRIMARY_LINKS } from "./links";
import { MotionSwitch } from "./motion-switch";
import { ThemeToggle } from "./theme-toggle";
import { SocialLinks } from "./x-link";

function isCurrent(path: string, href: string) {
  return path === href || path.startsWith(`${href}/`);
}

/**
 * The public pages in the top bar: inline links on wide screens (`SiteLinks`), a "Menu" button
 * with a sheet on narrow ones (`SiteMenu`). The sheet is a modal <dialog>, so focus stays inside it, Escape closes it and the
 * page behind is inert; focus returns to the Menu button when it closes.
 */
export function SiteLinks() {
  const t = useT();
  const path = usePathname();
  return (
    <nav aria-label={t("Site")} className="site-links">
      {PRIMARY_LINKS.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          aria-current={isCurrent(path, l.href) ? "page" : undefined}
        >
          {t(l.label)}
        </Link>
      ))}
    </nav>
  );
}

/** The theme switch, the Menu button and its sheet: the right end of the top bar. */
export function SiteMenu() {
  const t = useT();
  const path = usePathname();
  const sheet = useRef<HTMLDialogElement>(null);

  useDialogBack(sheet);

  // A link inside the sheet navigates: close it on the new page. Only there: on the first page this
  // effect can run after an early tap on Menu, and would shut the sheet that tap just opened.
  const shownPath = useRef(path);
  useEffect(() => {
    if (shownPath.current === path) return;
    shownPath.current = path;
    sheet.current?.close();
  }, [path]);

  return (
    <>
      <SocialLinks t={t} className="social-bar" itemClassName="x-link-bar" />
      <LangToggle className="lang-toggle-bar" />
      <ThemeToggle className="theme-toggle-bar" />
      <button
        type="button"
        className="menu-button"
        aria-haspopup="dialog"
        data-testid="menu-button"
        // Before React runs, public/theme-init.js answers these two buttons.
        data-menu="open"
        onClick={() => {
          if (!sheet.current?.open) sheet.current?.showModal();
        }}
      >
        {t("Menu")}
      </button>
      <dialog
        ref={sheet}
        className="menu-sheet"
        aria-labelledby="menu-title"
        data-testid="menu-sheet"
        // An early tap has set `open` before React reads the page.
        suppressHydrationWarning
        onClick={(e) => {
          // A click on the backdrop (the dialog itself, outside its panel) closes it.
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        <div className="menu-panel">
          <div className="menu-head">
            <h2 id="menu-title" className="menu-title">
              {t("Menu")}
            </h2>
            <button
              type="button"
              className="btn btn-ghost menu-close"
              data-menu="close"
              onClick={() => sheet.current?.close()}
            >
              {t("Close")}
            </button>
          </div>
          <nav aria-label={t("Site pages")}>
            <ul className="menu-list">
              {/* Only where the bar has no room for it (chrome.css). */}
              <li className="menu-app">
                <Link href="/app" onClick={() => sheet.current?.close()}>
                  {t("Open the app")}
                </Link>
              </li>
              <li>
                <Link
                  href="/"
                  aria-current={path === "/" ? "page" : undefined}
                  onClick={() => sheet.current?.close()}
                >
                  {t("Home")}
                </Link>
              </li>
              {PRIMARY_LINKS.map((l) => (
                <li key={l.href}>
                  <Link
                    href={l.href}
                    aria-current={isCurrent(path, l.href) ? "page" : undefined}
                    onClick={() => sheet.current?.close()}
                  >
                    {t(l.label)}
                  </Link>
                </li>
              ))}
              <li>
                <Link href="/roadmap" onClick={() => sheet.current?.close()}>
                  {t("Roadmap")}
                </Link>
              </li>
            </ul>
          </nav>
          <div className="menu-theme">
            <span>{t("Theme")}</span>
            <ThemeToggle />
          </div>
          <div className="menu-theme">
            <span>{t("Motion")}</span>
            <MotionSwitch testId="menu-motion-switch" />
          </div>
          <div className="menu-theme">
            <span>{t("Follow")}</span>
            <SocialLinks t={t} className="social-menu" label />
          </div>
          <p className="menu-note">{t("Testnet prototype. Built on Stellar. Not audited.")}</p>
        </div>
      </dialog>
    </>
  );
}
