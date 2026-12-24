"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { z } from "zod";
import { beginArriWork, openPasskeyPrompt, type ArriWorkHandle } from "@/components/arri/arri-work";
import { walletErrorText } from "@/app/(app)/wallet/wallet-copy";
import { errorText } from "@/lib/arrha/action";
import { config } from "@/lib/arrha/config";
import { unanswered } from "@/lib/arrha/sent";
import { FAUCET_ALREADY_HAD, FAUCET_NO_ANSWER, isFaucetAlreadyGiven } from "./faucet";
import { passkeyName } from "./passkey-name";
import { isStaleWalletError } from "./stale-wallet";
import { useT } from "@/lib/i18n/client";
import { msg } from "@/lib/i18n/translate";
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

/** One sign-in, told how to say that the passkey prompt has answered. */
type RunWallet = (passkeyDone: () => void) => Promise<WalletSession | null>;

type BusyKind = "create" | "connect" | "demo" | "drip";

const KEY = "arrha.wallet-session.v1";
/**
 * The address of a saved wallet the current factory does not vouch for (`stale-wallet.ts`).
 * Kept so a reload shows the "new wallet" card at once instead of the old account.
 */
const STALE_KEY = "arrha.wallet-stale.v1";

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

function readStale(): string | null {
  return window.localStorage.getItem(STALE_KEY);
}

function writeStale(address: string | null) {
  if (address) window.localStorage.setItem(STALE_KEY, address);
  else window.localStorage.removeItem(STALE_KEY);
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY || e.key === STALE_KEY) listener();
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
  const t = useT();
  const stored = useSession();
  const session = stored ?? null;
  const staleAddress = useSyncExternalStore(subscribe, readStale, () => null);
  /** The saved passkey wallet is from the retired factory: offer a new one, not the account. */
  const stale = session?.mode === "passkey" && staleAddress === session.address;
  const [busy, setBusy] = useState<BusyKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** When the passkey prompt of the current create or connect resolved (WalletGhost's clock). */
  const [passkeyAt, setPasskeyAt] = useState<number | null>(null);
  /** The faucet served this wallet in this tab: it serves each wallet once (audit W-12). */
  const [dripped, setDripped] = useState(false);

  /** Never rejects: a failure ends up in `error`, which the Connect card shows. */
  const run = useCallback(
    (kind: BusyKind, fn: RunWallet) => {
      setBusy(kind);
      setError(null);
      setPasskeyAt(null);
      // The passkey prompt opens in here: Arri comes only once it has answered.
      const promptClosed = openPasskeyPrompt();
      const arri: { work: ArriWorkHandle | null } = { work: null };
      fn(() => {
        setPasskeyAt(Date.now());
        promptClosed();
        if (kind === "create" || kind === "connect") arri.work = beginArriWork(kind);
      })
        .then(
          (s) => {
            if (s) {
              writeSession(s);
              arri.work?.done();
            } else {
              arri.work?.fail();
              setError(t("No passkey wallet found on this device."));
            }
          },
          (e: unknown) => {
            arri.work?.fail();
            setError(
              t.message(
                kind === "connect" || kind === "create" ? walletErrorText(e, kind) : errorText(e),
              ),
            );
          },
        )
        .finally(() => {
          promptClosed();
          setBusy(null);
        });
    },
    [t],
  );

  // On load: is the saved passkey wallet one the current factory vouches for? A read error
  // leaves the wallet shown as usual; a refusal later still lands here through `reportStale`.
  const passkeyAddress = session?.mode === "passkey" ? session.address : null;
  useEffect(() => {
    if (!passkeyAddress || config.backend === "mock" || readStale() === passkeyAddress) return;
    let live = true;
    import("./smart-account")
      .then(({ isCurrentArrhaWallet }) => isCurrentArrhaWallet(passkeyAddress))
      .then(
        (current) => {
          if (live && !current) writeStale(passkeyAddress);
        },
        () => undefined,
      );
    return () => {
      live = false;
    };
  }, [passkeyAddress]);

  /**
   * Any failure of the signed-in wallet goes through here first: true when it says the wallet
   * is from the retired factory, which then shows the "new wallet" card.
   */
  const reportStale = useCallback(
    (e: unknown): boolean => {
      if (session?.mode !== "passkey" || !isStaleWalletError(e)) return false;
      writeStale(session.address);
      return true;
    },
    [session],
  );

  /** Test USDC from the faucet; only for wallets this app's relay deployed, once each. */
  const drip = useCallback(
    (onServed?: () => void) => {
      const address = session?.mode === "passkey" ? session.address : null;
      if (!address) return;
      setBusy("drip");
      setError(null);
      setNotice(null);
      const arri = beginArriWork("topup", { say: true });
      import("@/lib/arrha/chain/instances")
        .then(({ getRelayClient }) => getRelayClient().drip(address))
        .then(
          () => {
            arri.done();
            setDripped(true);
            onServed?.();
            setNotice(t("Test USDC is on its way to your wallet."));
          },
          (e: unknown) => {
            arri.fail();
            if (isStaleWalletError(e)) writeStale(address);
            else if (isFaucetAlreadyGiven(e)) {
              // Served before (another tab, a reload): not a failure, never red.
              setDripped(true);
              onServed?.();
              setNotice(t(FAUCET_ALREADY_HAD));
            } else if (unanswered(e)) setNotice(t(FAUCET_NO_ANSWER));
            else
              setError(
                t("The test USDC faucet failed: {error}", { error: t.message(errorText(e)) }),
              );
          },
        )
        .finally(() => {
          setBusy(null);
        });
    },
    [session, t],
  );

  /** `forget`: the stale wallet's kit session is cleared first, so the new one is not undone. */
  const createWallet = useCallback(
    (forget = false) => {
      run("create", async (passkeyDone) => {
        const { createPasskeyWallet, disconnectPasskeyWallet } = await import("./smart-account");
        if (forget) await disconnectPasskeyWallet().catch(() => undefined);
        const w = await createPasskeyWallet(passkeyName(new Date(), t), passkeyDone);
        // Fund the new wallet with test USDC. A faucet failure must not lose the wallet.
        if (!w.registered) {
          // The relay did not record this deployment (sent elsewhere, or before a restart).
          setNotice(t("Wallet created. This server's test USDC faucet cannot serve it."));
        } else {
          try {
            const { getRelayClient } = await import("@/lib/arrha/chain/instances");
            await getRelayClient().drip(w.contractId);
            setDripped(true);
            setNotice(t("Wallet created. Test USDC is on its way."));
          } catch (e) {
            if (isFaucetAlreadyGiven(e)) {
              setDripped(true);
              setNotice(`${t("Wallet created.")} ${t(FAUCET_ALREADY_HAD)}`);
            } else if (unanswered(e)) setNotice(`${t("Wallet created.")} ${t(FAUCET_NO_ANSWER)}`);
            else
              setNotice(
                t("Wallet created, but the test USDC faucet failed: {error}", {
                  error: t.message(errorText(e)),
                }),
              );
          }
        }
        return { mode: "passkey", address: w.contractId, credentialId: w.credentialId };
      });
    },
    [run, t],
  );
  const create = useCallback(() => createWallet(), [createWallet]);

  /**
   * The stale card's main button: forget the stored wallet, then the usual passkey create (with
   * its test USDC). Where passkey wallets cannot be made (the offline demo), only forget it, so
   * the sign-in card offers what works here.
   */
  const replaceStale = useCallback(() => {
    writeSession(null);
    writeStale(null);
    setError(null);
    setNotice(null);
    setDripped(false);
    if (config.backend === "mock") {
      import("./smart-account")
        .then(({ disconnectPasskeyWallet }) => disconnectPasskeyWallet())
        .catch(() => undefined);
      return;
    }
    createWallet(true);
  }, [createWallet]);

  const connect = useCallback(() => {
    run("connect", async (passkeyDone) => {
      const { connectPasskeyWallet } = await import("./smart-account");
      const w = await connectPasskeyWallet(passkeyDone);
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
    writeStale(null);
    setError(null);
    setNotice(null);
    setDripped(false);
    if (!wasPasskey) return;
    import("./smart-account")
      .then(({ disconnectPasskeyWallet }) => disconnectPasskeyWallet())
      .catch((e: unknown) => {
        setError(
          t("Signed out, but the saved passkey session could not be cleared: {error}", {
            error: t.message(errorText(e)),
          }),
        );
      });
  }, [session, t]);

  const signer = useCallback(async (): Promise<PayerSigner | null> => {
    if (!session) return null;
    if (session.mode === "passkey") {
      const { passkeySigner } = await import("./smart-account");
      return passkeySigner(session.address, session.credentialId);
    }
    const cannotSign = () => Promise.reject(new Error(msg("Demo wallet cannot sign (mock)")));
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
    passkeyAt,
    error,
    notice,
    dripped,
    stale,
    reportStale,
    replaceStale,
    create,
    drip,
    connect,
    startDemo,
    disconnect,
    signer,
  };
}
