"use client";

/**
 * The merchant's identity in the console.
 *
 * - Mock backend: a fixed placeholder address and a signer that signs nothing.
 * - Smart-account backend: a testnet G-address key made in this tab and kept in its
 *   sessionStorage ("demo merchant key"); closing the tab starts a new demo desk. It signs
 *   captures and releases as the hold rule's `Delegated` signer. Testnet only; there is no
 *   merchant sign-in yet (docs/LIMITATIONS.md).
 */
import { useCallback, useEffect, useState } from "react";
import { beginArriWork } from "@/components/arri/arri-work";
import { errorText } from "@/lib/arrha/action";
import { config } from "@/lib/arrha/config";
import { mockMerchantSigner } from "@/lib/arrha/mock-merchant";
import type { MerchantSigner } from "@/lib/arrha/types";
import { useT } from "@/lib/i18n/client";
import { msg } from "@/lib/i18n/translate";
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
      /** The page was reloaded in the middle of the setup, and it is not finished yet. */
      interrupted: boolean;
      error: string | null;
      setup: () => void;
      /**
       * Makes sure the desk's test account can receive captures, setting it up if it cannot yet
       * (the guided demo does this inline, so a fresh tab never dead-ends). Rejects on failure.
       */
      ensureReady: () => Promise<void>;
    };

interface ReadinessCheck {
  merchant: Promise<TestnetMerchant>;
  /** Rejects too when the merchant code fails to load. */
  ready: Promise<boolean>;
}

// Loaded with import(): the key and its signer need the Stellar SDK, which the mock never loads.
function startCheck(): ReadinessCheck {
  const merchant = import("./testnet-merchant").then(({ testnetMerchant }) => testnetMerchant());
  return { merchant, ready: merchant.then((m) => m.checkReady()) };
}

/**
 * On testnet the first check starts as soon as this module runs, before React hydrates: the desk
 * preloads the chunks (app/merchant/chain-preload.tsx), so the account read can start as soon as
 * they arrive instead of after hydration. The first desk to mount takes it; later mounts check
 * again, so a desk set up since then never sees a stale answer.
 */
let early: ReadinessCheck | null = null;
if (config.backend === "smart-account" && typeof window !== "undefined") {
  early = startCheck();
  early.ready.catch(() => undefined);
}

/** After a reload in the middle of a setup: looks again, since the first try may still land. */
const RECHECK_MS = 3_000;
const RECHECKS = 10;

export function useMerchant(): MerchantState {
  const t = useT();
  const onChain = config.backend === "smart-account";
  const [merchant, setMerchant] = useState<TestnetMerchant | null>(null);
  const [ready, setReady] = useState<boolean | null>(null);
  const [settingUp, setSettingUp] = useState(false);
  // Kept in English and said in the reader's language below, so switching it changes this too.
  const [error, setError] = useState<{ text: string; settingUp: boolean } | null>(null);

  useEffect(() => {
    if (!onChain) return;
    let live = true;
    const check = early ?? startCheck();
    early = null;
    check.merchant.then(
      (m) => {
        if (!live) return;
        setMerchant(m);
        // A setup begun on another screen of this page goes on; this one shows it and waits.
        const running = m.running();
        if (!running) return;
        setSettingUp(true);
        running
          .then(
            () => {
              if (live) setReady(true);
            },
            (e: unknown) => {
              if (live) setError({ text: errorText(e), settingUp: true });
            },
          )
          .finally(() => {
            if (live) setSettingUp(false);
          });
      },
      () => undefined, // reported through `ready`
    );
    check.ready.then(
      (ok) => {
        if (live) setReady(ok);
      },
      (e: unknown) => {
        if (live) setError({ text: errorText(e), settingUp: false });
      },
    );
    return () => {
      live = false;
    };
  }, [onChain]);

  const interrupted = merchant?.interrupted === true && ready === false && !settingUp;
  useEffect(() => {
    if (!merchant || !interrupted) return;
    let looks = 0;
    const timer = window.setInterval(() => {
      looks += 1;
      if (looks >= RECHECKS) window.clearInterval(timer);
      merchant.checkReady().then(
        (ok) => {
          if (ok) setReady(true);
        },
        () => undefined, // the next look, or the button, tells
      );
    }, RECHECK_MS);
    return () => window.clearInterval(timer);
  }, [merchant, interrupted]);

  const setup = useCallback(() => {
    if (!merchant) return;
    setSettingUp(true);
    setError(null);
    const arri = beginArriWork("setup", { say: true });
    merchant
      .setup()
      .then(
        () => {
          setReady(true);
          arri.done();
        },
        (e: unknown) => {
          arri.fail();
          setError({ text: errorText(e), settingUp: true });
        },
      )
      .finally(() => {
        setSettingUp(false);
      });
  }, [merchant]);

  const ensureReady = useCallback(async (): Promise<void> => {
    if (ready === true) return;
    if (!merchant) throw new Error(msg("The front desk is still loading. Try again in a moment."));
    if (ready === null && (await merchant.checkReady())) {
      setReady(true);
      return;
    }
    setSettingUp(true);
    setError(null);
    try {
      await merchant.setup();
      setReady(true);
    } finally {
      setSettingUp(false);
    }
  }, [merchant, ready]);

  if (!onChain) {
    return { kind: "mock", address: DEMO_MERCHANT, signer: mockMerchantSigner(DEMO_MERCHANT) };
  }
  return {
    kind: "testnet",
    address: merchant?.address ?? null,
    signer: merchant?.signer ?? null,
    ready,
    settingUp,
    interrupted: interrupted && error === null,
    error:
      error === null
        ? null
        : error.settingUp
          ? t("Merchant setup failed: {error}", { error: t.message(error.text) })
          : t.message(error.text),
    setup,
    ensureReady,
  };
}
