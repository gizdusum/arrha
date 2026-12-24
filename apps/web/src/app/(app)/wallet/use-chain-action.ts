"use client";

import { useCallback, useState } from "react";
import type { ArriWorkKind } from "@/components/arri/arri-lines";
import { beginArriWork, openPasskeyPrompt, type ArriWorkHandle } from "@/components/arri/arri-work";
import type { ChainSigner, ChainStep } from "@/components/ui";
import type { PayerSigner } from "@/lib/arrha";
import { useT } from "@/lib/i18n/client";
import type { T } from "@/lib/i18n/translate";
import { actionFailure, settledFailure, type Failure } from "./wallet-copy";

/** One guest action's progress, for `ChainProgress` (audit C-01, W-08). */
export interface ChainState {
  step: ChainStep;
  txHash: string | null;
  failedAt?: 0 | 1 | 2;
  failure?: Failure;
  /** When it failed (ms): an action of unknown fate is settled by a read long enough after. */
  failedOn?: number;
}

const IDLE: ChainState = { step: "idle", txHash: null };

/** A lost answer, once the chain read late enough does not show the action. */
export function settledState(state: ChainState, t: T): ChainState {
  const failure = state.failure ? settledFailure(state.failure, t) : null;
  return failure ? { ...state, failure } : IDLE;
}

/**
 * The same signer, reporting when the passkey has signed: from then on the call is with the
 * relay and the network. It signs exactly what the wrapped signer signs; nothing else changes.
 * Arri stays away until then: nothing may cover the device's passkey prompt.
 */
export function reportSigned(s: PayerSigner, signed: () => void): PayerSigner {
  const prompted = async <T>(sign: () => Promise<T>): Promise<T> => {
    const closed = openPasskeyPrompt();
    try {
      return await sign();
    } finally {
      closed();
    }
  };
  return {
    address: s.address,
    signHoldRule: async (params, expected) => {
      const r = await prompted(() => s.signHoldRule(params, expected));
      signed();
      return r;
    },
    signSpend: async (token, to, amount, expected) => {
      const r = await prompted(() => s.signSpend(token, to, amount, expected));
      signed();
      return r;
    },
    signRemoveRule: async (ruleId, expected) => {
      const r = await prompted(() => s.signRemoveRule(ruleId, expected));
      signed();
      return r;
    },
  };
}

/**
 * Runs a signed action through the five chain states. `run` never rejects: a failure lands in
 * `state.failure` (what happened, whether money moved, or a dismissed passkey).
 */
export function useChainAction() {
  const t = useT();
  const [state, setState] = useState<ChainState>(IDLE);

  const run = useCallback(
    async <T>(
      fn: (track: (s: PayerSigner) => PayerSigner) => Promise<T>,
      opts: {
        /** Arri's company during the wait: the kind of action, and who signs it. */
        arri: { kind: ArriWorkKind; signer: ChainSigner };
        /** The tx hash of the result, for the receipt. */
        hash?: (value: T) => string | null;
        /** Context for the failure text. */
        failure?: Parameters<typeof actionFailure>[1];
        /** Handle a failure yourself; return true to leave the progress idle. */
        intercept?: (e: unknown) => boolean;
      },
    ): Promise<{ ok: true; value: T } | { ok: false; pending: boolean }> => {
      const progress = { signed: false };
      // With a passkey, Arri starts once it has signed; with nothing to sign, at once.
      const arri: { work: ArriWorkHandle | null } = { work: null };
      if (opts.arri.signer !== "passkey") arri.work = beginArriWork(opts.arri.kind);
      setState({ step: "signing", txHash: null });
      const track = (s: PayerSigner) =>
        reportSigned(s, () => {
          progress.signed = true;
          arri.work ??= beginArriWork(opts.arri.kind);
          setState({ step: "submitted", txHash: null });
        });
      try {
        const value = await fn(track);
        arri.work?.done();
        setState({ step: "confirmed", txHash: opts.hash?.(value) ?? null });
        return { ok: true, value };
      } catch (e) {
        arri.work?.fail();
        if (opts.intercept?.(e)) {
          setState(IDLE);
          return { ok: false, pending: false };
        }
        const failure = actionFailure(e, opts.failure ?? {}, t);
        setState({
          step: "failed",
          txHash: null,
          failedAt: progress.signed ? 1 : 0,
          failure,
          failedOn: Date.now(),
        });
        return { ok: false, pending: failure.pending === true };
      }
    },
    [t],
  );

  const reset = useCallback(() => setState(IDLE), []);
  return { state, run, reset };
}
