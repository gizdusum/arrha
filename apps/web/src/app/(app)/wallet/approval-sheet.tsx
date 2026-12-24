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
import { useDialogBack } from "@/components/ui/use-dialog-back";
import { FxEstimate } from "@/components/fx-estimate";
import { formatMoney, formatUsdc, type Amount, type HoldRecord } from "@/lib/arrha";
import type { DevicePlatform, UnlockGlyph } from "@/lib/device/unlock-words";
import { useUnlockWords } from "@/lib/device/use-unlock-words";
import { LOST_ANSWER, WAIT_LINE } from "@/lib/arrha/sent";
import { useT } from "@/lib/i18n/client";
import { rich } from "@/lib/i18n/rich";
import { msg } from "@/lib/i18n/translate";
import { Reassure } from "./hold-story";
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
  const t = useT();
  const id = useId();
  const limits = holdLimits(hold, onChain, undefined, t);
  return (
    <section className="sheet" aria-labelledby={`${id}-title`} data-testid="wallet-request">
      <FlowSteps current={1} className="sheet-steps" />
      <div className="sheet-from-row">
        <Arri state="greeting" size={48} />
        <div>
          <p className="sheet-from">{hold.merchantName}</p>
          <NameNotice />
        </div>
      </div>
      <h2
        className={titleRef ? `sheet-title ${styles.focusTarget}` : "sheet-title"}
        id={`${id}-title`}
        ref={titleRef}
        tabIndex={titleRef ? -1 : undefined}
      >
        <span className="sr-only">{requestSentence(hold, undefined, t)} </span>
        <span aria-hidden="true">
          {rich(
            t,
            "asks you to hold<amount>{amount}</amount>",
            {
              amount: (c) => (
                <span className="sheet-amount">
                  {c} <TestUsdcNote className="sheet-unit" />
                </span>
              ),
            },
            { amount: t.money(formatMoney(hold.authorized)) },
          )}
        </span>
      </h2>
      <FxEstimate amount={hold.authorized} className="sheet-fx" />
      <p className="sheet-ends" data-testid="request-ends">
        {formatEnds(hold.expiresAt, { t })}
      </p>

      {after && (
        <HoldBar
          size="lg"
          free={after.free}
          held={after.held}
          legend={["free", "held"]}
          caption={t("Your wallet after you approve")}
        />
      )}

      <dl className="sheet-terms">
        <div>
          <dt>{t("They can take")}</dt>
          <dd>{limits.cap}</dd>
        </div>
        <div>
          <dt>{t("Until")}</dt>
          <dd>{limits.until}</dd>
        </div>
        {hold.reference && (
          <div>
            <dt>{t("Reference")}</dt>
            <dd>{hold.reference}</dd>
          </div>
        )}
      </dl>
      {/* The exact USDC and the payee's address, folded so the sheet reads in plain words
          (beta UX phase 1); the unverified-name warning goes with the address. */}
      <details className="proof sheet-details" data-testid="request-details">
        <summary>{t("Details")}</summary>
        <dl className="sheet-terms">
          <div>
            <dt>{t("Exact amount")}</dt>
            <dd>
              {t(
                onChain ? "{amount} test USDC on Stellar testnet" : "{amount} USDC (offline demo)",
                {
                  amount: t.number(formatUsdc(hold.authorized)),
                },
              )}
            </dd>
          </div>
          {onChain && (
            <div data-testid="pays-to">
              <dt>{t("Pays to")}</dt>
              <dd>
                <Address value={hold.merchant} full />
                <p className="sheet-unverified">
                  {t(
                    "The name comes from the link and is not verified. Check this address with the merchant.",
                  )}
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
 * Said beside every requester's name, without opening "Details" (beta tester, 23 Dec). Always
 * true: whoever makes a request types its name, and nothing in Arrha checks it. A link edited
 * after it was opened still shows the first name, because this browser keeps the request it
 * saw first (`addRequest`, local-store.ts); that is memory, not a check.
 */
function NameNotice() {
  const t = useT();
  return (
    <p className="name-notice" data-testid="name-notice">
      {t("Name not verified")}
    </p>
  );
}

/** "HG" for Hotel Galata: the merchant's initials, a stand-in for a logo it never sent. */
export function initials(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .split(/\s+/)
    .filter((w) => w !== "");
  return ((words[0]?.[0] ?? "") + (words[1]?.[0] ?? "")).toUpperCase() || "?";
}

function MerchantChip({ name }: { name: string }) {
  return (
    <span className="gw-chip" aria-hidden="true">
      {initials(name)}
    </span>
  );
}

/** The exact USDC and the payee's address, folded so the request reads in plain words. */
function RequestDetails({ hold, onChain }: { hold: HoldRecord; onChain: boolean }) {
  const t = useT();
  const limits = holdLimits(hold, onChain, undefined, t);
  return (
    <details className="proof gw-details" data-testid="request-details">
      <summary>{t("Details")}</summary>
      <dl className="sheet-terms">
        <div>
          <dt>{t("Exact amount")}</dt>
          <dd>
            {t(onChain ? "{amount} test USDC on Stellar testnet" : "{amount} USDC (offline demo)", {
              amount: t.number(formatUsdc(hold.authorized)),
            })}
          </dd>
        </div>
        {onChain && (
          <div data-testid="pays-to">
            <dt>{t("Pays to")}</dt>
            <dd>
              <Address value={hold.merchant} full />
              <p className="sheet-unverified">
                {t(
                  "The name comes from the link and is not verified. Check this address with the merchant.",
                )}
              </p>
            </dd>
          </div>
        )}
      </dl>
      <p className="fineprint">{limits.note}</p>
    </details>
  );
}

/**
 * The request a guest came for (beta UX phase 2): who asks, "up to" how much and until when, in
 * one card, before and after sign-in. Signed in, its actions open the approval sheet.
 */
export function RequestCard({
  hold,
  onChain,
  titleRef,
  children,
}: {
  hold: HoldRecord;
  onChain: boolean;
  /** Signed in: focus lands on the title after sign-in (audit A2-20). */
  titleRef?: Ref<HTMLHeadingElement>;
  children?: ReactNode;
}) {
  const t = useT();
  const id = useId();
  return (
    <section className="gw-request" aria-labelledby={`${id}-title`} data-testid="wallet-request">
      <div className="gw-request-card">
        <div className="gw-from">
          <MerchantChip name={hold.merchantName} />
          <div>
            <p className="gw-from-name">{hold.merchantName}</p>
            <p className="gw-from-sub">
              {hold.reference && <>{hold.reference} · </>}
              <span data-testid="request-ends">{formatEnds(hold.expiresAt, { t })}</span>
            </p>
            <NameNotice />
          </div>
        </div>
        <h2
          className={titleRef ? `gw-ask ${styles.focusTarget}` : "gw-ask"}
          id={`${id}-title`}
          ref={titleRef}
          tabIndex={titleRef ? -1 : undefined}
        >
          <span className="sr-only">{requestSentence(hold, undefined, t)} </span>
          <span aria-hidden="true">
            {rich(
              t,
              "Asks you to hold up to <amount>{amount}</amount>",
              {
                amount: (c) => (
                  <>
                    <span className="gw-ask-amount">{c}</span> <TestUsdcNote className="gw-unit" />
                  </>
                ),
              },
              { amount: t.money(formatMoney(hold.authorized)) },
            )}
          </span>
        </h2>
        <FxEstimate amount={hold.authorized} className="sheet-fx" />
        <p className="gw-request-lede">
          {t(
            "Like a card hold. Nothing is taken now. The merchant sets the final amount, never above the limit.",
          )}
        </p>
        {/* Signed out, the details sit on the card; signed in, they are in the sheet. */}
        {!titleRef && <RequestDetails hold={hold} onChain={onChain} />}
      </div>
      <Reassure>
        {t("The money stays in your wallet. {merchant} can take up to {amount}, never more.", {
          merchant: hold.merchantName,
          amount: formatMoney(hold.authorized),
        })}
      </Reassure>
      {children}
    </section>
  );
}

/** Where this device keeps the passkey (`savedIn` of unlock-words.ts, as a sentence of its own). */
const PASSKEY_HOME: Record<DevicePlatform, string> = {
  ios: msg("Your passkey is saved in your iCloud Keychain."),
  mac: msg("Your passkey is saved in your iCloud Keychain."),
  android: msg("Your passkey is saved in your Google Password Manager."),
  other: msg("Your passkey is saved in your iCloud Keychain or Google Password Manager."),
};

/**
 * The approval as a bottom sheet (a modal dialog; centred on wide screens): who asks, up to how
 * much, until when, the one promise, and one passkey button with this device's words. Cancel
 * and Escape close it unless the approval is under way. The decision is still the guest's
 * passkey signature: nothing here approves on its own.
 */
export function ApprovalSheet({
  hold,
  onChain,
  open,
  onClose,
  chain,
  checking,
  signer,
  mock,
  onApprove,
  shortfall,
  topUp,
}: {
  hold: HoldRecord;
  onChain: boolean;
  open: boolean;
  onClose: () => void;
  chain: ChainState;
  /** An approval may be on its way: Approve waits until the chain settles it. */
  checking: boolean;
  signer: ChainSigner;
  mock: boolean;
  onApprove: () => void;
  /** Free funds are below the amount: said before the guest tries, and Approve is off. */
  shortfall: string | null;
  /** The testnet faucet, the primary action while there is a shortfall. */
  topUp: { label: string; busy: boolean; done: boolean; run: () => void } | null;
}) {
  const t = useT();
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const unlock = useUnlockWords();
  const limits = holdLimits(hold, onChain, undefined, t);
  const busy = chainBusy(chain.step);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  useDialogBack(ref, busy);

  // The refusal is already said in the shortfall line: the progress panel would say it twice.
  const failure = shortfall !== null && chain.step === "failed" ? null : chain.failure;
  const label =
    signer === "passkey"
      ? t("Approve with {unlock}", { unlock: t(unlock.short) })
      : t("Approve hold");

  return (
    <dialog
      ref={ref}
      className="gw-sheet"
      data-shortfall={shortfall ? "" : undefined}
      aria-labelledby={`${id}-t`}
      data-testid="approval-sheet"
      // Escape and the scrim close the sheet, except while the approval is on its way.
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(e) => {
        // A tap on the scrim (the dialog box itself, outside its content) closes it.
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="gw-sheet-body">
        <span className="gw-grabber" aria-hidden="true" />
        <div className="gw-sheet-head">
          <MerchantChip name={hold.merchantName} />
          <div>
            <p className="gw-from-name" id={`${id}-t`}>
              {hold.merchantName}
            </p>
            <p className="gw-from-sub">
              {hold.reference
                ? t("asks for a hold, {reference}", { reference: hold.reference })
                : t("asks for a hold")}
            </p>
            <NameNotice />
          </div>
          <button
            type="button"
            className="gw-icon-btn gw-sheet-close"
            onClick={onClose}
            disabled={busy}
            aria-label={t("Close")}
          >
            <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
              <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          </button>
        </div>
        <p className="gw-upto">{t("Up to")}</p>
        <p className="gw-amount gw-amount-sheet">
          {t.money(formatMoney(hold.authorized))} <TestUsdcNote className="gw-unit" />
        </p>
        <dl className="gw-terms">
          <div>
            <dt>{t("They can take")}</dt>
            <dd>{limits.cap}</dd>
          </div>
          <div>
            <dt>{t("Until")}</dt>
            <dd>{limits.until}</dd>
          </div>
        </dl>
        <RequestDetails hold={hold} onChain={onChain} />
        {/* Not beside a shortfall: nothing can be approved then, and its way out needs the room. */}
        {!shortfall && (
          <Reassure>
            <b>
              {t(
                "The merchant sets the final amount, never more than {amount}. The rest stays yours.",
                {
                  amount: formatMoney(hold.authorized),
                },
              )}
            </b>
          </Reassure>
        )}
        {shortfall && (
          <p className="sheet-shortfall" id={`${id}-short`} data-testid="sheet-shortfall">
            {shortfall}
          </p>
        )}
        <div className="gw-sheet-foot">
          {/* Here, not above: what went wrong stays in sight over the fixed buttons. */}
          <ChainProgress
            step={
              chain.step === "confirmed" || (chain.step === "failed" && !failure)
                ? "idle"
                : chain.step
            }
            signer={signer}
            txHash={chain.txHash}
            {...(chain.failedAt !== undefined ? { failedAt: chain.failedAt } : {})}
            {...(failure
              ? { error: failure.error, moved: failure.moved, cancelled: failure.cancelled }
              : {})}
            mock={mock}
          />
          {topUp ? (
            <button
              type="button"
              className="btn btn-primary btn-block gw-big-btn"
              onClick={topUp.run}
              disabled={topUp.busy || topUp.done}
            >
              {topUp.label}
            </button>
          ) : (
            <button
              type="button"
              className={
                shortfall ? "btn btn-block gw-big-btn" : "btn btn-primary btn-block gw-big-btn"
              }
              onClick={onApprove}
              disabled={busy || checking || shortfall !== null}
              aria-describedby={shortfall ? `${id}-short` : undefined}
            >
              {signer === "passkey" && chain.step === "idle" && <UnlockIcon glyph={unlock.glyph} />}
              {checking
                ? t("Checking the test network…")
                : chainButtonLabel(chain.step, label, signer, mock, unlock.short, t)}
            </button>
          )}
          {signer === "passkey" && !shortfall && chain.step === "idle" && (
            <p className="gw-saved" data-testid="sheet-hint">
              {t("Your {unlock} confirms it.", { unlock: t(unlock.long) })}{" "}
              {t(PASSKEY_HOME[unlock.platform])}
            </p>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-block"
            onClick={onClose}
            disabled={busy}
          >
            {t("Cancel")}
          </button>
        </div>
      </div>
    </dialog>
  );
}

/** A face-scan glyph for the passkey button (not Apple's Face ID mark). */
/** The glyph of the device's own unlock: face, fingerprint, or a neutral lock. */
const UNLOCK_PATHS: Record<UnlockGlyph, string> = {
  face: "M4 8V6a2 2 0 012-2h2M16 4h2a2 2 0 012 2v2M20 16v2a2 2 0 01-2 2h-2M8 20H6a2 2 0 01-2-2v-2M9 9.5v1M15 9.5v1M12 9.5v3.5h-1M9.5 15.5c1.4 1 3.6 1 5 0",
  fingerprint:
    "M6.2 7.4A7 7 0 0118.6 9M5 12.5a7 7 0 01.3-2.4M19 12v1.2M8.4 18.6A9.5 9.5 0 017.5 13a4.5 4.5 0 019 0v.6M12 13v1.5a8 8 0 001.6 4.8M16.4 16.8c-.3 1.1-.4 1.6-.2 2.7M10 9.6A3.3 3.3 0 0112 9a3.4 3.4 0 013.2 2.3M9.8 13.4a10 10 0 001.4 6.1",
  lock: "M7 11V8a5 5 0 0110 0v3M6 11h12v9H6zM12 14.5v2.5",
};

function UnlockIcon({ glyph }: { glyph: UnlockGlyph }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" data-glyph={glyph}>
      <path
        d={UNLOCK_PATHS[glyph]}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * The request's own actions, sticky at the bottom of a phone screen (A2-22): "Review and
 * approve" opens the sheet; Decline asks first (A2-29).
 */
export function RequestActions({
  merchantName,
  declining,
  busy,
  checking,
  onReview,
  onDecline,
}: {
  merchantName: string;
  declining: boolean;
  busy: boolean;
  /** An approval may be on its way: declining now could contradict it. */
  checking: boolean;
  onReview: () => void;
  onDecline: () => void;
}) {
  const t = useT();
  const id = useId();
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
  return (
    <div className={`${styles.actionBar} gw-action-bar`} data-testid="sheet-action-bar">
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
            {t("Decline this request?")}
          </p>
          <p className="confirm-action-note">
            {t(
              "{merchant}'s screen is not told: it shows the request as waiting until it ends, so let them know.",
              { merchant: merchantName },
            )}
          </p>
          <div className="confirm-action-buttons">
            <button
              type="button"
              className="btn btn-primary"
              onClick={onDecline}
              disabled={declining || checking}
            >
              {t(declining ? "Declining…" : "Decline request")}
            </button>
            <button type="button" className="btn btn-ghost" onClick={back} disabled={declining}>
              {t("Back")}
            </button>
          </div>
        </div>
      ) : (
        <>
          {checking && (
            <p className="hint" role="status" data-testid="approval-waiting">
              {t(LOST_ANSWER)} {t(WAIT_LINE)}
            </p>
          )}
          <button
            type="button"
            className="btn btn-primary btn-block gw-big-btn"
            onClick={onReview}
            disabled={busy || checking}
            aria-haspopup="dialog"
          >
            {t("Review and approve")}
          </button>
          <button
            type="button"
            ref={declineRef}
            className="btn btn-ghost btn-block"
            onClick={() => setAsking(true)}
            disabled={busy || checking}
          >
            {t("Decline")}
          </button>
        </>
      )}
    </div>
  );
}
