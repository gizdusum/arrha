"use client";

import { useCallback, useEffect, useState } from "react";
import type { PayerSigner } from "@/lib/arrha/types";

/**
 * Guest wallet session. Two modes:
 * - "passkey": a real smart account on testnet (smart-account-kit).
 * - "demo": MOCK. A made-up C-address so the flow can be clicked through
 *   without a passkey. It cannot sign anything.
 */
export type WalletSession =
  | { mode: "passkey"; address: string; credentialId: string }
  | { mode: "demo"; address: string };

const KEY = "arrha.wallet-session.v1";

export function useWallet() {
  const [session, setSession] = useState<WalletSession | null>(null);
  const [busy, setBusy] = useState<null | "create" | "connect" | "demo">(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      try {
        setSession(JSON.parse(raw) as WalletSession);
      } catch {
        window.localStorage.removeItem(KEY);
      }
    }
    setReady(true);
  }, []);

  const save = (s: WalletSession | null) => {
    if (s) window.localStorage.setItem(KEY, JSON.stringify(s));
    else window.localStorage.removeItem(KEY);
    setSession(s);
  };

  const run = async (kind: "create" | "connect" | "demo", fn: () => Promise<WalletSession | null>) => {
    setBusy(kind);
    setError(null);
    try {
      const s = await fn();
      if (s) save(s);
      else setError("No passkey wallet found on this device.");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const create = useCallback(
    () =>
      run("create", async () => {
        const { createPasskeyWallet } = await import("./smart-account");
        const w = await createPasskeyWallet(`guest-${new Date().toISOString().slice(0, 10)}`);
        return { mode: "passkey", address: w.contractId, credentialId: w.credentialId };
      }),
    [],
  );

  const connect = useCallback(
    () =>
      run("connect", async () => {
        const { connectPasskeyWallet } = await import("./smart-account");
        const w = await connectPasskeyWallet(true);
        return w ? { mode: "passkey", address: w.contractId, credentialId: w.credentialId } : null;
      }),
    [],
  );

  const startDemo = useCallback(
    () =>
      run("demo", async () => {
        const { StrKey } = await import("@stellar/stellar-sdk");
        const bytes = new Uint8Array(32);
        crypto.getRandomValues(bytes);
        return { mode: "demo", address: StrKey.encodeContract(bytes) };
      }),
    [],
  );

  const disconnect = useCallback(async () => {
    if (session?.mode === "passkey") {
      const { disconnectPasskeyWallet } = await import("./smart-account");
      await disconnectPasskeyWallet().catch(() => {});
    }
    save(null);
  }, [session]);

  const signer = useCallback(async (): Promise<PayerSigner | null> => {
    if (!session) return null;
    if (session.mode === "passkey") {
      const { passkeySigner } = await import("./smart-account");
      return passkeySigner(session.address);
    }
    const cannotSign = () => Promise.reject(new Error("Demo wallet cannot sign (mock)"));
    return {
      address: session.address,
      addHoldRule: cannotSign,
      executeTransfer: cannotSign,
      signAuthEntry: cannotSign,
    };
  }, [session]);

  return { session, ready, busy, error, create, connect, startDemo, disconnect, signer };
}
