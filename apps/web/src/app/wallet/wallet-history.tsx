"use client";

import { TxLink } from "@/components/ui";
import type { HoldRecord, TransferRecord } from "@/lib/arrha";
import type { Live } from "@/lib/arrha/react";
import { historyRows, sendsNote, when } from "./wallet-copy";

/**
 * Hold events and the payer's own sends, with signed amounts and their transactions (W-10,
 * C-02). When the sends cannot be read the card says so; it never shows an empty list as if
 * nothing happened.
 */
export function WalletHistory({
  holds,
  transfers,
  mock,
}: {
  holds: HoldRecord[];
  transfers: Live<TransferRecord[] | null>;
  mock: boolean;
}) {
  const rows = historyRows(holds, transfers.value ?? []);
  const note = sendsNote(transfers, !mock);
  // Nothing to list and nothing wrong: no card (W-06). A failed read always shows.
  if (rows.length === 0 && !note?.problem) return null;
  return (
    <section className="card" aria-labelledby="history-title" data-testid="history">
      <header className="card-head">
        <h2 id="history-title">History</h2>
      </header>
      {rows.length > 0 && (
        <ul className="history">
          {rows.map((r) => (
            <li key={r.id} data-testid={r.id.startsWith("send-") ? "history-send" : undefined}>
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
      )}
      {note &&
        (note.problem ? (
          <p className="error" role="alert" data-testid="history-sends-error">
            {note.text}
          </p>
        ) : (
          <p className="fineprint">{note.text}</p>
        ))}
    </section>
  );
}
