"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  Address,
  ChainProgress,
  Receipt,
  chainBusy,
  chainButtonLabel,
  type ChainSigner,
} from "@/components/ui";
import { requireBackend } from "@/components/use-action";
import { HOLD_TOKEN, formatUsdc, parseTyped, type HoldRecord, type PayerSigner } from "@/lib/arrha";
import { useHoldBackend } from "@/lib/arrha/react";
import { useT } from "@/lib/i18n/client";
import { rich } from "@/lib/i18n/rich";
import { msg } from "@/lib/i18n/translate";
import { DEMO_RECIPIENT_COPY, recipientName } from "./demo-recipient";
import { useChainAction } from "./use-chain-action";
import {
  addressProblem,
  heldRefusal,
  normalAddress,
  isHeldRefusal,
  sendFreeNote,
} from "./wallet-copy";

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
  demoRecipient = null,
}: {
  signer: () => Promise<PayerSigner | null>;
  chainSigner: ChainSigner;
  free: bigint | null;
  active: HoldRecord[];
  /** Arrha's own test account behind "Send to a demo hotel"; null hides the chip. */
  demoRecipient?: string | null;
}) {
  const t = useT();
  const backend = useHoldBackend();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState("");
  const [toError, setToError] = useState<string | null>(null);
  /** The demo hotel is picked: its name replaces the address field (the address is in Details). */
  const demoPicked = demoRecipient !== null && to === demoRecipient;
  const toRef = useRef<HTMLInputElement>(null);
  const opened = useRef(false);
  const [amount, setAmount] = useState("");
  const [refused, setRefused] = useState<bigint | null>(null);
  const [sent, setSent] = useState<{ amount: bigint; to: string; tx: string | null } | null>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const { state, run, reset } = useChainAction();
  const busy = chainBusy(state.step);
  const mock = backend?.isMock ?? false;

  useEffect(() => {
    // Only a click opens it; nothing moves on the first render.
    if (open && opened.current) toRef.current?.focus();
    opened.current = true;
  }, [open]);

  const submit = () => {
    const problem = addressProblem(to, t);
    if (problem) {
      setToError(problem);
      toRef.current?.focus();
      return;
    }
    setSent(null);
    setRefused(null);
    let value = 0n;
    const target = normalAddress(to);
    void run(
      async (track) => {
        value = parseTyped(amount, t.locale);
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
                setToError(null);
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
                setToError(null);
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
                setToError(null);
              }}
              onBlur={() => {
                if (to.trim() !== "") setToError(addressProblem(to, t));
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
              <p className="error" id={`${id}-to-error`} data-testid="send-to-error">
                {toError}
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
                setRefused(null);
              }}
              required
              aria-label={t("Send amount ($, test USDC)")}
              aria-describedby={`${id}-free`}
            />
            <button
              type="button"
              className="btn"
              disabled={free === null || free <= 0n || busy}
              onClick={() => {
                if (free !== null) setAmount(t.number(formatUsdc(free).replace(/,/g, "")));
                setRefused(null);
                amountRef.current?.focus();
              }}
            >
              {t("Max")}
            </button>
          </div>
          <p className="fineprint" id={`${id}-free`}>
            {free === null ? t("Loading what you can send…") : sendFreeNote(free, t)}
          </p>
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
                    setAmount(t.number(formatUsdc(free).replace(/,/g, "")));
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

        <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
          {chainButtonLabel(state.step, t("Send"), chainSigner, undefined, undefined, t)}
        </button>
        <ChainProgress
          step={state.step === "confirmed" ? "idle" : state.step}
          signer={chainSigner}
          txHash={state.txHash}
          {...(state.failedAt !== undefined ? { failedAt: state.failedAt } : {})}
          {...(state.failure
            ? {
                error: state.failure.error,
                moved: state.failure.moved,
                cancelled: state.failure.cancelled,
              }
            : {})}
          mock={mock}
        />
        {receipt}
      </form>
    </section>
  );
}
