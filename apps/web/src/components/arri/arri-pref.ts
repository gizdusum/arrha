/**
 * The visitor's "Hide Arri" choice, remembered in this browser. Read with
 * `useSyncExternalStore(subscribeArri, readArriHidden, () => false)`.
 */
const KEY = "arrha-arri";
const listeners = new Set<() => void>();

export function readArriHidden(): boolean {
  try {
    return window.localStorage.getItem(KEY) === "hidden";
  } catch {
    return false;
  }
}

export function setArriHidden(hidden: boolean) {
  try {
    if (hidden) window.localStorage.setItem(KEY, "hidden");
    else window.localStorage.removeItem(KEY);
  } catch {
    // Private mode without storage: the choice lasts for this page only.
  }
  for (const l of listeners) l();
}

export function subscribeArri(listener: () => void): () => void {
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
