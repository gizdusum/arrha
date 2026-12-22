"use client";

import { useRef } from "react";
import { ArriWorkGhost } from "@/components/arri/arri-work-ghost";
import { ChainProgress } from "@/components/ui";
import type { PayerSigner } from "@/lib/arrha";
import type { ExpectedCall } from "@/lib/arrha/types";
import { useChainAction } from "../(app)/wallet/use-chain-action";

const NO_CALL: ExpectedCall = { contractId: "", functionName: "", args: [], hostFunction: "" };

interface Pending {
  resolve: () => void;
  reject: (e: Error) => void;
}

/**
 * Arri at work, driven by hand: the wallet's real action hook with a stand-in passkey and a
 * stand-in network, each answered by a button. The e2e tests use it to check that Arri never
 * covers the device's passkey prompt, which the offline demo does not have.
 */
export function ArriWorkDemo() {
  const { state, run, reset } = useChainAction();
  const passkey = useRef<Pending | null>(null);
  const network = useRef<Pending | null>(null);
  const wait = (slot: { current: Pending | null }) =>
    new Promise<void>((resolve, reject) => {
      slot.current = { resolve, reject };
    });
  const sign = async () => {
    await wait(passkey);
    return { func: "", auth: [] };
  };
  const signer: PayerSigner = {
    address: "",
    signHoldRule: sign,
    signSpend: sign,
    signRemoveRule: sign,
  };
  const start = () => {
    void run(
      async (track) => {
        await track(signer).signSpend("", "", 0n, NO_CALL);
        await wait(network);
      },
      { arri: { kind: "send", signer: "passkey" } },
    );
  };
  return (
    <div className="ds-stack">
      <div className="ds-row">
        <button type="button" className="btn btn-primary" onClick={start}>
          Send with a passkey
        </button>
        <button type="button" className="btn" onClick={() => passkey.current?.resolve()}>
          The passkey signs
        </button>
        <button type="button" className="btn" onClick={() => network.current?.resolve()}>
          The network answers
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => network.current?.reject(new Error("The network refused it."))}
        >
          The network refuses
        </button>
        <button type="button" className="btn btn-ghost" onClick={reset}>
          Reset
        </button>
      </div>
      <ChainProgress
        step={state.step}
        signer="passkey"
        {...(state.failedAt !== undefined ? { failedAt: state.failedAt } : {})}
        {...(state.failure ? { error: state.failure.error, moved: state.failure.moved } : {})}
      />
      <ArriWorkGhost />
    </div>
  );
}
