"use client";

import { useRef, useState } from "react";
import { beginArriWork, type ArriWorkHandle } from "@/components/arri/arri-work";
import {
  ChainProgress,
  ConfirmAction,
  Receipt,
  ProofLink,
  StatusPill,
  type ChainSigner,
} from "@/components/ui";
import { requireBackend } from "@/components/use-action";
import type { HoldRecord, PayerSigner } from "@/lib/arrha";
import { useHoldBackend } from "@/lib/arrha/react";
import { useT } from "@/lib/i18n/client";
import { msg } from "@/lib/i18n/translate";
import { RemoveRunError, removeEach } from "@/lib/arrha/remove-closed";
import { reportSigned } from "./use-chain-action";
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
  const t = useT();
  const backend = useHoldBackend();
  const mock = backend?.isMock ?? false;
  const [state, setState] = useState<Removal>({ step: "idle" });
  const trigger = useRef<HTMLButtonElement>(null);
  const count = closed.length;

  const remove = async () => {
    // A snapshot: the list refreshes while the removals land.
    const queue = closed.map((h) => h.id);
    const total = queue.length;
    let lastHash: string | null = null;
    setState({ step: "removing", done: 0, total, signed: false });
    // One passkey per hold: Arri comes after each signature and leaves for the next prompt.
    const arri: { work: ArriWorkHandle | null } = {
      work: chainSigner === "passkey" ? null : beginArriWork("remove"),
    };
    try {
      const b = requireBackend(backend);
      const s = await signer();
      if (!s) throw new Error(msg("Open your wallet first"));
      let done = 0;
      const tracked = reportSigned(s, () => {
        arri.work ??= beginArriWork("remove");
        setState({ step: "removing", done, total, signed: true });
      });
      const removed = await removeEach(
        queue,
        async (id) => {
          const res = await b.removeClosedHold(id, tracked);
          lastHash = res.txHash;
        },
        (n) => {
          done = n;
          if (chainSigner === "passkey" && n < total) {
            arri.work?.stop();
            arri.work = null;
          }
          setState({ step: "removing", done: n, total, signed: false });
        },
      );
      arri.work?.done();
      setState({ step: "finished", removed, tx: mock ? null : lastHash });
    } catch (e) {
      arri.work?.fail();
      const removed = e instanceof RemoveRunError ? e.removed : 0;
      const cause = e instanceof RemoveRunError ? (e.cause ?? e) : e;
      const f = actionFailure(cause, {}, t);
      setState({
        step: "failed",
        removed,
        total,
        failure: {
          ...f,
          error: `${t("Removed {done} of {total}.", { done: removed, total })} ${f.cancelled ? t("Approval cancelled.") : f.error}`,
          moved: t("No funds moved."),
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
        <h2 id="closed-title">{t("Closed holds ({count})", { count })}</h2>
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
                    <StatusPill status={h.status} captured={h.captured} />
                  </div>
                </div>
                <p className="small">{closedOutcome(h, t)}</p>
                {tx && <ProofLink hash={tx} />}
              </li>
            );
          })}
        </ul>
      )}

      {count > 0 && (state.step === "idle" || state.step === "finished") && (
        <div className="hold-actions removal">
          <button ref={trigger} className="btn" onClick={() => setState({ step: "confirm" })}>
            {t(count === 1 ? "Remove {count} closed hold" : "Remove {count} closed holds", {
              count,
            })}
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
                ? t("Removing {n} of {total}…", {
                    n: Math.min(state.done + 1, state.total),
                    total: state.total,
                  })
                : null
            }
          >
            <p className="fineprint">
              {t("Each one frees a hold slot.")}{" "}
              {t(
                mock
                  ? "In the offline demo nothing is signed."
                  : count === 1
                    ? "Your passkey asks once; Arrha pays the network fees."
                    : "Your passkey asks {count} times, once per hold; Arrha pays the network fees.",
                { count },
              )}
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
        {t(
          "Removing a closed hold tidies your wallet and makes room for new ones. Nothing moves. Active holds cannot be removed.",
        )}
      </p>
    </section>
  );
}
