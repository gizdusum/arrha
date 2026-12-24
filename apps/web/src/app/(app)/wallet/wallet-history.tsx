"use client";

import { ProofLink } from "@/components/ui";
import type { HoldRecord, TransferRecord } from "@/lib/arrha";
import type { Live } from "@/lib/arrha/react";
import { useT } from "@/lib/i18n/client";
import { historyGroups, sendsNote, when, type HistoryRow } from "./wallet-copy";
import styles from "./wallet.module.css";

/**
 * Hold events and the payer's own sends, with signed amounts and their transactions (W-10,
 * C-02). A hold's events sit together under the merchant and reference, oldest first. When the sends cannot be read the card says so; it never shows an empty list as if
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
  const t = useT();
  const groups = historyGroups(holds, transfers.value ?? [], t);
  const note = sendsNote(transfers, !mock, t);
  // Nothing to list and nothing wrong: no card (W-06). A failed read always shows.
  if (groups.length === 0 && !note?.problem) return null;
  return (
    <section className="card" aria-labelledby="history-title" data-testid="history">
      <header className="card-head">
        <h2 id="history-title">{t("History")}</h2>
      </header>
      {groups.length > 0 && (
        <ul className={styles.groups}>
          {groups.map((g) =>
            g.title === null ? (
              <li key={g.id} className={styles.group}>
                <ul className="history">
                  {g.rows.map((r) => (
                    <Row key={r.id} row={r} mock={mock} testId="history-send" />
                  ))}
                </ul>
              </li>
            ) : (
              <li key={g.id} className={styles.group} data-testid="history-hold">
                <div className={styles.groupHead}>
                  <h3 className={styles.groupTitle}>{g.title}</h3>
                  {g.detail && <p className={styles.groupDetail}>{g.detail}</p>}
                </div>
                <ul className={`history ${styles.groupRows}`}>
                  {g.rows.map((r) => (
                    <Row key={r.id} row={r} mock={mock} />
                  ))}
                </ul>
              </li>
            ),
          )}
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

function Row({ row, mock, testId }: { row: HistoryRow; mock: boolean; testId?: string }) {
  const t = useT();
  return (
    <li data-testid={testId}>
      {row.at === null ? (
        <span />
      ) : (
        <time className="muted small" dateTime={row.at}>
          {when(row.at, { t })}
        </time>
      )}
      <span className="history-text">
        {row.text}
        {!mock && row.txHash && <ProofLink hash={row.txHash} />}
      </span>
      <span className={`amount history-${row.tone}`}>{row.amount}</span>
    </li>
  );
}
