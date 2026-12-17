"use client";

import { useId, type ReactNode } from "react";
import {
  Address,
  ChainProgress,
  HoldBar,
  chainBusy,
  chainButtonLabel,
  type ChainSigner,
} from "@/components/ui";
import { formatUsdc, type Amount, type HoldRecord } from "@/lib/arrha";
import { holdLimits, requestSentence, shortAddress } from "./wallet-copy";
import type { ChainState } from "./use-chain-action";

/**
 * The request a guest came for: merchant, a big amount, the cap and the end in plain words,
 * and the address the money would go to (audit W-01, W-02, W-13). Shown before sign-in (no
 * `children`) and, once signed in, as the approval sheet with its actions as `children`.
 */
export function RequestTerms({
  hold,
  onChain,
  children,
  after,
}: {
  hold: HoldRecord;
  onChain: boolean;
  children?: ReactNode;
  /** The wallet after approving: shown as a hold bar when the guest is signed in. */
  after?: { free: Amount; held: Amount } | null;
}) {
  const id = useId();
  const limits = holdLimits(hold, onChain);
  return (
    <section className="sheet" aria-labelledby={`${id}-title`} data-testid="wallet-request">
      <p className="sheet-from">{hold.merchantName}</p>
      <h2 className="sheet-title" id={`${id}-title`}>
        <span className="sr-only">{requestSentence(hold)} </span>
        <span aria-hidden="true">
          asks you to hold
          <span className="sheet-amount">
            {formatUsdc(hold.authorized)} <span className="sheet-unit">USDC</span>
          </span>
        </span>
      </h2>

      {after && (
        <HoldBar
          size="lg"
          free={after.free}
          held={after.held}
          legend={["free", "held"]}
          caption="Your wallet after you approve"
        />
      )}

      <dl className="sheet-terms">
        <div>
          <dt>They can take</dt>
          <dd>{limits.cap}</dd>
        </div>
        <div>
          <dt>Until</dt>
          <dd>{limits.until}</dd>
        </div>
        {hold.reference && (
          <div>
            <dt>Reference</dt>
            <dd>{hold.reference}</dd>
          </div>
        )}
        {onChain && (
          <div data-testid="pays-to">
            <dt>Pays to</dt>
            <dd>
              <details className="sheet-payee">
                <summary>
                  <code>{shortAddress(hold.merchant)}</code>
                  <span className="sheet-payee-toggle">Show full address</span>
                </summary>
                <Address value={hold.merchant} full />
              </details>
              <p className="sheet-unverified">
                The name comes from the link and is not verified. Check this address with the
                merchant.
              </p>
            </dd>
          </div>
        )}
      </dl>
      {children}
      <p className="fineprint sheet-note">{limits.note}</p>
    </section>
  );
}

/** Approve and decline, with the chain progress of the approval under them (W-08). */
export function SheetActions({
  chain,
  signer,
  mock,
  declining,
  onApprove,
  onDecline,
  shortfall,
}: {
  chain: ChainState;
  signer: ChainSigner;
  mock: boolean;
  declining: boolean;
  onApprove: () => void;
  onDecline: () => void;
  /** Free funds are below the amount: said before the guest tries. */
  shortfall: string | null;
}) {
  const busy = chainBusy(chain.step) || declining;
  return (
    <div className="sheet-actions">
      {shortfall && <p className="sheet-shortfall">{shortfall}</p>}
      <button className="btn btn-primary btn-block" onClick={onApprove} disabled={busy}>
        {chainButtonLabel(chain.step, "Approve hold", signer)}
      </button>
      <button className="btn btn-ghost btn-block" onClick={onDecline} disabled={busy}>
        {declining ? "Declining…" : "Decline"}
      </button>
      {signer === "passkey" && chain.step === "idle" && (
        <p className="sheet-hint">Face ID, Touch ID or your device PIN confirms it.</p>
      )}
      <ChainProgress
        step={chain.step === "confirmed" ? "idle" : chain.step}
        signer={signer}
        txHash={chain.txHash}
        {...(chain.failedAt !== undefined ? { failedAt: chain.failedAt } : {})}
        {...(chain.failure
          ? {
              error: chain.failure.error,
              moved: chain.failure.moved,
              cancelled: chain.failure.cancelled,
            }
          : {})}
        mock={mock}
      />
    </div>
  );
}
