"use client";

/**
 * The merchant's identity in the console.
 *
 * - Mock backend: a fixed placeholder address and a signer that signs nothing.
 * - Smart-account backend: a testnet G-address key made in this browser and kept in its
 *   localStorage ("demo merchant key"). It signs captures and releases as the hold rule's
 *   `Delegated` signer. Testnet only; there is no merchant sign-in yet (docs/LIMITATIONS.md).
 */
import { useCallback, useEffect, useState } from "react";
import { errorText } from "@/lib/arrha/action";
import { config } from "@/lib/arrha/config";
import { mockMerchantSigner } from "@/lib/arrha/mock-merchant";
import type { MerchantSigner } from "@/lib/arrha/types";
import type { TestnetMerchant } from "./testnet-merchant";

/** MOCK: the demo merchant's placeholder settlement address. */
export const DEMO_MERCHANT = "GDEMOHOTELGALATAFRONTDESKXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX";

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
  // Loaded with import(): the key and its signer need the Stellar SDK, which the mock never loads.
  const [merchant, setMerchant] = useState<TestnetMerchant | null>(null);
  const [ready, setReady] = useState<boolean | null>(null);
  const [settingUp, setSettingUp] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!onChain) return;
    let live = true;
    import("./testnet-merchant")
      .then(({ testnetMerchant }) => {
        const m = testnetMerchant();
        if (live) setMerchant(m);
        return m.checkReady();
      })
      .then(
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
  }, [onChain]);

  const setup = useCallback(() => {
    if (!merchant) return;
    setSettingUp(true);
    setError(null);
    merchant
      .setup()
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
  }, [merchant]);

  if (!onChain) {
    return { kind: "mock", address: DEMO_MERCHANT, signer: mockMerchantSigner(DEMO_MERCHANT) };
  }
  return {
    kind: "testnet",
    address: merchant?.address ?? null,
    signer: merchant?.signer ?? null,
    ready,
    settingUp,
    error,
    setup,
  };
}
