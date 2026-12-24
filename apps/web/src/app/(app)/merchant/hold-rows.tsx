"use client";

import { useEffect, useRef, useState, type Ref } from "react";
import { Arri } from "@/components/arri/arri";
import { beginArriWork } from "@/components/arri/arri-work";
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
import { mayHaveBeenSent, settledBy } from "@/lib/arrha/sent";
import { FxEstimate } from "@/components/fx-estimate";
import { requireBackend } from "@/components/use-action";
import {
  closedAt,
  formatMoney,
  formatUsdc,
  parseTyped,
  type HoldBackend,
  type HoldRecord,
  type MerchantSigner,
} from "@/lib/arrha";
import { errorText } from "@/lib/arrha/action";
import { useHoldBackend } from "@/lib/arrha/react";
import { useT } from "@/lib/i18n/client";
import { rich } from "@/lib/i18n/rich";
import { msg } from "@/lib/i18n/translate";
import {
  AnnouncedOnce,
  type MoneyAction,
  barAmounts,
  confirmInput,
  endsSoon,
  SETTLED_NO,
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
import styles from "./desk.module.css";

/** A receipt kept by the desk, so it survives the row moving from Open to Closed. */
export type DeskReceipt = Omit<ReceiptProps, "onDismiss" | "mock" | "announce">;

type Action = MoneyAction | { kind: "cancel" };

type Phase =
  | { kind: "idle" }
  | { kind: "confirm"; action: Action }
  | { kind: "running"; action: Action; step: ChainStep }
  | {
      kind: "failed";
      action: Action;
      error: string;
      moved: bigint | null;
      /** Its answer was lost, at this time (ms): the hold itself says later what became of it. */
      lostAt: number | null;
      /** The hold and the moment before the try, for the receipt if it went through after all. */
      before: HoldRecord;
      since: string;
    };

/** Ends a message with a full stop, so two joined messages read as two sentences. */
const sentence = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);

/** The desk key signs captures and releases; it loads with the page. */
function needSigner(s: MerchantSigner | null): MerchantSigner {
  if (!s) throw new Error(msg("The desk key is still loading. Try again in a moment."));
  return s;
}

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
  hold,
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
  const backend = useHoldBackend();
  const announce = useAnnounce();
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const chargeRef = useRef<HTMLButtonElement>(null);
  const releaseRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  // Never treat an on-chain hold as valid without the merchant-side checks.
  const canCapture = isMock || hold.verification.state === "verified";
  const soon = endsSoon(hold.expiresAt, now);
  const signerKind = isMock ? "mock" : "merchant-key";

  const backToTrigger = (action: Action) => {
    setPhase({ kind: "idle" });
    // By what it does, never by its words: over the limit the charge button reads "Try anyway"
    // (docs/sealed-fixes.md).
    const trigger = { capture: chargeRef, release: releaseRef, cancel: cancelRef }[action.kind];
    window.requestAnimationFrame(() => trigger.current?.focus());
  };

  const run = (action: Action) => {
    const before = hold;
    const since = new Date(Date.now() - 1000).toISOString();
    // The desk key signs in this browser at once, then the backend sends and waits for the
    // ledger in one call; the desk can only see that call, so it shows "submitted" for it
    // (docs/LIMITATIONS.md). Mock: one "prepare" step.
    setPhase({ kind: "running", action, step: isMock ? "signing" : "submitted" });
    const arri = beginArriWork(
      action.kind === "capture" ? "charge" : action.kind === "release" ? "release" : "remove",
    );
    void (async () => {
      let b: HoldBackend | null = null;
      try {
        b = requireBackend(backend);
        let after: HoldRecord;
        if (action.kind === "cancel") after = await b.cancelRequest(hold.id);
        else if (action.kind === "release") after = await b.release(hold.id, needSigner(signer));
        else {
          after = await b.capture(
            { holdId: hold.id, amount: action.amount, final: action.final },
            needSigner(signer),
          );
        }
        setPhase({ kind: "idle" });
        arri.done();
        if (action.kind === "cancel") {
          onReceipt({ kind: "cancel", perspective: "merchant", at: new Date().toISOString() });
          return;
        }
        const r = receiptInput(before, after, action, since);
        onReceipt({ ...r, perspective: "merchant", at: new Date().toISOString() });
      } catch (e) {
        // What the chain shows moved during the attempt, read again after the failure.
        let moved: bigint | null = null;
        try {
          const fresh = b ? await b.getHold(hold.id) : null;
          if (fresh) {
            moved = fresh.captured > before.captured ? fresh.captured - before.captured : 0n;
          }
        } catch {
          // Unknown: the copy says so instead of claiming nothing moved.
        }
        arri.fail();
        const lostAt = mayHaveBeenSent(e) ? Date.now() : null;
        setPhase({ kind: "failed", action, error: errorText(e), moved, lostAt, before, since });
      }
    })();
  };

  const lost = phase.kind === "failed" && phase.lostAt !== null ? phase : null;
  const checking = lost !== null && !settledBy(lost.lostAt ?? 0, readAt);
  // The charge was made although its answer was lost: the row shows it like any other charge.
  const landed = lost && lost.action.kind !== "cancel" && hold.captured > lost.before.captured;
  useEffect(() => {
    if (!landed || lost.action.kind === "cancel") return;
    const { before, action, since } = lost;
    const show = window.setTimeout(() => {
      const r = receiptInput(before, hold, action, since);
      onReceipt({ ...r, perspective: "merchant", at: new Date().toISOString() });
      setPhase({ kind: "idle" });
    }, 0);
    return () => window.clearTimeout(show);
  }, [landed, lost, hold, onReceipt]);

  const active = phase.kind === "confirm" || phase.kind === "running" || phase.kind === "failed";
  const step: ChainStep =
    phase.kind === "running" ? phase.step : phase.kind === "failed" ? "failed" : "idle";
  const busy = chainBusy(step);
  const action = active ? phase.action : null;
  // Worded here, not when it failed, so it follows the reader's language.
  const copy =
    phase.kind === "failed"
      ? failureCopy(phase.action, lost && !checking ? SETTLED_NO : phase.error, phase.moved, t)
      : null;
  const failure = copy
    ? { error: `${sentence(copy.title)} ${copy.next}`, moved: copy.moved }
    : null;
  // A charge above what is left, refused by the contract: drawn once, by `Refusal`.
  const refused =
    action?.kind === "capture" && phase.kind === "failed" && action.amount > remainingOf(hold);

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

      {action && (
        <ConfirmAction
          {...(action.kind === "cancel" ? { kind: "cancel" as const } : confirmInput(hold, action))}
          busyLabel={
            busy
              ? chainButtonLabel(step, "", signerKind, undefined, undefined, t)
              : checking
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
            onClick={() => setPhase({ kind: "confirm", action: { kind: "cancel" } })}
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
          chargeRef={chargeRef}
          releaseRef={releaseRef}
          onAsk={(a) => {
            setPhase({ kind: "confirm", action: a });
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
  chargeRef,
  releaseRef,
  onAsk,
}: {
  hold: HoldRecord;
  hidden: boolean;
  canCapture: boolean;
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
  const [value, setValue] = useState(max);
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
            onClick={() => setValue(max)}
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
          disabled={!canCapture}
          aria-describedby={canCapture ? `${id}-help` : `${id}-locked`}
        >
          {over ? t("Try anyway (will be refused)") : t("Charge")}
        </button>
        <button
          ref={releaseRef}
          className="btn btn-ghost"
          type="button"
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
