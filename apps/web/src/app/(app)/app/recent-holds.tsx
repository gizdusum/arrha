"use client";

import Link from "next/link";
import { Arri } from "@/components/arri/arri";
import { TestUsdcNote } from "@/components/ui/tx-link";
import { formatMoney } from "@/lib/arrha/amount";
import { chargedAndClosed } from "@/lib/arrha/hold-state";
import { useHoldList } from "@/lib/arrha/react";
import type { HoldRecord, HoldStatus } from "@/lib/arrha/types";
import { useT } from "@/lib/i18n/client";
import { intlTag } from "@/lib/i18n/locale";
import { msg, type T } from "@/lib/i18n/translate";
import { requestOver } from "../wallet/current-state";
import { useClockPast } from "../wallet/use-clock-past";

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

/** What is still held while the hold is open, else what was asked; the state says what was charged. */
function amountOf(h: HoldRecord): string {
  return formatMoney(h.status === "active" ? h.authorized - h.captured : h.authorized);
}

/**
 * "Charged $140" once a charged hold has ended, however the rest went back; else its state. A
 * request nobody answered in time stays "requested" on testnet, so its end is checked here.
 */
function stateOf(h: HoldRecord, now: number, t: T): { text: string; tone: HoldStatus } {
  if (chargedAndClosed(h)) {
    return { text: t("Charged {amount}", { amount: formatMoney(h.captured) }), tone: "captured" };
  }
  const status = requestOver(h, now) ? "expired" : h.status;
  return { text: t(LABEL[status]), tone: status };
}

/**
 * The tester's recent holds: the newest requests this browser knows, with what the chain says of
 * them now (the guest may have approved on another phone). Empty: Arri peeks beside a short line.
 */
export function RecentHolds() {
  const t = useT();
  const list = useHoldList({ recent: SHOWN });
  const holds = list.value;
  const now = useClockPast(holds.map((h) => h.expiresAt));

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
      {!list.loaded || (list.error !== null && holds.length === 0) ? (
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
              <span className={`home-activity-state is-${stateOf(h, now, t).tone}`}>
                {stateOf(h, now, t).text}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
