"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { LangToggle } from "./lang-toggle";
import { PRIMARY_LINKS } from "./links";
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
  const path = usePathname();
  return (
    <nav aria-label="Site" className="site-links">
      {PRIMARY_LINKS.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          aria-current={isCurrent(path, l.href) ? "page" : undefined}
        >
          {l.label}
        </Link>
      ))}
    </nav>
  );
}

/** The theme switch, the Menu button and its sheet: the right end of the top bar. */
export function SiteMenu() {
  const path = usePathname();
  const sheet = useRef<HTMLDialogElement>(null);

  // A link inside the sheet navigates: close it on the new page.
  useEffect(() => {
    sheet.current?.close();
  }, [path]);

  return (
    <>
      <SocialLinks className="social-bar" itemClassName="x-link-bar" />
      <LangToggle className="lang-toggle-bar" />
      <ThemeToggle className="theme-toggle-bar" />
      <button
        type="button"
        className="menu-button"
        aria-haspopup="dialog"
        data-testid="menu-button"
        onClick={() => sheet.current?.showModal()}
      >
        Menu
      </button>
      <dialog
        ref={sheet}
        className="menu-sheet"
        aria-labelledby="menu-title"
        data-testid="menu-sheet"
        onClick={(e) => {
          // A click on the backdrop (the dialog itself, outside its panel) closes it.
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        <div className="menu-panel">
          <div className="menu-head">
            <h2 id="menu-title" className="menu-title">
              Menu
            </h2>
            <button
              type="button"
              className="btn btn-ghost menu-close"
              onClick={() => sheet.current?.close()}
            >
              Close
            </button>
          </div>
          <nav aria-label="Site pages">
            <ul className="menu-list">
              <li>
                <Link
                  href="/"
                  aria-current={path === "/" ? "page" : undefined}
                  onClick={() => sheet.current?.close()}
                >
                  Home
                </Link>
              </li>
              {PRIMARY_LINKS.map((l) => (
                <li key={l.href}>
                  <Link
                    href={l.href}
                    aria-current={isCurrent(path, l.href) ? "page" : undefined}
                    onClick={() => sheet.current?.close()}
                  >
                    {l.label}
                  </Link>
                </li>
              ))}
              <li>
                <Link href="/roadmap" onClick={() => sheet.current?.close()}>
                  Roadmap
                </Link>
              </li>
            </ul>
          </nav>
          <div className="menu-theme">
            <span>Theme</span>
            <ThemeToggle />
          </div>
          <div className="menu-theme">
            <span>Follow</span>
            <SocialLinks className="social-menu" label />
          </div>
          <p className="menu-note">Testnet prototype. Built on Stellar. Not audited.</p>
        </div>
      </dialog>
    </>
  );
}
