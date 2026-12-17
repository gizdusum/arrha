"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { errorText } from "./action.ts";
import { getHoldBackend } from "./index.ts";
import type { Balances, HoldBackend, HoldRecord, ListHoldsFilter } from "./types.ts";

// The backend instance never changes after the first client render, so there is nothing to
// subscribe to.
const noSubscribe = () => () => undefined;

/** The backend, or null during server render / before hydration. */
export function useHoldBackend(): HoldBackend | null {
  return useSyncExternalStore(noSubscribe, getHoldBackend, () => null);
}

/** A live value and the last load failure (null once a later load succeeds). */
export interface Live<T> {
  value: T;
  error: string | null;
  /** false until the first load finished (with a value or an error). */
  loaded: boolean;
}

/**
 * Re-runs `load` whenever any hold changes, and every 15 s (expiry sweeps). A failed load keeps
 * the last good value and reports the failure in `error` so the page can say it may be stale.
 */
function useLive<T>(load: ((b: HoldBackend) => Promise<T>) | null, initial: T): Live<T> {
  const backend = useHoldBackend();
  const [live, setLive] = useState<Live<T>>({ value: initial, error: null, loaded: false });
  const refresh = useCallback(() => {
    if (!backend || !load) return;
    load(backend).then(
      (value) => {
        setLive({ value, error: null, loaded: true });
      },
      (e: unknown) => {
        setLive((prev) => ({ value: prev.value, error: errorText(e), loaded: true }));
      },
    );
  }, [backend, load]);
  useEffect(() => {
    if (!backend) return;
    refresh();
    const unsub = backend.subscribe(refresh);
    const t = window.setInterval(refresh, 15_000);
    return () => {
      unsub();
      window.clearInterval(t);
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
