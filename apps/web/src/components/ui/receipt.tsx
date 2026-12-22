"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useT } from "@/lib/i18n/client";
import { useAnnounce } from "./live-region";
import { receiptText, type ReceiptInput } from "./receipt-model";
import { formatTime } from "./time";
import { ProofLink } from "./tx-link";

export interface ReceiptProps extends ReceiptInput {
  /** The confirmed transaction. Left out in mock mode. */
  txHash?: string | null;
  /** When it happened (ISO). Shown as a time. */
  at?: string;
  /** Mock backend: a Mock chip instead of a tx link. */
  mock?: boolean;
  /** Shows a dismiss button. Without it the receipt stays until replaced. */
  onDismiss?: () => void;
  /** Read the receipt out through the live region when it appears. Default true. */
  announce?: boolean;
}

const noSubscribe = () => () => undefined;

/**
 * A time in the reader's zone. The server does not know that zone, so the text is left out of
 * the HTML and filled in on the client; otherwise the two differ and React rebuilds the tree.
 */
function LocalTime({ at }: { at: string }) {
  const t = useT();
  const text = useSyncExternalStore(
    noSubscribe,
    () => formatTime(at, { t }),
    () => "",
  );
  return (
    <time dateTime={at} className="receipt-time">
      {text}
    </time>
  );
}

/**
 * The outcome of a money action, in place (audit C-02, C-03): what moved, what did not, and the
 * transaction. Use it after a `ChainProgress` reaches `confirmed`, in place of it.
 */
export function Receipt({
  txHash = null,
  at,
  mock = false,
  onDismiss,
  announce: speak = true,
  ...input
}: ReceiptProps) {
  const t = useT();
  const announce = useAnnounce();
  const { title, detail } = receiptText(input, t);

  useEffect(() => {
    if (speak) announce(`${title} ${detail}`);
  }, [announce, speak, title, detail]);

  return (
    <div className={`receipt receipt-${input.kind}`} data-testid="receipt">
      <span className="receipt-mark" aria-hidden="true" />
      <div className="receipt-body">
        <p className="receipt-title">{title}</p>
        <p className="receipt-detail">{detail}</p>
        <div className="receipt-foot">
          {mock ? (
            <span className="mock-note">{t("Offline demo")}</span>
          ) : txHash ? (
            <ProofLink hash={txHash} />
          ) : null}
          {at && <LocalTime at={at} />}
        </div>
      </div>
      {onDismiss && (
        <button type="button" className="icon-btn" onClick={onDismiss} aria-label={t("Dismiss")}>
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
            <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </button>
      )}
    </div>
  );
}
