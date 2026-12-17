"use client";

/**
 * The merchant's identity in the console.
 *
 * - Mock backend: a fixed placeholder address and a signer that signs nothing.
 * - Smart-account backend: a testnet G-address key made in this browser and kept in its
 *   localStorage ("demo merchant key"). It signs captures and releases as the hold rule's
 *   `Delegated` signer. Testnet only; there is no merchant sign-in yet (docs/LIMITATIONS.md).
 */
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { getChainReader } from "@/lib/arrha";
import { errorText } from "@/lib/arrha/action";
import {
  keypairMerchantSigner,
  merchantReady,
  setupMerchantAccount,
} from "@/lib/arrha/chain/merchant";
import { config } from "@/lib/arrha/config";
import { mockMerchantSigner } from "@/lib/arrha/mock-backend";
import type { MerchantSigner } from "@/lib/arrha/types";

/** MOCK: the demo merchant's placeholder settlement address. */
export const DEMO_MERCHANT = "GDEMOHOTELGALATAFRONTDESKXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX";

const KEY = "arrha.demo-merchant-key.v1";

function loadOrCreateKey(): Keypair {
  const saved = window.localStorage.getItem(KEY);
  if (saved && StrKey.isValidEd25519SecretSeed(saved)) return Keypair.fromSecret(saved);
  const kp = Keypair.random();
  window.localStorage.setItem(KEY, kp.secret());
  return kp;
}

let keyCache: Keypair | null = null;
const noSubscribe = () => () => undefined;

function useMerchantKey(enabled: boolean): Keypair | null {
  return useSyncExternalStore(
    noSubscribe,
    () => (enabled ? (keyCache ??= loadOrCreateKey()) : null),
    () => null,
  );
}

export type MerchantState =
  | { kind: "mock"; address: string; signer: MerchantSigner }
  | {
      kind: "testnet";
      address: string | null;
      signer: MerchantSigner | null;
      /** null while checking, then whether the account can receive captures. */
      ready: boolean | null;
      settingUp: boolean;
      error: string | null;
      setup: () => void;
    };

export function useMerchant(): MerchantState {
  const onChain = config.backend === "smart-account";
  const kp = useMerchantKey(onChain);
  const [ready, setReady] = useState<boolean | null>(null);
  const [settingUp, setSettingUp] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!kp) return;
    let live = true;
    merchantReady(getChainReader(), kp.publicKey(), config.usdcAsset).then(
      (ok) => {
        if (live) setReady(ok);
      },
      (e: unknown) => {
        if (live) setError(errorText(e));
      },
    );
    return () => {
      live = false;
    };
  }, [kp]);

  const setup = useCallback(() => {
    if (!kp) return;
    setSettingUp(true);
    setError(null);
    setupMerchantAccount(getChainReader(), kp, config.usdcAsset)
      .then(
        () => {
          setReady(true);
        },
        (e: unknown) => {
          setError(`Merchant setup failed: ${errorText(e)}`);
        },
      )
      .finally(() => {
        setSettingUp(false);
      });
  }, [kp]);

  if (!onChain) {
    return { kind: "mock", address: DEMO_MERCHANT, signer: mockMerchantSigner(DEMO_MERCHANT) };
  }
  return {
    kind: "testnet",
    address: kp?.publicKey() ?? null,
    signer: kp ? keypairMerchantSigner(kp, config.networkPassphrase) : null,
    ready,
    settingUp,
    error,
    setup,
  };
}
