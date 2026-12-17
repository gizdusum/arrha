"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { getHoldBackend } from "./index.ts";
import type { Balances, HoldBackend, HoldRecord, ListHoldsFilter } from "./types.ts";

const noop = () => () => {};

/** The backend, or null during server render / before hydration. */
export function useHoldBackend(): HoldBackend | null {
  return useSyncExternalStore(noop, getHoldBackend, () => null);
}

/** Re-runs `load` whenever any hold changes, and every 15 s (expiry sweeps). */
function useLive<T>(load: ((b: HoldBackend) => Promise<T>) | null, initial: T): [T, () => void] {
  const backend = useHoldBackend();
  const [value, setValue] = useState<T>(initial);
  const refresh = useCallback(() => {
    if (!backend || !load) return;
    load(backend).then(setValue, () => {});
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
  return [value, refresh];
}

export function useHolds(filter: ListHoldsFilter | null): HoldRecord[] {
  // Callers pass object literals; key on content, not identity.
  const key = filter ? JSON.stringify(filter) : null;
  const load = useCallback(
    (b: HoldBackend) => b.listHolds(key ? (JSON.parse(key) as ListHoldsFilter) : {}),
    [key],
  );
  return useLive(key ? load : null, [])[0];
}

export function useBalances(account: string | null, token: string): Balances | null {
  const load = useCallback((b: HoldBackend) => b.getBalances(account!, token), [account, token]);
  return useLive(account ? load : null, null)[0];
}
