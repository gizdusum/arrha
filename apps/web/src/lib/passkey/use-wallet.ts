"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import { z } from "zod";
import { walletErrorText } from "@/app/(app)/wallet/wallet-copy";
import { errorText } from "@/lib/arrha/action";
import type { PayerSigner } from "@/lib/arrha/types";

/**
 * Guest wallet session. Two modes:
 * - "passkey": a real smart account on testnet (smart-account-kit).
 * - "demo": MOCK. A made-up C-address so the flow can be clicked through
 *   without a passkey. It cannot sign anything.
 */
const WalletSessionSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("passkey"), address: z.string(), credentialId: z.string() }),
  z.object({ mode: z.literal("demo"), address: z.string() }),
]);
export type WalletSession = z.infer<typeof WalletSessionSchema>;

type BusyKind = "create" | "connect" | "demo" | "drip";

const KEY = "arrha.wallet-session.v1";

// The session lives in localStorage; React reads it as an external store. Snapshots are cached
// by the raw string so React sees a stable value between changes.
const listeners = new Set<() => void>();
let cache: { raw: string | null; session: WalletSession | null } | null = null;

function readSession(): WalletSession | null {
  const raw = window.localStorage.getItem(KEY);
  if (cache?.raw === raw) return cache.session;
  const parsed = raw === null ? null : WalletSessionSchema.safeParse(safeJson(raw));
  const session = parsed?.success ? parsed.data : null;
  if (raw !== null && !session) window.localStorage.removeItem(KEY);
  cache = { raw, session };
  return session;
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeSession(s: WalletSession | null) {
  if (s) window.localStorage.setItem(KEY, JSON.stringify(s));
  else window.localStorage.removeItem(KEY);
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** `undefined` during server render and hydration: the session is not known yet. */
function useSession(): WalletSession | null | undefined {
  return useSyncExternalStore(subscribe, readSession, () => undefined);
}

export function useWallet() {
  const stored = useSession();
  const session = stored ?? null;
  const [busy, setBusy] = useState<BusyKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** The faucet served this wallet in this tab: it serves each wallet once (audit W-12). */
  const [dripped, setDripped] = useState(false);

  /** Never rejects: a failure ends up in `error`, which the Connect card shows. */
  const run = useCallback((kind: BusyKind, fn: () => Promise<WalletSession | null>) => {
    setBusy(kind);
    setError(null);
    fn()
      .then(
        (s) => {
          if (s) writeSession(s);
          else setError("No passkey wallet found on this device.");
        },
        (e: unknown) => {
          setError(
            kind === "connect" || kind === "create" ? walletErrorText(e, kind) : errorText(e),
          );
        },
      )
      .finally(() => {
        setBusy(null);
      });
  }, []);

  /** Test USDC from the faucet; only for wallets this app's relay deployed, once each. */
  const drip = useCallback(() => {
    const address = session?.mode === "passkey" ? session.address : null;
    if (!address) return;
    setBusy("drip");
    setError(null);
    setNotice(null);
    import("@/lib/arrha/chain/instances")
      .then(({ getRelayClient }) => getRelayClient().drip(address))
      .then(
        () => {
          setDripped(true);
          setNotice("Test USDC is on its way to your wallet.");
        },
        (e: unknown) => {
          setError(`The test USDC faucet failed: ${errorText(e)}`);
        },
      )
      .finally(() => {
        setBusy(null);
      });
  }, [session]);

  const create = useCallback(() => {
    run("create", async () => {
      const { createPasskeyWallet } = await import("./smart-account");
      const w = await createPasskeyWallet(`guest-${new Date().toISOString().slice(0, 10)}`);
      // Fund the new wallet with test USDC. A faucet failure must not lose the wallet.
      if (!w.registered) {
        // The relay did not record this deployment (sent elsewhere, or before a restart).
        setNotice("Wallet created. This server's test USDC faucet cannot serve it.");
      } else {
        try {
          const { getRelayClient } = await import("@/lib/arrha/chain/instances");
          await getRelayClient().drip(w.contractId);
          setDripped(true);
          setNotice("Wallet created. 50 test USDC are on the way.");
        } catch (e) {
          setNotice(`Wallet created, but the test USDC faucet failed: ${errorText(e)}`);
        }
      }
      return { mode: "passkey", address: w.contractId, credentialId: w.credentialId };
    });
  }, [run]);

  const connect = useCallback(() => {
    run("connect", async () => {
      const { connectPasskeyWallet } = await import("./smart-account");
      const w = await connectPasskeyWallet();
      return { mode: "passkey", address: w.contractId, credentialId: w.credentialId };
    });
  }, [run]);

  const startDemo = useCallback(() => {
    run("demo", async () => {
      const { StrKey } = await import("@stellar/stellar-sdk");
      const bytes = new Uint8Array(32);
      crypto.getRandomValues(bytes);
      return { mode: "demo", address: StrKey.encodeContract(bytes) };
    });
  }, [run]);

  /** Signs out here at once; a failure to clear the kit's stored passkey session is shown. */
  const disconnect = useCallback(() => {
    const wasPasskey = session?.mode === "passkey";
    writeSession(null);
    setError(null);
    setNotice(null);
    setDripped(false);
    if (!wasPasskey) return;
    import("./smart-account")
      .then(({ disconnectPasskeyWallet }) => disconnectPasskeyWallet())
      .catch((e: unknown) => {
        setError(`Signed out, but the saved passkey session could not be cleared: ${errorText(e)}`);
      });
  }, [session]);

  const signer = useCallback(async (): Promise<PayerSigner | null> => {
    if (!session) return null;
    if (session.mode === "passkey") {
      const { passkeySigner } = await import("./smart-account");
      return passkeySigner(session.address, session.credentialId);
    }
    const cannotSign = () => Promise.reject(new Error("Demo wallet cannot sign (mock)"));
    return {
      address: session.address,
      signHoldRule: cannotSign,
      signSpend: cannotSign,
      signRemoveRule: cannotSign,
    };
  }, [session]);

  return {
    session,
    ready: stored !== undefined,
    busy,
    error,
    notice,
    dripped,
    create,
    drip,
    connect,
    startDemo,
    disconnect,
    signer,
  };
}
