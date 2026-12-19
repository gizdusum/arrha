"use client";

import { useSyncExternalStore } from "react";

import { readArriHidden, setArriHidden, subscribeArri } from "./arri-pref";

/**
 * The one "Hide Arri" choice (`arri-pref.ts`, shared with the footer switch and the site
 * companion), as a hook. The server snapshot is "shown" so the scene's first paint has Arri.
 * No cache: every read goes to localStorage, so a change in another tab shows here too.
 */
export function useArriHidden(): boolean {
  return useSyncExternalStore(subscribeArri, readArriHidden, () => false);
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
