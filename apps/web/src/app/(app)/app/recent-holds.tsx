"use client";

import Link from "next/link";
import { Fener } from "@/components/fener/fener";
import { formatUsdc } from "@/lib/arrha/amount";
import { useHoldList } from "@/lib/arrha/react";
import type { HoldRecord, HoldStatus } from "@/lib/arrha/types";

const LABEL: Record<HoldStatus, string> = {
  requested: "Waiting for the guest",
  declined: "Declined",
  cancelled: "Withdrawn",
  active: "Held",
  captured: "Captured",
  released: "Released",
  expired: "Expired",
};

const SHOWN = 5;

function when(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
}

/** The amount that tells the hold's story: what was charged once closed, else what is held. */
function amountOf(h: HoldRecord): string {
  const value = h.captured > 0n ? h.captured : h.authorized;
  return `${formatUsdc(value)} USDC`;
}

/**
 * The tester's recent holds: the requests this browser's desk made (the same list the desk
 * shows at once, before its chain scan). Empty: Fener idles beside a short line.
 */
export function RecentHolds() {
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
        <h2 id="recent-title">Recent holds</h2>
        {holds.length > 0 ? <Link href="/merchant">All holds at the desk</Link> : null}
      </div>
      {!list.loaded ? (
        <p className="home-muted" data-state="loading">
          Reading this browser&apos;s holds…
        </p>
      ) : holds.length === 0 ? (
        <div className="home-empty" data-state="empty">
          <Fener state="idle" size={64} play />
          <div>
            <h3>No holds yet</h3>
            <p className="home-muted">Your first hotel hold will show up here.</p>
          </div>
        </div>
      ) : (
        <ul className="home-activity" data-state="ready">
          {holds.map((h) => (
            <li key={h.id}>
              <span className="home-activity-what">
                <strong>{h.merchantName || "Hold"}</strong>
                <small>
                  {h.reference ? `${h.reference} · ` : ""}
                  {when(h.createdAt)}
                </small>
              </span>
              <span className="home-activity-amount">{amountOf(h)}</span>
              <span className={`home-activity-state is-${h.status}`}>{LABEL[h.status]}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
