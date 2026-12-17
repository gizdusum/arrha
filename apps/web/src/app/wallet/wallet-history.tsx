"use client";

import { TxLink } from "@/components/ui";
import type { HoldRecord } from "@/lib/arrha";
import { historyRows, when } from "./wallet-copy";

/** Hold events with signed amounts and their transactions (audit W-10, C-02). */
export function WalletHistory({ holds, mock }: { holds: HoldRecord[]; mock: boolean }) {
  const rows = historyRows(holds);
  if (rows.length === 0) return null;
  return (
    <section className="card" aria-labelledby="history-title">
      <header className="card-head">
        <h2 id="history-title">History</h2>
      </header>
      <ul className="history">
        {rows.map((r) => (
          <li key={r.id}>
            <time className="muted small" dateTime={r.at}>
              {when(r.at)}
            </time>
            <span className="history-text">
              {r.text}
              {!mock && r.txHash && <TxLink hash={r.txHash} />}
            </span>
            <span className={`amount history-${r.tone}`}>{r.amount}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
