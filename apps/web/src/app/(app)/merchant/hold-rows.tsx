"use client";

import { useCallback, useEffect, useRef, useState, type Ref } from "react";
import { Arri } from "@/components/arri/arri";
import {
  Address,
  ChainProgress,
  ConfirmAction,
  HoldBar,
  MockBadge,
  Receipt,
  StatusPill,
  TestUsdcNote,
  TxLink,
  chainBusy,
  chainButtonLabel,
  formatDate,
  useAnnounce,
  type ChainStep,
  type ReceiptProps,
} from "@/components/ui";
import { HOLD_CHANGED, LOST_ANSWER, WAIT_LINE } from "@/lib/arrha/sent";
import { FxEstimate } from "@/components/fx-estimate";
import {
  closedAt,
  formatMoney,
  formatUsdc,
  parseTyped,
  type HoldRecord,
  type MerchantSigner,
} from "@/lib/arrha";
import { errorText } from "@/lib/arrha/action";
import { useT } from "@/lib/i18n/client";
import { rich } from "@/lib/i18n/rich";
import { msg } from "@/lib/i18n/translate";
import {
  AnnouncedOnce,
  type MoneyAction,
  barAmounts,
  confirmInput,
  endsSoon,
  failureCopy,
  outcomeLine,
  overCaptureWarning,
  receiptInput,
  remainingOf,
  timeLeft,
  txEvents,
  verificationNotice,
  type TxLine,
} from "@/lib/merchant/desk";
import { useDeskAction, type DeskAction, type DeskDone } from "@/lib/merchant/use-desk-action";
import styles from "./desk.module.css";

/** A receipt kept by the desk, so it survives the row moving from Open to Closed. */
export type DeskReceipt = Omit<ReceiptProps, "onDismiss" | "mock" | "announce"> & {
  /** The hold as the receipt tells it: it goes once the hold moves past that. */
  of: Pick<HoldRecord, "status" | "captured">;
};

/** Ends a message with a full stop, so two joined messages read as two sentences. */
const sentence = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);

/** A receipt wrapped so it can take focus when it appears (focus otherwise lands on body). */
function DeskReceiptView({
  receipt,
  mock,
  focus,
  onDismiss,
}: {
  receipt: DeskReceipt;
  mock: boolean;
  focus: boolean;
  onDismiss: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus) ref.current?.focus();
  }, [focus]);
  return (
    <div ref={ref} tabIndex={-1} className={styles.focusTarget} data-testid="desk-receipt">
      <Receipt {...receipt} mock={mock} onDismiss={onDismiss} />
    </div>
  );
}

export function OpenRow({
  hold: read,
  now,
  isMock,
  signer,
  readAt,
  onShare,
  receipt,
  focusReceipt,
  onReceipt,
  onDismiss,
}: {
  hold: HoldRecord;
  now: Date;
  isMock: boolean;
  signer: MerchantSigner | null;
  /** When the holds were last read (ms). */
  readAt: number | null;
  onShare: () => void;
  receipt: DeskReceipt | null;
  focusReceipt: boolean;
  onReceipt: (r: DeskReceipt) => void;
  onDismiss: () => void;
}) {
  const t = useT();
  const announce = useAnnounce();
  const {
    phase,
    shown: hold,
    run,
    ask,
    back,
    waiting,
    changed,
    error,
  } = useDeskAction({
    hold: read,
    readAt,
    signer,
    onDone: useCallback(
      ({ action, before, after, since }: DeskDone) => {
        const r =
          action.kind === "cancel"
            ? { kind: "cancel" as const }
            : receiptInput(before, after, action, since);
        const of = { status: after.status, captured: after.captured };
        onReceipt({ ...r, of, perspective: "merchant", at: new Date().toISOString() });
      },
      [onReceipt],
    ),
  });
  const chargeRef = useRef<HTMLButtonElement>(null);
  const releaseRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  // Never treat an on-chain hold as valid without the merchant-side checks.
  const canCapture = isMock || hold.verification.state === "verified";
  const soon = endsSoon(hold.expiresAt, now);
  const signerKind = isMock ? "mock" : "merchant-key";

  const backToTrigger = (action: DeskAction) => {
    back();
    // By what it does, never by its words: over the limit the charge button reads "Try anyway"
    // (docs/sealed-fixes.md).
    const trigger = { capture: chargeRef, release: releaseRef, cancel: cancelRef }[action.kind];
    window.requestAnimationFrame(() => trigger.current?.focus());
  };

  const active = phase.kind === "confirm" || phase.kind === "running" || phase.kind === "failed";
  const step: ChainStep =
    phase.kind === "running" ? phase.step : phase.kind === "failed" ? "failed" : "idle";
  const busy = chainBusy(step);
  const action = active ? phase.action : null;
  // Worded here, not when it failed, so it follows the reader's language.
  const copy =
    phase.kind === "failed" && error !== null
      ? failureCopy(phase.action, error, phase.moved, t)
      : null;
  const failure = copy
    ? { error: `${sentence(copy.title)} ${copy.next}`, moved: copy.moved }
    : null;
  // A charge above what is left, refused by the contract: drawn once, by `Refusal`.
  const refused =
    action?.kind === "capture" &&
    phase.kind === "failed" &&
    !waiting &&
    action.amount > remainingOf(hold);

  return (
    <li
      className={`${styles.row} ${busy ? styles.rowBusy : ""} ${phase.kind === "failed" ? styles.rowFailed : ""}`}
      data-testid="merchant-hold"
    >
      <div className={styles.rowHead}>
        <div className={styles.rowTitle}>
          <p className={styles.ref}>{hold.reference || t("No reference")}</p>
          <StatusPill status={hold.status} captured={hold.captured} />
        </div>
        <div className={styles.rowFigures}>
          <p className={styles.rowAmount}>
            {t.money(formatMoney(hold.status === "active" ? remainingOf(hold) : hold.authorized))}
            {hold.status === "active" && <span> {t("held##amount")}</span>} <TestUsdcNote />
          </p>
          <FxEstimate
            amount={hold.status === "active" ? remainingOf(hold) : hold.authorized}
            className={styles.rowFx}
          />
        </div>
      </div>

      <p className={styles.meta}>
        <span className={soon ? styles.soon : undefined} data-testid="time-left">
          {timeLeft(hold.expiresAt, now, hold.status === "requested" ? "request" : "hold", t)}
        </span>
        {/* The exact end, on screen for touch and keyboard users too (A2-39). */}
        {new Date(hold.expiresAt) > now && (
          <span>
            {" "}
            {rich(
              t,
              "· until <time>{end}</time>",
              { time: (c) => <time dateTime={hold.expiresAt}>{c}</time> },
              { end: formatDate(hold.expiresAt, { t }) },
            )}
          </span>
        )}
        {hold.status === "active" && hold.captured > 0n && (
          <span>
            {" "}
            {t("· charged {charged} of {total}", {
              charged: formatMoney(hold.captured),
              total: formatMoney(hold.authorized),
            })}
          </span>
        )}
      </p>

      {hold.status === "active" && <HoldBar {...barAmounts(hold)} />}
      {hold.status === "active" && <Verification hold={hold} isMock={isMock} />}

      {receipt && !active && (
        <DeskReceiptView
          receipt={receipt}
          mock={isMock}
          focus={focusReceipt}
          onDismiss={onDismiss}
        />
      )}

      {/* After a reload, or from another tab: the hold says that an action on it is on its way. */}
      {waiting && !active && (
        <p className={styles.waitLine} role="status" data-testid="hold-waiting">
          {t(LOST_ANSWER)} {t(WAIT_LINE)}
        </p>
      )}
      {changed && !active && (
        <p className={styles.badLine} role="alert" data-testid="hold-changed">
          {t(HOLD_CHANGED)}
        </p>
      )}

      {action && (
        <ConfirmAction
          {...(action.kind === "cancel" ? { kind: "cancel" as const } : confirmInput(hold, action))}
          busyLabel={
            busy
              ? chainButtonLabel(step, "", signerKind, undefined, undefined, t)
              : waiting
                ? t("Checking the test network…")
                : null
          }
          onConfirm={() => run(action)}
          onBack={() => backToTrigger(action)}
        >
          {action.kind === "capture" && phase.kind === "confirm" && (
            <OverCapture hold={hold} amount={action.amount} />
          )}
          {refused && (
            <Refusal
              tried={action.amount}
              limit={remainingOf(hold)}
              detail={failure?.error ?? ""}
            />
          )}
          <ChainProgress
            // One block for one refusal (Android QA, 22 Dec): the drawn refusal says it, so the
            // progress panel steps aside instead of repeating it in red.
            step={refused ? "idle" : step}
            signer={signerKind}
            mock={isMock}
            {...(failure
              ? // The desk key signs locally; failures come from the network or the contract.
                {
                  ...failure,
                  failedAt: isMock ? (0 as const) : (1 as const),
                }
              : {})}
          />
        </ConfirmAction>
      )}

      {hold.status === "requested" && !active && (
        <div className={styles.actions}>
          <button className="btn" onClick={onShare}>
            {t("Show QR")}
          </button>
          <button
            ref={cancelRef}
            className="btn btn-ghost"
            disabled={waiting}
            onClick={() => ask({ kind: "cancel" })}
          >
            {t("Cancel request")}
          </button>
        </div>
      )}

      {hold.status === "active" && (
        <CaptureForm
          key={`${hold.id}:${hold.captured}`}
          hidden={active}
          hold={hold}
          canCapture={canCapture}
          waiting={waiting}
          chargeRef={chargeRef}
          releaseRef={releaseRef}
          onAsk={(a) => {
            ask(a);
            if (a.kind === "capture") {
              const warn = overCaptureWarning(hold, a.amount, t);
              if (warn) announce(warn);
            }
          }}
        />
      )}

      <ChainDetails hold={hold} txs={[]} isMock={isMock} />
    </li>
  );
}

/**
 * The "201 of 200" moment, drawn: a bar filled to what the guest approved, the part above it
 * marked as refused, and Arri sorry about it (never cross). Plain words; the network's own
 * message stays in the progress panel under it.
 */
function Refusal({ tried, limit, detail }: { tried: bigint; limit: bigint; detail: string }) {
  const t = useT();
  // Width as an SVG attribute: the CSP forbids style attributes.
  // At most 96 %, so even 201 of 200 shows a visible refused part.
  const pct = tried > 0n ? Math.min(96, Number((limit * 1000n) / tried) / 10) : 0;
  const ref = useRef<HTMLDivElement>(null);
  // It replaces the progress panel's failure, so it takes over its focus and its alert.
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="alert"
      className={styles.refusal}
      data-testid="over-capture-refused"
    >
      <Arri state="refusing" size={56} />
      <div>
        <p className={styles.refusalTitle}>{t("The network said no. Nothing moved.")}</p>
        <svg
          className={styles.refusalBar}
          viewBox="0 0 100 12"
          preserveAspectRatio="none"
          width="100%"
          height="12"
          aria-hidden="true"
        >
          <rect x="0" y="0" width={pct} height="12" />
        </svg>
        <div className={styles.refusalScale}>
          <span>{t("Left to charge {amount}", { amount: formatMoney(limit) })}</span>
          <span>{t("Tried {amount}", { amount: formatMoney(tried) })}</span>
        </div>
        <p className={styles.meta}>
          {t(
            "Only {amount} of the approved hold is left to charge. The network itself refuses anything above it, not just this page.",
            { amount: formatMoney(limit) },
          )}
        </p>
        {detail && (
          <details className="proof">
            <summary>{t("Details")}</summary>
            <p className="fineprint">{detail}</p>
          </details>
        )}
      </div>
    </div>
  );
}

function OverCapture({ hold, amount }: { hold: HoldRecord; amount: bigint }) {
  const t = useT();
  const warn = overCaptureWarning(hold, amount, t);
  return warn ? <p className={styles.warning}>{warn}</p> : null;
}

/**
 * The amount to capture and the two money buttons. Keyed by `hold.captured` in the row, so the
 * amount resets to what is left after every capture (M-03). Hidden, not unmounted, while the
 * confirmation is open, so a typed amount survives a failed attempt. Nothing moves from here:
 * each button opens the confirmation first (M-04).
 */
function CaptureForm({
  hold,
  hidden,
  canCapture,
  waiting,
  chargeRef,
  releaseRef,
  onAsk,
}: {
  hold: HoldRecord;
  hidden: boolean;
  canCapture: boolean;
  /** An action on this hold may be on its way. */
  waiting: boolean;
  /** The two buttons that open the confirmation; "Back" returns focus to the one pressed. */
  chargeRef: Ref<HTMLButtonElement>;
  releaseRef: Ref<HTMLButtonElement>;
  onAsk: (a: MoneyAction) => void;
}) {
  const t = useT();
  const remaining = remainingOf(hold);
  const plain = formatUsdc(remaining).replace(/,/g, "");
  // The decimal comma where the reader uses one; `parseUsdc` takes it only with cents.
  const max = /\.\d\d$/.test(plain) ? t.number(plain) : plain;
  // Null until something is typed: the filled-in amount is written the reader's way.
  const [typed, setValue] = useState<string | null>(null);
  const value = typed ?? max;
  const [releaseRest, setReleaseRest] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const id = `cap-${hold.id}`;

  let over = false;
  try {
    over = parseTyped(value, t.locale) > remaining;
  } catch {
    over = false;
  }

  return (
    <form
      className={styles.capture}
      hidden={hidden}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        try {
          const amount = parseTyped(value, t.locale);
          if (amount <= 0n) throw new Error(msg("Enter an amount above 0"));
          setError(null);
          onAsk({ kind: "capture", amount, final: releaseRest });
        } catch (err) {
          setError(errorText(err));
          inputRef.current?.focus();
        }
      }}
    >
      <p className={styles.chargeHead}>{t("Charge the final bill")}</p>
      <div className={styles.amountField}>
        <label htmlFor={id} className={styles.fieldLabel}>
          {t("Amount to charge ($, test USDC)")}
        </label>
        <div className={styles.amountInput}>
          <input
            ref={inputRef}
            id={id}
            inputMode="decimal"
            autoComplete="off"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError(null);
            }}
            aria-invalid={error ? true : undefined}
            aria-describedby={`${id}-help`}
            className={styles.money}
          />
          <button
            type="button"
            className={styles.maxChip}
            onClick={() => setValue(null)}
            aria-label={t("Use the full {amount} left", { amount: max })}
          >
            {t("Max")}
          </button>
        </div>
        <span
          id={`${id}-help`}
          className={error ? styles.fieldError : over ? styles.fieldWarn : styles.fieldHelp}
        >
          {error !== null
            ? t.message(error)
            : over
              ? t("More than the {amount} left. The network will refuse it.", {
                  amount: formatMoney(remaining),
                })
              : t("{amount} left to charge", { amount: formatMoney(remaining) })}
        </span>
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={releaseRest}
          onChange={(e) => setReleaseRest(e.target.checked)}
        />
        {t("Release the rest")}
      </label>
      <div className={styles.actions}>
        {/* Over the cap the network refuses it; say so on the button itself (A2-36). */}
        <button
          ref={chargeRef}
          className={over ? "btn" : "btn btn-primary"}
          type="submit"
          disabled={!canCapture || waiting}
          aria-describedby={canCapture ? `${id}-help` : `${id}-locked`}
        >
          {over ? t("Try anyway (will be refused)") : t("Charge")}
        </button>
        <button
          ref={releaseRef}
          className="btn btn-ghost"
          type="button"
          disabled={waiting}
          onClick={() => onAsk({ kind: "release" })}
        >
          {t("Release all")}
        </button>
      </div>
      {!canCapture && (
        <p id={`${id}-locked`} className={styles.formNote}>
          {t("You can charge once the guest’s approval is checked.")}
        </p>
      )}
    </form>
  );
}

export function ClosedRow({
  hold,
  isMock,
  receipt,
  focusReceipt,
  onDismiss,
}: {
  hold: HoldRecord;
  isMock: boolean;
  receipt: DeskReceipt | null;
  focusReceipt: boolean;
  onDismiss: () => void;
}) {
  const t = useT();
  // Every transaction of the hold, minus the one the fresh receipt already links.
  const txs = txEvents(hold, t).filter((x) => x.txHash !== receipt?.txHash);
  const closed = closedAt(hold);
  const hasBar =
    hold.status === "captured" || hold.status === "released" || hold.status === "expired";
  return (
    <li className={`${styles.row} ${styles.rowClosed}`} data-testid="merchant-hold">
      <div className={styles.rowHead}>
        <div className={styles.rowTitle}>
          <p className={styles.ref}>{hold.reference || t("No reference")}</p>
          <StatusPill status={hold.status} captured={hold.captured} />
        </div>
        <p className={styles.rowAmountMuted}>
          {t.money(formatMoney(hold.authorized))}
          {/* Turkish says the unit before the verb: "200 $ test USDC istendi". */}
          {t.locale === "tr" ? (
            <>
              {" "}
              <TestUsdcNote /> <span>{t("requested##amount")}</span>
            </>
          ) : (
            <>
              <span> {t("requested##amount")}</span> <TestUsdcNote />
            </>
          )}
        </p>
      </div>
      <p className={styles.outcome} data-testid="outcome">
        {outcomeLine(hold, t)}
      </p>
      {hasBar && <HoldBar {...barAmounts(hold)} />}
      {closed !== null && (
        <p className={styles.meta} data-testid="closed-time">
          {t("Closed {date}", { date: formatDate(closed, { t }) })}
        </p>
      )}
      {receipt && (
        <DeskReceiptView
          receipt={receipt}
          mock={isMock}
          focus={focusReceipt}
          onDismiss={onDismiss}
        />
      )}
      <ChainDetails hold={hold} txs={txs} isMock={isMock} />
    </li>
  );
}

/**
 * The exact USDC figures, rule id, ledger, the full guest address and the transactions, out of the
 * way until asked for (M-09, beta UX phase 1: the main flow says "$" and everyday words).
 */
function ChainDetails({ hold, txs, isMock }: { hold: HoldRecord; txs: TxLine[]; isMock: boolean }) {
  const t = useT();
  const exact = { amount: t.number(formatUsdc(hold.authorized)) };
  return (
    <details className={styles.details} data-testid="hold-details">
      <summary>{t("Details")}</summary>
      <dl>
        <dt>{t("Exact amount")}</dt>
        <dd>
          {isMock
            ? t("{amount} USDC (offline demo)", exact)
            : t("{amount} test USDC on Stellar testnet", exact)}
          {hold.captured > 0n
            ? t(", {amount} charged", { amount: t.number(formatUsdc(hold.captured)) })
            : ""}
        </dd>
        {hold.status === "active" && hold.verification.state === "verified" && (
          <>
            <dt>{t("Checked on chain")}</dt>
            <dd>{t("Arrha wallet, guard on, hold only for this desk")}</dd>
          </>
        )}
        {hold.payer && (
          <>
            <dt>{t("Guest wallet")}</dt>
            <dd>
              <Address value={hold.payer} full />
            </dd>
          </>
        )}
        {hold.ruleId !== null && (
          <>
            <dt>{t("Hold rule")}</dt>
            <dd>#{hold.ruleId}</dd>
          </>
        )}
        {hold.validUntilLedger !== null && (
          <>
            <dt>{t("Valid until ledger")}</dt>
            <dd>{hold.validUntilLedger}</dd>
          </>
        )}
        <dt>{t("Expires")}</dt>
        <dd>{formatDate(hold.expiresAt, { zone: true, t })}</dd>
      </dl>
      {txs.length > 0 && (
        <ul className={styles.txList} aria-label={t("Transactions")}>
          {txs.map((x) => (
            <li key={x.txHash}>
              <span>{x.text}</span>
              {x.txHash && <TxLink hash={x.txHash} />}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

/** Verified holds already announced on this page load. */
const announcedChecks = new AnnouncedOnce();

/** Whether the hold passed the merchant-side checks (docs/threat-model.md). */
function Verification({ hold, isMock }: { hold: HoldRecord; isMock: boolean }) {
  const t = useT();
  const announce = useAnnounce();
  const v = hold.verification;
  // Say it once per hold state when the chain check settles (C-05); polls and remounts of
  // the row stay quiet.
  const notice = isMock ? null : verificationNotice(hold, t);
  const noticeKey = notice?.key ?? null;
  const noticeText = notice?.text ?? "";
  const failed = !isMock && v.state === "failed";
  useEffect(() => {
    if (failed) announcedChecks.forget(hold.id);
    else if (noticeKey !== null && announcedChecks.first(hold.id, noticeKey)) {
      announce(noticeText);
    }
  }, [announce, failed, hold.id, noticeKey, noticeText]);
  if (isMock) {
    return (
      <p className={styles.verifyMock} data-testid="verification">
        <MockBadge title={t("Mock: nothing is on chain, so nothing is verified")} />{" "}
        {t("Not verified on chain (mock backend).")}
      </p>
    );
  }
  switch (v.state) {
    case "verified":
      return (
        <p className={styles.okLine} data-testid="verification">
          {t("Approved by the guest: the money is held for you.")}
        </p>
      );
    case "failed":
      return (
        <p className={styles.badLine} role="alert" data-testid="verification">
          {t("Not verified: {reason} Do not hand over goods against this hold.", {
            reason: t.message(v.reason),
          })}
        </p>
      );
    case "unchecked":
      return (
        <p className={styles.waitLine} data-testid="verification">
          {t("Checking the guest’s approval…")}
        </p>
      );
  }
}
