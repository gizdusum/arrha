"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { useBetaGuestOnly } from "@/components/beta/beta-gate";
import { ThemeToggle } from "@/components/site/theme-toggle";
import { useDialogBack } from "@/components/ui/use-dialog-back";
import { useT } from "@/lib/i18n/client";
import { msg } from "@/lib/i18n/translate";
import { LeaveBeta } from "./app-nav";

const ROWS = [
  {
    href: "/app",
    label: msg("Overview"),
    note: msg("Start here: what a hold is, in four steps"),
    guest: false,
  },
  {
    href: "/merchant",
    label: msg("Front desk"),
    note: msg("Ask for a hold, then charge the final amount"),
    guest: false,
  },
  {
    href: "/wallet",
    label: msg("Guest wallet"),
    note: msg("Approve holds and see your balance"),
    guest: true,
  },
] as const;

/**
 * The phone header's one menu (beta UX phase 2): the app's sections, the theme and the way out
 * of the beta, in a bottom sheet, so the bar itself holds only the mark, a small testnet chip
 * and "More". A modal dialog: focus moves in, Escape and the scrim close it, focus returns.
 * Its content renders only while open, so nothing in it doubles the wide-screen controls.
 */
export function AppMore() {
  const t = useT();
  const id = useId();
  const path = usePathname();
  const guestOnly = useBetaGuestOnly();
  const rows = guestOnly ? ROWS.filter((r) => r.guest) : ROWS;
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) {
      d.close();
      trigger.current?.focus();
    }
  }, [open]);

  useDialogBack(ref);

  // A route change (a row was followed) closes the menu.
  const [seenPath, setSeenPath] = useState(path);
  if (seenPath !== path) {
    setSeenPath(path);
    setOpen(false);
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="app-more-btn"
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="app-more"
        onClick={() => setOpen(true)}
      >
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
          <circle cx="4.5" cy="10" r="1.6" fill="currentColor" />
          <circle cx="10" cy="10" r="1.6" fill="currentColor" />
          <circle cx="15.5" cy="10" r="1.6" fill="currentColor" />
        </svg>
        <span className="app-more-word">{t("More")}</span>
      </button>
      <dialog
        ref={ref}
        className="app-more-sheet"
        aria-labelledby={`${id}-t`}
        onCancel={(e) => {
          e.preventDefault();
          setOpen(false);
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) setOpen(false);
        }}
      >
        {open && (
          <div className="app-more-body">
            <span className="app-more-grabber" aria-hidden="true" />
            <div className="app-more-head">
              <h2 id={`${id}-t`}>{t("More")}</h2>
              <button
                type="button"
                className="app-more-close"
                aria-label={t("Close")}
                onClick={() => setOpen(false)}
              >
                <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
                  <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" strokeWidth="1.5" />
                </svg>
              </button>
            </div>
            <nav aria-label={t("Beta app")}>
              <ul className="app-more-list">
                {rows.map((r) => {
                  const current = path === r.href || path.startsWith(`${r.href}/`);
                  return (
                    <li key={r.href}>
                      <Link
                        href={r.href}
                        aria-current={current ? "page" : undefined}
                        aria-label={t(r.label)}
                        aria-describedby={`${id}-${r.href.slice(1)}`}
                        onClick={() => setOpen(false)}
                      >
                        <span>
                          <b>{t(r.label)}</b>
                          <small id={`${id}-${r.href.slice(1)}`}>{t(r.note)}</small>
                        </span>
                        <svg
                          className="app-more-chev"
                          viewBox="0 0 16 16"
                          width="16"
                          height="16"
                          aria-hidden="true"
                        >
                          <path
                            d="M6 3l5 5-5 5"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.6"
                            strokeLinecap="round"
                          />
                        </svg>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
            <div className="app-more-tools">
              <ThemeToggle />
              <LeaveBeta />
            </div>
            <p className="app-more-note">
              {t("Stellar testnet. Test USDC only, no real money. Built on Stellar.")}
            </p>
          </div>
        )}
      </dialog>
    </>
  );
}
