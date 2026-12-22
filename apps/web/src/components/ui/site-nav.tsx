"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useT } from "@/lib/i18n/client.tsx";
import { msg } from "@/lib/i18n/translate.ts";

const LINKS = [
  { href: "/merchant", label: msg("Merchant"), short: msg("Merchant") },
  { href: "/wallet", label: msg("Guest wallet"), short: msg("Guest") },
] as const;

/**
 * The persona switch in the top bar (audit G-02, G-03). Marks the current page with
 * `aria-current` and an amber underline. On narrow screens it shows short labels so the bar stays
 * on one row. The accessible name is always the full label, set on the link itself, so it holds
 * whichever label CSS shows (audit A2-01: "Merchant" had no name on phones).
 */
export function SiteNav() {
  const t = useT();
  const path = usePathname();
  return (
    <nav aria-label={t("Personas")} className="site-nav">
      {LINKS.map((l) => {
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
