"use client";

import { useRef, useState } from "react";
import {
  ChainProgress,
  ConfirmAction,
  Receipt,
  StatusPill,
  TxLink,
  type ChainSigner,
} from "@/components/ui";
import { requireBackend } from "@/components/use-action";
import { MAX_HOLDS_PER_ACCOUNT, type HoldRecord, type PayerSigner } from "@/lib/arrha";
import { useHoldBackend } from "@/lib/arrha/react";
import { RemoveRunError, removeEach } from "@/lib/arrha/remove-closed";
import { actionFailure, closedOutcome, type Failure } from "./wallet-copy";

/** Holds whose rule may be removed: the policy refuses it while a hold is active. */
export const CLOSED: ReadonlySet<HoldRecord["status"]> = new Set([
  "captured",
  "released",
  "expired",
]);

type Removal =
  | { step: "idle" }
  | { step: "confirm" }
  | { step: "removing"; done: number; total: number; signed: boolean }
  | { step: "finished"; removed: number; tx: string | null }
  | { step: "failed"; removed: number; total: number; failure: Failure };

/** The last transaction of a hold, for its row (audit C-02). */
const lastTx = (h: HoldRecord) => [...h.events].reverse().find((e) => e.txHash)?.txHash ?? null;

/**
 * Closed holds keep their rule on the wallet, and a wallet stores at most 14 holds. Removing
 * them is one `remove_context_rule` per hold: a Stellar transaction carries one contract call,
 * and the relay checks and pays for one call at a time, so each removal is its own passkey
 * signature. A failure stops the run and says how many were removed. Shown only when there is
 * something to remove (audit W-06); the slot count lives in the active holds header.
 */
export function ClosedHolds({
  closed,
  signer,
  chainSigner,
}: {
  closed: HoldRecord[];
  signer: () => Promise<PayerSigner | null>;
  chainSigner: ChainSigner;
}) {
  const backend = useHoldBackend();
  const mock = backend?.isMock ?? false;
  const [state, setState] = useState<Removal>({ step: "idle" });
  const trigger = useRef<HTMLButtonElement>(null);
  const count = closed.length;
  const plural = (n: number) => (n === 1 ? "hold" : "holds");

  const remove = async () => {
    // A snapshot: the list refreshes while the removals land.
    const queue = closed.map((h) => h.id);
    const total = queue.length;
    let lastHash: string | null = null;
    setState({ step: "removing", done: 0, total, signed: false });
    try {
      const b = requireBackend(backend);
      const s = await signer();
      if (!s) throw new Error("Open your wallet first");
      let done = 0;
      const tracked: PayerSigner = {
        ...s,
        signRemoveRule: async (ruleId, expected) => {
          const r = await s.signRemoveRule(ruleId, expected);
          setState({ step: "removing", done, total, signed: true });
          return r;
        },
      };
      const removed = await removeEach(
        queue,
        async (id) => {
          const res = await b.removeClosedHold(id, tracked);
          lastHash = res.txHash;
        },
        (n) => {
          done = n;
          setState({ step: "removing", done: n, total, signed: false });
        },
      );
      setState({ step: "finished", removed, tx: mock ? null : lastHash });
    } catch (e) {
      const removed = e instanceof RemoveRunError ? e.removed : 0;
      const cause = e instanceof RemoveRunError ? (e.cause ?? e) : e;
      const f = actionFailure(cause, {});
      setState({
        step: "failed",
        removed,
        total,
        failure: {
          ...f,
          error: `Removed ${String(removed)} of ${String(total)}. ${f.cancelled ? "Approval cancelled." : f.error}`,
          moved: "No funds moved.",
          cancelled: false,
        },
      });
    }
  };

  if (count === 0 && state.step !== "finished") return null;

  const removing = state.step === "removing";
  return (
    <section className="card" aria-labelledby="closed-title">
      <header className="card-head">
        <h2 id="closed-title">Closed holds ({count})</h2>
      </header>
      {count > 0 && (
        <ul className="hold-list">
          {closed.map((h) => {
            const tx = mock ? null : lastTx(h);
            return (
              <li key={h.id} className="hold" data-testid="closed-hold">
                <div className="hold-main">
                  <div>
                    <p className="hold-ref">{h.merchantName}</p>
                    <p className="muted small">{h.reference}</p>
                  </div>
                  <div className="hold-figs">
                    <StatusPill status={h.status} />
                  </div>
                </div>
                <p className="small">{closedOutcome(h)}</p>
                {tx && <TxLink hash={tx} />}
              </li>
            );
          })}
        </ul>
      )}

      {count > 0 && (state.step === "idle" || state.step === "finished") && (
        <div className="hold-actions removal">
          <button ref={trigger} className="btn" onClick={() => setState({ step: "confirm" })}>
            Remove {count} closed {plural(count)}
          </button>
        </div>
      )}

      {(state.step === "confirm" || removing || state.step === "failed") && count > 0 && (
        <div className="removal">
          <ConfirmAction
            kind="remove"
            count={count}
            onConfirm={() => void remove()}
            onBack={() => {
              setState({ step: "idle" });
              window.setTimeout(() => trigger.current?.focus(), 0);
            }}
            busyLabel={
              removing
                ? `Removing ${String(Math.min(state.done + 1, state.total))} of ${String(state.total)}…`
                : null
            }
          >
            <p className="fineprint">
              Each one frees a hold slot.{" "}
              {mock
                ? "In the offline demo nothing is signed."
                : `Your passkey asks ${count === 1 ? "once" : `${String(count)} times, once per hold`}; Arrha pays the network fees.`}
            </p>
            {removing && (
              <ChainProgress
                step={mock ? "signing" : state.signed ? "submitted" : "signing"}
                signer={chainSigner}
                mock={mock}
              />
            )}
            {state.step === "failed" && (
              <ChainProgress
                step="failed"
                signer={chainSigner}
                failedAt={0}
                error={state.failure.error}
                moved={state.failure.moved}
                mock={mock}
              />
            )}
          </ConfirmAction>
        </div>
      )}

      {state.step === "finished" && (
        <Receipt
          kind="remove"
          perspective="guest"
          count={state.removed}
          txHash={state.tx}
          mock={mock}
          onDismiss={() => setState({ step: "idle" })}
        />
      )}
      <p className="fineprint closed-note">
        Closed holds keep a rule on your wallet until removed, and a wallet holds at most{" "}
        {MAX_HOLDS_PER_ACCOUNT}. Active holds cannot be removed.
      </p>
    </section>
  );
}
