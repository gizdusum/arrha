"use client";

import { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  Address,
  ChainProgress,
  Receipt,
  chainBusy,
  chainButtonLabel,
  type ChainSigner,
} from "@/components/ui";
import { requireBackend } from "@/components/use-action";
import {
  HOLD_TOKEN,
  formatMoney,
  formatUsdc,
  parseTyped,
  type HoldRecord,
  type OpenSend,
  type PayerSigner,
  type PendingAction,
  type TransferRecord,
} from "@/lib/arrha";
import { errorText } from "@/lib/arrha/action";
import { useHoldBackend, type Live } from "@/lib/arrha/react";
import { LOST_ANSWER, WAIT_LINE, settledBy } from "@/lib/arrha/sent";
import { useUnlockWords } from "@/lib/device/use-unlock-words";
import { useT } from "@/lib/i18n/client";
import { rich } from "@/lib/i18n/rich";
import { msg } from "@/lib/i18n/translate";
import { DEMO_RECIPIENT_COPY, recipientName } from "./demo-recipient";
import { useAfterPress } from "./use-after-press";
import { settledState, useChainAction } from "./use-chain-action";
import {
  addressProblem,
  landedSend,
  type TriedSend,
  heldRefusal,
  normalAddress,
  isHeldRefusal,
  sendFreeNote,
} from "./wallet-copy";

/**
 * Focus on a field with an error under it, its label at the top of the screen: the browser only
 * brings the input itself above the phone's keyboard, and the error stayed behind the keys
 * (Android retest, 24 Dec).
 */
function showField(input: HTMLInputElement | null, errorId: string) {
  // On its side a phone has about 100 px left above its keyboard, less than the field and its
  // error need: there the error takes the focus, and the keyboard goes.
  const low = window.matchMedia("(max-height: 500px)").matches;
  const target = low ? document.getElementById(errorId) : input;
  target?.focus({ preventScroll: true });
  input?.closest(".send-amount")?.scrollIntoView({ block: "start" });
}

/**
 * Payer spend, collapsed behind "Send USDC" (audit W-06). Always routed through the account's
 * `execute` (see PayerSigner), and it can never reach held funds: the backend refuses it from
 * the chain's held total, and the wallet's guard would refuse it on chain too. That refusal is
 * the clearest proof the hold works, so it gets its own panel (W-09).
 *
 * One section whose toggle stays mounted (A2-24): opening moves focus to the address field,
 * closing leaves it on the toggle. The address is checked before the passkey prompt (A2-32).
 */
export function SendPanel({
  signer,
  chainSigner,
  free,
  active,
  transfers,
  sending,
  lastSend,
  failedSend,
  onFailedSendSeen,
  demoRecipient = null,
}: {
  signer: () => Promise<PayerSigner | null>;
  chainSigner: ChainSigner;
  free: bigint | null;
  active: HoldRecord[];
  /** The wallet's sends as the chain shows them: they settle one whose answer was lost. */
  transfers: Live<TransferRecord[] | null>;
  /** A send from this browser that may still land, also from before a reload. */
  sending: PendingAction | null;
  /** The last such send, also once it is settled. */
  lastSend: OpenSend | null;
  /** The same, once it is certain that it never landed. */
  failedSend: OpenSend | null;
  onFailedSendSeen: () => void;
  /** Arrha's own test account behind "Send to a demo hotel"; null hides the chip. */
  demoRecipient?: string | null;
}) {
  const t = useT();
  const backend = useHoldBackend();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState("");
  /** In English, translated where it is shown: it follows the reader's language. */
  const [toError, setToError] = useState<string | null>(null);
  const afterPress = useAfterPress();
  /** The demo hotel is picked: its name replaces the address field (the address is in Details). */
  const demoPicked = demoRecipient !== null && to === demoRecipient;
  const toRef = useRef<HTMLInputElement>(null);
  const opened = useRef(false);
  // What was typed, or the figure "Max" filled in: that one is written the reader's way.
  const [filled, setAmount] = useState<string | bigint>("");
  const amount =
    typeof filled === "string" ? filled : t.number(formatUsdc(filled).replace(/,/g, ""));
  const [amountError, setAmountError] = useState<string | null>(null);
  const [refused, setRefused] = useState<bigint | null>(null);
  // The last try, with the sends known before it.
  const [tried, setTried] = useState<TriedSend | null>(null);
  /** The send from before a reload whose receipt was shown. */
  const [told, setTold] = useState<number | null>(null);
  const [sent, setSent] = useState<{ amount: bigint; to: string; tx: string | null } | null>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const { state, run, reset } = useChainAction();
  const busy = chainBusy(state.step);
  const mock = backend?.isMock ?? false;
  const unlock = useUnlockWords().short;
  // Its answer was lost: the chain says whether it went through, and until then nothing may send
  // it again.
  const lost = state.failure?.pending === true;
  const landed = lost && tried ? landedSend(tried, transfers.value ?? []) : null;
  const settled =
    lost && !landed && settledBy(state.failedOn ?? 0, transfers.error ? null : transfers.updatedAt);
  const checking = (lost && !landed && !settled) || (sending !== null && !busy);
  if (landed) {
    setSent({ amount: landed.amount, to: landed.to, tx: mock ? null : landed.txHash });
    setAmount("");
    setTried(null);
    reset();
  }
  // A send from before a reload: this page did not make it, but it says when it lands.
  if (lastSend && tried === null && told !== lastSend.at) {
    const { to: target, amount: value, known } = lastSend.send;
    const before = { to: target, amount: value, at: lastSend.at, known: new Set(known) };
    const found = landedSend(before, transfers.value ?? []);
    if (found) {
      setTold(lastSend.at);
      setSent({ amount: value, to: target, tx: mock ? null : found.txHash });
    }
  }
  const chain = settled ? settledState(state, t) : state;
  const failure = chain.failure;
  /** Another amount or address is another send: what is said of the last one goes. */
  const edited = () => {
    setRefused(null);
    setAmountError(null);
    if (state.step === "failed" && !checking) reset();
  };

  useEffect(() => {
    // Only a click opens it; nothing moves on the first render.
    if (open && opened.current) toRef.current?.focus();
    opened.current = true;
  }, [open]);

  const submit = () => {
    const problem = addressProblem(to);
    if (problem) {
      flushSync(() => setToError(problem));
      showField(toRef.current, `${id}-to-error`);
      return;
    }
    let value: bigint;
    try {
      value = parseTyped(amount, t.locale);
      if (value <= 0n) throw new Error(msg("Enter an amount above 0"));
    } catch (e) {
      edited();
      flushSync(() => setAmountError(errorText(e)));
      showField(amountRef.current, `${id}-amount-error`);
      return;
    }
    setSent(null);
    edited();
    const target = normalAddress(to);
    setTried({
      to: target,
      amount: value,
      at: Date.now(),
      known: new Set((transfers.value ?? []).map((s) => s.txHash)),
    });
    void run(
      async (track) => {
        const b = requireBackend(backend);
        const s = await signer();
        if (!s) throw new Error(msg("Open your wallet first"));
        const res = await b.payerTransfer(track(s), HOLD_TOKEN, target, value);
        return res.txHash;
      },
      {
        arri: { kind: "send", signer: chainSigner },
        hash: (h) => (mock ? null : h),
        intercept: (e) => {
          if (!isHeldRefusal(e)) return false;
          setRefused(value);
          return true;
        },
      },
    ).then((out) => {
      if (out.ok) {
        setSent({ amount: value, to: target, tx: mock ? null : out.value });
        setAmount("");
        reset();
      }
    });
  };

  const refusal =
    refused !== null && free !== null ? heldRefusal(free, active, undefined, t) : null;
  const receipt = sent && (
    <Receipt
      kind="send"
      perspective="guest"
      amount={sent.amount}
      counterparty={recipientName(sent.to, demoRecipient, t)}
      txHash={sent.tx}
      mock={mock}
      onDismiss={() => setSent(null)}
    />
  );

  // A send this page made says so in its own progress; this is for one from before a reload.
  const neverLanded = failedSend && tried === null && (
    <div className="refusal" role="status" data-testid="send-never-landed">
      <span className="refusal-mark" aria-hidden="true" />
      <div>
        <p className="refusal-title">
          {t("Your send of {amount} did not go through. It was for {who}.", {
            amount: t.money(formatMoney(failedSend.send.amount)),
            who: recipientName(failedSend.send.to, demoRecipient, t),
          })}
        </p>
        <p className="refusal-detail">
          {t("The test network has no trace of it, and it can no longer arrive. Nothing moved.")}
        </p>
        <button type="button" className="btn" onClick={onFailedSendSeen}>
          {t("OK")}
        </button>
      </div>
    </div>
  );

  return (
    <section
      className={open ? "card" : "send-closed"}
      aria-labelledby={open ? `${id}-title` : undefined}
      data-testid="send-panel"
    >
      <header className={open ? "card-head send-head" : undefined}>
        {open && (
          <div>
            <h2 id={`${id}-title`}>{t("Send USDC")}</h2>
            <p className="send-head-sub">{t("$, test USDC on testnet")}</p>
          </div>
        )}
        <button
          type="button"
          className={open ? "btn btn-ghost" : "btn btn-block"}
          aria-expanded={open}
          aria-controls={`${id}-form`}
          onClick={() => {
            setOpen(!open);
            setRefused(null);
          }}
          disabled={open && busy}
        >
          {t(open ? "Close" : "Send USDC")}
        </button>
      </header>
      {neverLanded}
      {!open && receipt}
      <form
        id={`${id}-form`}
        // `.form` sets display: grid, which would override `hidden`.
        className={open ? "form" : undefined}
        hidden={!open}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {demoRecipient !== null && !demoPicked && (
          <div className="send-amount">
            <button
              type="button"
              className="btn"
              data-testid="send-demo-chip"
              disabled={busy}
              onClick={() => {
                setTo(demoRecipient);
                afterPress.cancel();
                setToError(null);
                edited();
                amountRef.current?.focus();
              }}
            >
              {t(DEMO_RECIPIENT_COPY.chip)}
            </button>
            <p className="fineprint">{t(DEMO_RECIPIENT_COPY.note)}</p>
          </div>
        )}
        {demoPicked ? (
          <div className="send-amount" data-testid="send-demo-picked">
            <p>
              {rich(
                t,
                "Send to <b>{name}</b>",
                { b: (c) => <b>{c}</b> },
                { name: t(DEMO_RECIPIENT_COPY.name) },
              )}
            </p>
            <p className="fineprint">{t(DEMO_RECIPIENT_COPY.note)}</p>
            <details className="proof">
              <summary>{t("Details")}</summary>
              <p className="fineprint">
                {t("Arrha’s test account on Stellar testnet:")}{" "}
                <Address value={demoRecipient} label={t("demo hotel address")} />
              </p>
            </details>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => {
                setTo("");
                afterPress.cancel();
                setToError(null);
                edited();
              }}
            >
              {t("Use another address")}
            </button>
          </div>
        ) : (
          <div className="send-amount">
            <label htmlFor={`${id}-to`}>{t("Send to (Stellar address)")}</label>
            <input
              id={`${id}-to`}
              ref={toRef}
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                afterPress.cancel();
                setToError(null);
                edited();
              }}
              onBlur={() => {
                // The error moves the buttons under it: never while one of them is being pressed.
                if (to.trim() !== "") afterPress.later(() => setToError(addressProblem(to)));
              }}
              required
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="characters"
              aria-invalid={toError !== null}
              aria-describedby={toError ? `${id}-to-hint ${id}-to-error` : `${id}-to-hint`}
            />
            <p className="fineprint" id={`${id}-to-hint`}>
              {t("Starts with G or C.")}
            </p>
            {toError && (
              <p className="error" id={`${id}-to-error`} tabIndex={-1} data-testid="send-to-error">
                {t.message(toError)}
              </p>
            )}
          </div>
        )}
        <div className="send-amount">
          <label htmlFor={`${id}-amount`}>{t("Amount ($, test USDC)")}</label>
          <div className="send-amount-row">
            <input
              id={`${id}-amount`}
              ref={amountRef}
              inputMode="decimal"
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                edited();
              }}
              required
              aria-label={t("Send amount ($, test USDC)")}
              aria-invalid={amountError !== null}
              aria-describedby={amountError ? `${id}-free ${id}-amount-error` : `${id}-free`}
            />
            <button
              type="button"
              className="btn"
              disabled={free === null || free <= 0n || busy}
              onClick={() => {
                if (free !== null) setAmount(free);
                edited();
                amountRef.current?.focus();
              }}
            >
              {t("Max")}
            </button>
          </div>
          <p className="fineprint" id={`${id}-free`}>
            {free === null ? t("Loading what you can send…") : sendFreeNote(free, t)}
          </p>
          {amountError && (
            <p
              className="error"
              id={`${id}-amount-error`}
              tabIndex={-1}
              data-testid="send-amount-error"
            >
              {t.message(amountError)}
            </p>
          )}
        </div>

        {refusal && (
          <div className="refusal" role="alert" data-testid="send-refused">
            <span className="refusal-mark" aria-hidden="true" />
            <div>
              <p className="refusal-title">
                {t("{amount} USDC would reach into held funds.", {
                  amount: t.number(formatUsdc(refused ?? 0n)),
                })}{" "}
                {refusal.title}
              </p>
              <p className="refusal-detail">{refusal.detail}</p>
              <p className="refusal-moved">{refusal.moved}</p>
              {free !== null && free > 0n && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setAmount(free);
                    setRefused(null);
                    amountRef.current?.focus();
                  }}
                >
                  {t("Send {amount} instead", { amount: t.number(formatUsdc(free)) })}
                </button>
              )}
            </div>
          </div>
        )}

        {checking && !lost && (
          <p className="hint" role="status" data-testid="send-waiting">
            {t(LOST_ANSWER)} {t(WAIT_LINE)}
          </p>
        )}
        <button className="btn btn-primary btn-block" type="submit" disabled={busy || checking}>
          {checking
            ? t("Checking the test network…")
            : chainButtonLabel(state.step, t("Send"), chainSigner, undefined, unlock, t)}
        </button>
        <ChainProgress
          step={chain.step === "confirmed" ? "idle" : chain.step}
          signer={chainSigner}
          txHash={chain.txHash}
          {...(chain.failedAt !== undefined ? { failedAt: chain.failedAt } : {})}
          {...(failure
            ? { error: failure.error, moved: failure.moved, cancelled: failure.cancelled }
            : {})}
          mock={mock}
        />
        {receipt}
      </form>
    </section>
  );
}
