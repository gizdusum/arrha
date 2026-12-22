"use client";

import { useCallback, useState } from "react";
import type { ChainStep } from "@/components/ui";
import type { PayerSigner } from "@/lib/arrha";
import { useT } from "@/lib/i18n/client";
import { actionFailure, type Failure } from "./wallet-copy";

/** One guest action's progress, for `ChainProgress` (audit C-01, W-08). */
export interface ChainState {
  step: ChainStep;
  txHash: string | null;
  failedAt?: 0 | 1 | 2;
  failure?: Failure;
}

const IDLE: ChainState = { step: "idle", txHash: null };

/**
 * The same signer, reporting when the passkey has signed: from then on the call is with the
 * relay and the network. It signs exactly what the wrapped signer signs; nothing else changes.
 */
function reportSigned(s: PayerSigner, signed: () => void): PayerSigner {
  return {
    address: s.address,
    signHoldRule: async (params, expected) => {
      const r = await s.signHoldRule(params, expected);
      signed();
      return r;
    },
    signSpend: async (token, to, amount, expected) => {
      const r = await s.signSpend(token, to, amount, expected);
      signed();
      return r;
    },
    signRemoveRule: async (ruleId, expected) => {
      const r = await s.signRemoveRule(ruleId, expected);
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
        /** The tx hash of the result, for the receipt. */
        hash?: (value: T) => string | null;
        /** Context for the failure text. */
        failure?: Parameters<typeof actionFailure>[1];
        /** Handle a failure yourself; return true to leave the progress idle. */
        intercept?: (e: unknown) => boolean;
      } = {},
    ): Promise<{ ok: true; value: T } | { ok: false }> => {
      const progress = { signed: false };
      setState({ step: "signing", txHash: null });
      const track = (s: PayerSigner) =>
        reportSigned(s, () => {
          progress.signed = true;
          setState({ step: "submitted", txHash: null });
        });
      try {
        const value = await fn(track);
        setState({ step: "confirmed", txHash: opts.hash?.(value) ?? null });
        return { ok: true, value };
      } catch (e) {
        if (opts.intercept?.(e)) setState(IDLE);
        else
          setState({
            step: "failed",
            txHash: null,
            failedAt: progress.signed ? 1 : 0,
            failure: actionFailure(e, opts.failure ?? {}, t),
          });
        return { ok: false };
      }
    },
    [t],
  );

  const reset = useCallback(() => setState(IDLE), []);
  return { state, run, reset };
}
