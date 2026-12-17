import { shorten, txUrl } from "@/lib/testnet-proof";

/**
 * A transaction on stellar.expert (audit C-02). Shows "View tx" and the short hash; the accessible
 * name carries the full hash and whether it is still pending. Opens in a new tab.
 */
export function TxLink({ hash, pending = false }: { hash: string; pending?: boolean }) {
  return (
    <a
      className={pending ? "tx-link tx-link-pending" : "tx-link"}
      href={txUrl(hash)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${pending ? "Pending transaction" : "Transaction"} ${hash} on stellar.expert, opens in a new tab`}
      data-testid="tx-link"
    >
      <span>{pending ? "Pending tx" : "View tx"}</span>
      <code>{shorten(hash, 6, 4)}</code>
      <svg className="tx-link-icon" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
        <path d="M4.5 2.5h5v5M9.5 2.5 3 9" fill="none" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    </a>
  );
}
