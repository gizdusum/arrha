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

/**
 * The transaction behind an outcome, folded under "Proof" so the main flow reads in plain words
 * (beta UX phase 1). Opening it shows the stellar.expert link for anyone who wants to check.
 */
export function ProofLink({ hash, pending = false }: { hash: string; pending?: boolean }) {
  return (
    <details className="proof" data-testid="proof">
      <summary>Proof</summary>
      <TxLink hash={hash} pending={pending} />
    </details>
  );
}

/**
 * The one quiet note beside an amount block: the "$" figures are test USDC on Stellar testnet,
 * never real dollars. One per block, not on every number.
 */
export function TestUsdcNote({ className }: { className?: string }) {
  return (
    <span className={className ? `test-usdc ${className}` : "test-usdc"} data-testid="test-usdc">
      test USDC
    </span>
  );
}
