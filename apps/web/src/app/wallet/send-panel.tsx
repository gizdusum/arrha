"use client";

import { useId, useRef, useState } from "react";
import {
  ChainProgress,
  Receipt,
  chainBusy,
  chainButtonLabel,
  type ChainSigner,
} from "@/components/ui";
import { requireBackend } from "@/components/use-action";
import { HOLD_TOKEN, formatUsdc, parseUsdc, type HoldRecord, type PayerSigner } from "@/lib/arrha";
import { useHoldBackend } from "@/lib/arrha/react";
import { useChainAction } from "./use-chain-action";
import { heldRefusal, isHeldRefusal, shortAddress } from "./wallet-copy";

/**
 * Payer spend, collapsed behind "Send USDC" (audit W-06). Always routed through the account's
 * `execute` (see PayerSigner), and it can never reach held funds: the backend refuses it from
 * the chain's held total, and the wallet's guard would refuse it on chain too. That refusal is
 * the clearest proof the hold works, so it gets its own panel (W-09).
 */
export function SendPanel({
  signer,
  chainSigner,
  free,
  active,
}: {
  signer: () => Promise<PayerSigner | null>;
  chainSigner: ChainSigner;
  free: bigint | null;
  active: HoldRecord[];
}) {
  const backend = useHoldBackend();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [refused, setRefused] = useState<bigint | null>(null);
  const [sent, setSent] = useState<{ amount: bigint; to: string; tx: string | null } | null>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const { state, run, reset } = useChainAction();
  const busy = chainBusy(state.step);
  const mock = backend?.isMock ?? false;

  const submit = () => {
    setSent(null);
    setRefused(null);
    let value = 0n;
    const target = to.trim();
    void run(
      async (track) => {
        value = parseUsdc(amount);
        const b = requireBackend(backend);
        const s = await signer();
        if (!s) throw new Error("Open your wallet first");
        const res = await b.payerTransfer(track(s), HOLD_TOKEN, target, value);
        return res.txHash;
      },
      {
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

  if (!open) {
    return (
      <div className="send-closed">
        <button
          className="btn btn-block"
          aria-expanded="false"
          aria-controls={`${id}-form`}
          onClick={() => setOpen(true)}
        >
          Send USDC
        </button>
        {sent && (
          <Receipt
            kind="send"
            perspective="guest"
            amount={sent.amount}
            counterparty={shortAddress(sent.to)}
            txHash={sent.tx}
            mock={mock}
            onDismiss={() => setSent(null)}
          />
        )}
      </div>
    );
  }

  const refusal = refused !== null && free !== null ? heldRefusal(free, active) : null;

  return (
    <section className="card" aria-labelledby={`${id}-title`}>
      <header className="card-head">
        <h2 id={`${id}-title`}>Send USDC</h2>
        <button
          className="btn btn-ghost"
          aria-expanded="true"
          aria-controls={`${id}-form`}
          onClick={() => {
            setOpen(false);
            setRefused(null);
          }}
          disabled={busy}
        >
          Close
        </button>
      </header>
      <form
        id={`${id}-form`}
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label>
          To (G… or C… address)
          <input
            value={to}
            onChange={(e) => setTo(e.target.value)}
            required
            spellCheck={false}
            autoComplete="off"
          />
        </label>
        <div className="send-amount">
          <label htmlFor={`${id}-amount`}>Amount (USDC)</label>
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
              aria-label="Send amount (USDC)"
              aria-describedby={`${id}-free`}
            />
            <button
              type="button"
              className="btn"
              disabled={free === null || free <= 0n || busy}
              onClick={() => {
                if (free !== null) setAmount(formatUsdc(free).replace(/,/g, ""));
                setRefused(null);
                amountRef.current?.focus();
              }}
            >
              Max
            </button>
          </div>
          <p className="fineprint" id={`${id}-free`}>
            {free === null
              ? "Loading what you can send…"
              : `Up to ${formatUsdc(free)} USDC free to send. Held USDC stays put.`}
          </p>
        </div>

        {refusal && (
          <div className="refusal" role="alert" data-testid="send-refused">
            <span className="refusal-mark" aria-hidden="true" />
            <div>
              <p className="refusal-title">
                {formatUsdc(refused ?? 0n)} USDC would reach into held funds. {refusal.title}
              </p>
              <p className="refusal-detail">{refusal.detail}</p>
              <p className="refusal-moved">{refusal.moved}</p>
              {free !== null && free > 0n && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setAmount(formatUsdc(free).replace(/,/g, ""));
                    setRefused(null);
                    amountRef.current?.focus();
                  }}
                >
                  Send {formatUsdc(free)} instead
                </button>
              )}
            </div>
          </div>
        )}

        <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
          {chainButtonLabel(state.step, "Send", chainSigner)}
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
        {sent && (
          <Receipt
            kind="send"
            perspective="guest"
            amount={sent.amount}
            counterparty={shortAddress(sent.to)}
            txHash={sent.tx}
            mock={mock}
            onDismiss={() => setSent(null)}
          />
        )}
      </form>
    </section>
  );
}
