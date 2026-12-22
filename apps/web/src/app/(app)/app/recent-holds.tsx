"use client";

import Link from "next/link";
import { Arri } from "@/components/arri/arri";
import { TestUsdcNote } from "@/components/ui/tx-link";
import { formatMoney } from "@/lib/arrha/amount";
import { useHoldList } from "@/lib/arrha/react";
import type { HoldRecord, HoldStatus } from "@/lib/arrha/types";
import { useT } from "@/lib/i18n/client";
import { intlTag } from "@/lib/i18n/locale";
import { msg, type T } from "@/lib/i18n/translate";

const LABEL: Record<HoldStatus, string> = {
  requested: msg("Waiting for the guest"),
  declined: msg("Declined"),
  cancelled: msg("Withdrawn"),
  active: msg("Held"),
  captured: msg("Charged"),
  released: msg("Released"),
  expired: msg("Expired"),
};

const SHOWN = 5;

function when(iso: string, t: T): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleString(intlTag(t.locale), {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
}

/** The amount that tells the hold's story: what was charged once closed, else what is held. */
function amountOf(h: HoldRecord): string {
  const value = h.captured > 0n ? h.captured : h.authorized;
  return formatMoney(value);
}

/**
 * The tester's recent holds: the requests this browser's desk made (the same list the desk
 * shows at once, before its chain scan). Empty: Arri peeks beside a short line.
 */
export function RecentHolds() {
  const t = useT();
  const list = useHoldList({});
  const holds = [...list.value]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, SHOWN);

  return (
    <section
      className="home-panel home-recent"
      aria-labelledby="recent-title"
      data-testid="recent-holds"
    >
      <div className="home-recent-head">
        <h2 id="recent-title">
          {t("Recent holds")} {holds.length > 0 ? <TestUsdcNote /> : null}
        </h2>
        {holds.length > 0 ? <Link href="/merchant">{t("All holds at the desk")}</Link> : null}
      </div>
      {!list.loaded ? (
        <p className="home-muted" data-state="loading">
          {t("Reading this browser's holds…")}
        </p>
      ) : holds.length === 0 ? (
        <div className="home-empty" data-state="empty">
          <Arri state="peek" size={64} />
          <div>
            <h3>{t("No holds yet")}</h3>
            <p className="home-muted">{t("Your first hotel hold will show up here.")}</p>
          </div>
        </div>
      ) : (
        <ul className="home-activity" data-state="ready">
          {holds.map((h) => (
            <li key={h.id}>
              <span className="home-activity-what">
                <strong>{h.merchantName || t("Hold##noun")}</strong>
                <small>
                  {h.reference ? `${h.reference} · ` : ""}
                  {when(h.createdAt, t)}
                </small>
              </span>
              <span className="home-activity-amount">{t.money(amountOf(h))}</span>
              <span className={`home-activity-state is-${h.status}`}>{t(LABEL[h.status])}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
