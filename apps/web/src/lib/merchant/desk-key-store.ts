/**
 * Where the testnet desk key lives: this tab's `sessionStorage`, never `localStorage` (audit F5).
 * The key lasts as long as the tab; closing the tab starts a new demo desk. Pure helpers that take
 * the stores as arguments, so they can be unit tested with the node test runner. No Stellar SDK.
 */

import { clearSetupMark } from "./desk-setup.ts";

/** The storage key. Older builds kept the secret under the same name in `localStorage`. */
export const DESK_KEY = "arrha.demo-merchant-key.v1";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function tryGet(s: Store | null, key: string): string | null {
  try {
    return s?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/**
 * Moves an old `localStorage` copy of the desk key out of `localStorage`. The copy is always
 * removed; it is kept in `sessionStorage` only when this tab has no key of its own yet, so an
 * open desk never changes identity. Never throws.
 */
export function migrateDeskKey(session: Store | null, local: Store | null): void {
  const old = tryGet(local, DESK_KEY);
  if (old === null) return;
  try {
    local?.removeItem(DESK_KEY);
  } catch {
    // Storage refused; nothing else can be done from here.
  }
  if (tryGet(session, DESK_KEY) !== null) return;
  try {
    session?.setItem(DESK_KEY, old);
  } catch {
    // No session storage: the old key is dropped and this tab makes a new one.
  }
}

/** This tab's saved desk key, after moving any old `localStorage` copy. Never throws. */
export function readDeskKey(session: Store | null, local: Store | null): string | null {
  migrateDeskKey(session, local);
  return tryGet(session, DESK_KEY);
}

/** Saves this tab's desk key. Returns false when the tab cannot keep it (it lasts until reload). */
export function saveDeskKey(session: Store | null, secret: string): boolean {
  try {
    if (!session) return false;
    session.setItem(DESK_KEY, secret);
    return session.getItem(DESK_KEY) === secret;
  } catch {
    return false;
  }
}

/** Forgets the desk key in both stores, and any setup begun for it (leaving the beta). Never throws. */
export function clearDeskKey(session: Store | null, local: Store | null): void {
  clearSetupMark(session);
  for (const s of [session, local]) {
    try {
      s?.removeItem(DESK_KEY);
    } catch {
      // Nothing to do.
    }
  }
}

/** `window.sessionStorage` and `window.localStorage`, or null where the browser refuses them. */
export function browserStores(): { session: Storage | null; local: Storage | null } {
  const pick = (f: () => Storage): Storage | null => {
    try {
      return f();
    } catch {
      return null;
    }
  };
  if (typeof window === "undefined") return { session: null, local: null };
  return { session: pick(() => window.sessionStorage), local: pick(() => window.localStorage) };
}
