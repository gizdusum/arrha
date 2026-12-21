"use client";

import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from "react";
import { Arri } from "@/components/arri/arri";
import { FlowSteps } from "@/components/flow-steps/flow-steps";
import {
  Address,
  ChainProgress,
  HoldBar,
  TestUsdcNote,
  chainBusy,
  chainButtonLabel,
  formatEnds,
  type ChainSigner,
} from "@/components/ui";
import { FxEstimate } from "@/components/fx-estimate";
import { formatMoney, formatUsdc, type Amount, type HoldRecord } from "@/lib/arrha";
import { useUnlockWords } from "@/lib/device/use-unlock-words";
import { holdLimits, requestSentence } from "./wallet-copy";
import type { ChainState } from "./use-chain-action";
import styles from "./wallet.module.css";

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
  titleRef,
}: {
  hold: HoldRecord;
  onChain: boolean;
  children?: ReactNode;
  /** Signed in: focus lands on the title after sign-in (audit A2-20). */
  titleRef?: Ref<HTMLHeadingElement>;
  /** The wallet after approving: shown as a hold bar when the guest is signed in. */
  after?: { free: Amount; held: Amount } | null;
}) {
  const id = useId();
  const limits = holdLimits(hold, onChain);
  return (
    <section className="sheet" aria-labelledby={`${id}-title`} data-testid="wallet-request">
      <FlowSteps current={1} className="sheet-steps" />
      <div className="sheet-from-row">
        <Arri state="greeting" size={48} />
        <p className="sheet-from">{hold.merchantName}</p>
      </div>
      <h2
        className={titleRef ? `sheet-title ${styles.focusTarget}` : "sheet-title"}
        id={`${id}-title`}
        ref={titleRef}
        tabIndex={titleRef ? -1 : undefined}
      >
        <span className="sr-only">{requestSentence(hold)} </span>
        <span aria-hidden="true">
          asks you to hold
          <span className="sheet-amount">
            {formatMoney(hold.authorized)} <TestUsdcNote className="sheet-unit" />
          </span>
        </span>
      </h2>
      <FxEstimate amount={hold.authorized} className="sheet-fx" />
      <p className="sheet-ends" data-testid="request-ends">
        {formatEnds(hold.expiresAt)}
      </p>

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
      </dl>
      {/* The exact USDC and the payee's address, folded so the sheet reads in plain words
          (beta UX phase 1); the unverified-name warning goes with the address. */}
      <details className="proof sheet-details" data-testid="request-details">
        <summary>Details</summary>
        <dl className="sheet-terms">
          <div>
            <dt>Exact amount</dt>
            <dd>
              {formatUsdc(hold.authorized)}{" "}
              {onChain ? "test USDC on Stellar testnet" : "USDC (offline demo)"}
            </dd>
          </div>
          {onChain && (
            <div data-testid="pays-to">
              <dt>Pays to</dt>
              <dd>
                <Address value={hold.merchant} full />
                <p className="sheet-unverified">
                  The name comes from the link and is not verified. Check this address with the
                  merchant.
                </p>
              </dd>
            </div>
          )}
        </dl>
      </details>
      {children}
      <p className="fineprint sheet-note">{limits.note}</p>
    </section>
  );
}

/**
 * Approve and decline, with the chain progress of the approval under them (W-08). On phones the
 * two buttons stick to the bottom of the screen (A2-22). A known shortfall disables Approve and
 * says the way out once (A2-23); Decline asks first (A2-29).
 */
export function SheetActions({
  chain,
  signer,
  mock,
  declining,
  merchantName,
  onApprove,
  onDecline,
  shortfall,
  topUp,
}: {
  chain: ChainState;
  signer: ChainSigner;
  mock: boolean;
  declining: boolean;
  merchantName: string;
  onApprove: () => void;
  onDecline: () => void;
  /** Free funds are below the amount: said before the guest tries, and Approve is off. */
  shortfall: string | null;
  /** The testnet faucet, the primary action while there is a shortfall. */
  topUp: { label: string; busy: boolean; done: boolean; run: () => void } | null;
}) {
  const id = useId();
  const unlock = useUnlockWords();
  const busy = chainBusy(chain.step) || declining;
  const [asking, setAsking] = useState(false);
  const declineRef = useRef<HTMLButtonElement>(null);
  const questionRef = useRef<HTMLParagraphElement>(null);
  const returnFocus = useRef(false);
  useEffect(() => {
    if (asking) questionRef.current?.focus();
    else if (returnFocus.current) {
      returnFocus.current = false;
      declineRef.current?.focus();
    }
  }, [asking]);
  const back = () => {
    returnFocus.current = true;
    setAsking(false);
  };
  // The refusal is already said in the shortfall box: the progress panel would say it twice.
  const failure = shortfall !== null && chain.step === "failed" ? null : chain.failure;

  // A fragment, not a wrapper: the action bar must be a direct child of the sheet, or
  // `position: sticky` could only move inside a wrapper as short as the bar itself.
  return (
    <>
      {shortfall && (
        <p className="sheet-shortfall" id={`${id}-short`} data-testid="sheet-shortfall">
          {shortfall}
        </p>
      )}
      <div className={styles.actionBar} data-testid="sheet-action-bar">
        {asking ? (
          <div
            className="confirm-action"
            role="group"
            aria-labelledby={`${id}-q`}
            data-testid="decline-confirm"
            onKeyDown={(e) => {
              if (e.key === "Escape" && !declining) {
                e.stopPropagation();
                back();
              }
            }}
          >
            <p id={`${id}-q`} className="confirm-action-question" ref={questionRef} tabIndex={-1}>
              Decline this request?
            </p>
            <p className="confirm-action-note">
              {merchantName} will need to send a new one. Nothing is held.
            </p>
            <div className="confirm-action-buttons">
              <button
                type="button"
                className="btn btn-primary"
                onClick={onDecline}
                disabled={declining}
              >
                {declining ? "Declining…" : "Decline request"}
              </button>
              <button type="button" className="btn btn-ghost" onClick={back} disabled={declining}>
                Back
              </button>
            </div>
          </div>
        ) : (
          <>
            {topUp ? (
              <button
                type="button"
                className="btn btn-primary btn-block"
                onClick={topUp.run}
                disabled={topUp.busy || topUp.done}
              >
                {topUp.label}
              </button>
            ) : (
              <button
                type="button"
                className={shortfall ? "btn btn-block" : "btn btn-primary btn-block"}
                onClick={onApprove}
                disabled={busy || shortfall !== null}
                aria-describedby={shortfall ? `${id}-short` : undefined}
              >
                {chainButtonLabel(chain.step, "Approve hold", signer, mock, unlock.short)}
              </button>
            )}
            <button
              type="button"
              ref={declineRef}
              className="btn btn-ghost btn-block"
              onClick={() => setAsking(true)}
              disabled={busy}
            >
              Decline
            </button>
          </>
        )}
      </div>
      {signer === "passkey" && chain.step === "idle" && !shortfall && (
        <p className="sheet-hint" data-testid="sheet-hint">
          {unlock.platform === "other"
            ? "Face ID, your fingerprint or your screen lock confirms it."
            : `Your ${unlock.long} confirms it.`}
        </p>
      )}
      <ChainProgress
        step={
          chain.step === "confirmed" || (chain.step === "failed" && !failure) ? "idle" : chain.step
        }
        signer={signer}
        txHash={chain.txHash}
        {...(chain.failedAt !== undefined ? { failedAt: chain.failedAt } : {})}
        {...(failure
          ? {
              error: failure.error,
              moved: failure.moved,
              cancelled: failure.cancelled,
            }
          : {})}
        mock={mock}
      />
    </>
  );
}
