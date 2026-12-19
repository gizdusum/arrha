"use client";

import { useSyncExternalStore } from "react";

/**
 * The remembered "Hide Arri" switch (companion rule in docs/design-v4-plan.md). Stored in
 * localStorage on this device only; nothing is sent anywhere. Every page that shows Arri as a
 * companion reads it; the counter scene keeps its ring and hourglass but hides the figure.
 */
const KEY = "arrha:arri-hidden";
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return window.localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

function subscribe(listener: () => void): () => void {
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

export function setArriHidden(hidden: boolean): void {
  try {
    if (hidden) window.localStorage.setItem(KEY, "1");
    else window.localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: the switch still works for this page view.
  }
  memo = hidden;
  for (const l of listeners) l();
}

let memo: boolean | null = null;

export function useArriHidden(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => memo ?? (memo = read()),
    () => false,
  );
}

/** A toggle button, pressed while Arri is hidden. */
export function ArriHideToggle({ className }: { className?: string }) {
  const hidden = useArriHidden();
  return (
    <button
      type="button"
      className={`arri-hide-toggle${className ? ` ${className}` : ""}`}
      aria-pressed={hidden}
      onClick={() => setArriHidden(!hidden)}
      data-testid="arri-hide-toggle"
    >
      <span className="arri-hide-toggle-dot" aria-hidden="true" />
      Hide Arri
    </button>
  );
}
