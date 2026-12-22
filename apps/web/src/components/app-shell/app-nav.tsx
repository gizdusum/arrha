"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useBetaGate, useBetaGuestOnly } from "@/components/beta/beta-gate";
import { useT } from "@/lib/i18n/client";
import { msg } from "@/lib/i18n/translate";
import { browserStores, clearDeskKey } from "@/lib/merchant/desk-key-store";

const LINKS = [
  { href: "/app", label: msg("Overview"), short: msg("Home##nav"), guest: false },
  { href: "/merchant", label: msg("Front desk"), short: msg("Desk##nav"), guest: false },
  { href: "/wallet", label: msg("Guest wallet"), short: msg("Guest##nav"), guest: true },
] as const;

/**
 * The app's sections. Marks the current one with `aria-current`. Short labels on phones keep
 * the bar on one row; the accessible name is always the full label (audit A2-01). A guest who
 * came by a request link holds only a guest pass: Home and Desk would send them to the code
 * door, so they see the wallet only (beta UX phase 1).
 */
export function AppNav() {
  const t = useT();
  const path = usePathname();
  const guestOnly = useBetaGuestOnly();
  const links = guestOnly ? LINKS.filter((l) => l.guest) : LINKS;
  return (
    <nav aria-label={t("Beta app")} className="site-nav app-nav">
      {links.map((l) => {
        const current = path === l.href || path.startsWith(`${l.href}/`);
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={current ? "page" : undefined}
            aria-label={t(l.label)}
          >
            <span className="nav-long">{t(l.label)}</span>
            <span className="nav-short" aria-hidden="true">
              {t(l.short)}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}

/**
 * The way out. With beta access in this browser it ends the pass (`POST /api/beta/lock`, the
 * server clears the cookie), forgets this tab's demo desk key and goes back to the public site,
 * so the next person at this browser starts a new demo desk. A build without a gate just
 * links back to the site.
 */
export function LeaveBeta() {
  const t = useT();
  const gate = useBetaGate();
  const [busy, setBusy] = useState(false);
  if (gate !== "unlocked") {
    return (
      <Link
        className="app-leave"
        href="/"
        aria-label={t("Back to the site")}
        data-testid="leave-beta"
      >
        <LeaveIcon />
        <span className="nav-long">{t("Back to the site")}</span>
      </Link>
    );
  }
  return (
    <button
      type="button"
      className="app-leave"
      data-testid="leave-beta"
      aria-label={t("Leave the beta")}
      disabled={busy}
      onClick={() => {
        setBusy(true);
        const { session, local } = browserStores();
        clearDeskKey(session, local);
        void fetch("/api/beta/lock", { method: "POST" })
          .catch(() => undefined)
          .finally(() => window.location.assign(new URL("/", window.location.href).href));
      }}
    >
      <LeaveIcon />
      <span className="nav-long">{t("Leave the beta")}</span>
    </button>
  );
}

/** A door with an arrow out: the way back to the public site. */
function LeaveIcon() {
  return (
    <svg className="app-leave-icon" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
      <path
        d="M8 3H4v14h4M12 6l4 4-4 4M16 10H8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
