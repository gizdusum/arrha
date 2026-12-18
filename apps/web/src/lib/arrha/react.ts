"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { errorText } from "./action.ts";
import { peekHoldBackend, subscribeHoldBackend } from "./index.ts";
import type {
  Balances,
  HoldBackend,
  HoldRecord,
  ListHoldsFilter,
  TransferRecord,
} from "./types.ts";

/**
 * The backend, or null during server render and while its module loads (it is fetched with
 * `import()`, so the page paints before the backend code arrives). It never changes once set.
 */
export function useHoldBackend(): HoldBackend | null {
  return useSyncExternalStore(subscribeHoldBackend, peekHoldBackend, () => null);
}

/** A live value and the last load failure (null once a later load succeeds). */
export interface Live<T> {
  value: T;
  error: string | null;
  /** false until the first load finished (with a value or an error). */
  loaded: boolean;
  /** When the last load succeeded (ms since epoch), or null before the first success. */
  updatedAt: number | null;
}

/** How often live values are read again while the page is visible. */
export const POLL_MS = 15_000;

const hidden = () => typeof document !== "undefined" && document.hidden;

/**
 * Re-runs `load` whenever any hold changes, and every 15 s (expiry sweeps). A failed load keeps
 * the last good value and reports the failure in `error` so the page can say it may be stale.
 * While the tab is hidden nothing is read; showing it again reads at once and resumes polling.
 * A slow answer that arrives after a newer one is dropped.
 */
function useLive<T>(load: ((b: HoldBackend) => Promise<T>) | null, initial: T): Live<T> {
  const backend = useHoldBackend();
  const [live, setLive] = useState<Live<T>>({
    value: initial,
    error: null,
    loaded: false,
    updatedAt: null,
  });
  const seq = useRef(0);
  const refresh = useCallback(() => {
    if (!backend || !load) return;
    const mine = ++seq.current;
    load(backend).then(
      (value) => {
        if (mine !== seq.current) return;
        setLive({ value, error: null, loaded: true, updatedAt: Date.now() });
      },
      (e: unknown) => {
        if (mine !== seq.current) return;
        setLive((prev) => ({ ...prev, error: errorText(e), loaded: true }));
      },
    );
  }, [backend, load]);
  useEffect(() => {
    if (!backend) return;
    let timer: number | undefined;
    const start = () => {
      timer ??= window.setInterval(refresh, POLL_MS);
    };
    const stop = () => {
      if (timer !== undefined) window.clearInterval(timer);
      timer = undefined;
    };
    const onVisibility = () => {
      if (hidden()) stop();
      else {
        refresh();
        start();
      }
    };
    refresh();
    if (!hidden()) start();
    // A change while hidden is picked up by the read on return.
    const unsub = backend.subscribe(() => {
      if (!hidden()) refresh();
    });
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      unsub();
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [backend, refresh]);
  return live;
}

export function useHolds(filter: ListHoldsFilter | null): HoldRecord[] {
  return useHoldList(filter).value;
}

/** Like `useHolds`, with the last load failure and whether the first load has finished. */
export function useHoldList(filter: ListHoldsFilter | null): Live<HoldRecord[]> {
  // Callers pass object literals; key on content, not identity.
  const key = filter ? JSON.stringify(filter) : null;
  const load = useCallback(
    (b: HoldBackend) => b.listHolds(key ? (JSON.parse(key) as ListHoldsFilter) : {}),
    [key],
  );
  return useLive(key ? load : null, []);
}

/** Balances of `account`, or null before the first load (and while no account is open). */
export function useBalances(account: string | null, token: string): Live<Balances | null> {
  const load = useCallback(
    (b: HoldBackend): Promise<Balances | null> =>
      account === null ? Promise.resolve(null) : b.getBalances(account, token),
    [account, token],
  );
  return useLive(account ? load : null, null);
}

/** A payer's holds and balances, read together so the two always agree. */
export interface PayerSnapshot {
  holds: HoldRecord[];
  balances: Balances;
}

/**
 * One snapshot of `account` for the wallet page: its holds (as `useHolds({ payer })`) and its
 * balances, from one load and one poll. Null before the first load.
 */
export function usePayerSnapshot(
  account: string | null,
  token: string,
): Live<PayerSnapshot | null> {
  const load = useCallback(
    async (b: HoldBackend): Promise<PayerSnapshot | null> => {
      if (account === null) return null;
      const [holds, balances] = await Promise.all([
        b.listHolds({ payer: account }),
        b.getBalances(account, token),
      ]);
      return { holds, balances };
    },
    [account, token],
  );
  return useLive(account ? load : null, null);
}

/** The payer's own sends, newest first; null until the chain has answered once. */
export function useTransfers(account: string | null, token: string): Live<TransferRecord[] | null> {
  const load = useCallback(
    (b: HoldBackend): Promise<TransferRecord[] | null> =>
      account === null ? Promise.resolve(null) : b.listTransfers(account, token),
    [account, token],
  );
  return useLive(account ? load : null, null);
}
