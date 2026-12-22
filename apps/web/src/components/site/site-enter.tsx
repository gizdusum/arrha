"use client";

import Link from "next/link";
import { useBetaGate } from "@/components/beta/beta-gate";
import { CtaArrow } from "@/components/beta/cta-arrow";
import { useT } from "@/lib/i18n/client.tsx";

/**
 * The public bar's one way inside: the door (`/beta`) while this browser has no access, the
 * beta home (`/app`) once it has, or when the build has no gate. Short label on phones; the
 * accessible name is always the full one.
 */
export function SiteEnter() {
  const t = useT();
  const gate = useBetaGate();
  const locked = gate === "locked";
  const label = t(locked ? "Enter the beta" : "Open the app");
  return (
    <nav aria-label={t("Beta")} className="site-nav site-enter">
      <Link
        href={locked ? "/beta" : "/app"}
        aria-label={label}
        data-testid="site-enter"
        className="enter-premium"
      >
        <span className="nav-long">{label}</span>
        <span className="nav-short" aria-hidden="true">
          {t(locked ? "Beta" : "App")}
        </span>
        <CtaArrow />
      </Link>
    </nav>
  );
}
