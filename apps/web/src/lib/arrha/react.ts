"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { errorText } from "./action.ts";
import { peekHoldBackend, subscribeHoldBackend } from "./index.ts";
import type {
  Balances,
  HoldBackend,
  HoldRecord,
  ListHoldsFilter,
  OpenSend,
  PendingAction,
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
 * Calls `refresh` now, whenever any hold changes and every 15 s (expiry sweeps), only while the
 * tab is visible. Showing the tab again reads at once and resumes polling; a change while
 * hidden is picked up by that read.
 */
function usePolling(backend: HoldBackend | null, refresh: () => void): void {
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
    const unsub = backend.subscribe(() => {
      if (!hidden()) refresh();
    });
    document.addEventListener("visibilitychange", onVisibility);
    // Back on the line: what happened meanwhile is read at once, not at the next tick.
    window.addEventListener("online", onVisibility);
    return () => {
      window.removeEventListener("online", onVisibility);
      unsub();
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [backend, refresh]);
}

/**
 * Re-runs `load` whenever any hold changes, and every 15 s (expiry sweeps). A failed load keeps
 * the last good value and reports the failure in `error` so the page can say it may be stale.
 * While the tab is hidden nothing is read; showing it again reads at once and resumes polling.
 * A slow answer that arrives after a newer one is dropped.
 */
function useLive<T>(
  load: ((b: HoldBackend) => Promise<T>) | null,
  initial: T,
  warning?: (b: HoldBackend) => string | null,
): Live<T> {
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
        // A list that loaded but may miss new entries says so where a failed load does.
        const error = warning?.(backend) ?? null;
        setLive({ value, error, loaded: true, updatedAt: Date.now() });
      },
      (e: unknown) => {
        if (mine !== seq.current) return;
        setLive((prev) => ({ ...prev, error: errorText(e), loaded: true }));
      },
    );
  }, [backend, load, warning]);
  usePolling(backend, refresh);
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
  const warning = useCallback(
    (b: HoldBackend) =>
      key ? (b.listWarning?.(JSON.parse(key) as ListHoldsFilter) ?? null) : null,
    [key],
  );
  return useLive(key ? load : null, [], warning);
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
  /**
   * Open requests. The mock lists every open request in this browser; a real backend lists
   * the ones opened here (a shared link).
   */
  requests: HoldRecord[];
}

/** Everything the wallet page reads, from one poll (audit A2-45). */
export interface WalletLive {
  snapshot: Live<PayerSnapshot | null>;
  /** The payer's own sends, newest first; null until the chain has answered once. */
  transfers: Live<TransferRecord[] | null>;
  /** A send from this browser that may still land; read after the sends, which settle it. */
  sending: PendingAction | null;
  /** The last send without a known end, kept once settled: the page can say that it landed. */
  lastSend: OpenSend | null;
  /** The same, once it is certain that it never landed and until the reader was told. */
  failedSend: OpenSend | null;
}

const notLoaded = <T>(value: T): Live<T> => ({
  value,
  error: null,
  loaded: false,
  updatedAt: null,
});

/**
 * The wallet page's reads on one timer and one subscription (audit C-06, A2-45): holds,
 * balances and open requests in one snapshot, so the bar and the lists always agree, and the
 * sends next to it. The sends are a slower chain scan, so they land on their own and a failed
 * scan never hides the balances. A slow snapshot that arrives after a newer one is dropped.
 */
export function useWalletLive(account: string | null, token: string): WalletLive {
  const backend = useHoldBackend();
  const [snapshot, setSnapshot] = useState(() => notLoaded<PayerSnapshot | null>(null));
  const [transfers, setTransfers] = useState(() => notLoaded<TransferRecord[] | null>(null));
  const [sending, setSending] = useState<PendingAction | null>(null);
  const [lastSend, setLastSend] = useState<OpenSend | null>(null);
  const [failedSend, setFailedSend] = useState<OpenSend | null>(null);
  const seq = useRef(0);
  // One sends scan at a time: a cold scan takes seconds on testnet, and dropping it for every
  // newer change could starve it. A change during a scan runs one more scan after it.
  const scan = useRef<{ busy: boolean; again: boolean }>({ busy: false, again: false });
  const readTransfers = useCallback(() => {
    if (!backend || account === null) return;
    if (scan.current.busy) {
      scan.current.again = true;
      return;
    }
    scan.current.busy = true;
    const rescan = () => scan.current.again;
    void (async () => {
      do {
        scan.current.again = false;
        // Before the read too: the read settles it, and the page says so then.
        setSending(backend.pendingSend(account));
        const before = backend.openSend(account);
        if (before) setLastSend(before);
        try {
          const value = await backend.listTransfers(account, token);
          setTransfers({ value, error: null, loaded: true, updatedAt: Date.now() });
        } catch (e) {
          setTransfers((prev) => ({ ...prev, error: errorText(e), loaded: true }));
        }
        setSending(backend.pendingSend(account));
        const after = backend.openSend(account);
        setFailedSend(after?.neverLanded ? after : null);
        // Set by a change that arrived during the scan (a call TS cannot narrow away).
      } while (rescan());
      scan.current.busy = false;
    })();
  }, [backend, account, token]);
  const refresh = useCallback(() => {
    if (!backend || account === null) return;
    const mine = ++seq.current;
    readTransfers();
    Promise.all([
      backend.listHolds({ payer: account }),
      backend.getBalances(account, token),
      backend.listHolds({ status: ["requested"] }),
    ]).then(
      ([holds, balances, requests]) => {
        if (mine !== seq.current) return;
        setSnapshot({
          value: { holds, balances, requests },
          error: null,
          loaded: true,
          updatedAt: Date.now(),
        });
      },
      (e: unknown) => {
        if (mine === seq.current) {
          setSnapshot((prev) => ({ ...prev, error: errorText(e), loaded: true }));
        }
      },
    );
  }, [backend, account, token, readTransfers]);
  usePolling(account === null ? null : backend, refresh);
  return { snapshot, transfers, sending, lastSend, failedSend };
}
