"use client";

import Link from "next/link";
import { useT } from "@/lib/i18n/client";
import { useBetaGate } from "./beta-gate";
import { CtaArrow } from "./cta-arrow";

/**
 * The landing's way into the app. With the beta gate on it leads to the door (`/beta`); with
 * the gate off or this browser unlocked it opens the beta home (`/app`).
 */
export function BetaCta({
  className = "btn btn-primary land-cta-btn cta-premium",
  entry = "/beta",
}: {
  className?: string;
  /** Where the locked state leads: the door by default. */
  entry?: string;
}) {
  const t = useT();
  const gate = useBetaGate();
  const locked = gate === "locked";
  return (
    <Link
      href={locked ? entry : "/app"}
      className={className}
      data-testid="beta-cta"
      data-gate={gate}
    >
      <span className="cta-label">{locked ? t("Join the beta") : t("Open the app")}</span>
      <CtaArrow />
    </Link>
  );
}

/**
 * The second button keeps its place whatever the gate says, so nothing shifts when the status
 * arrives: "See how it works" while locked, the guest wallet once the app can be opened.
 */
export function SecondaryCta({
  className = "btn land-cta-btn",
  how = "/how-it-works",
}: {
  className?: string;
  /** Where "See how it works" leads while locked. */
  how?: string;
}) {
  const t = useT();
  const gate = useBetaGate();
  return gate === "locked" ? (
    <Link href={how} className={className} data-testid="secondary-cta">
      {t("See how it works")}
    </Link>
  ) : (
    <Link href="/wallet" className={className} data-testid="secondary-cta">
      {t("Open the guest wallet")}
    </Link>
  );
}
