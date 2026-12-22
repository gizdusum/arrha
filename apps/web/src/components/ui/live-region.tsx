"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";

/**
 * One polite live region per page (audit G-06). Components call `useAnnounce()` and pass one
 * sentence per state change; the provider in the root layout owns the only `role="status"` node,
 * so nothing is announced twice and nothing fights for the screen reader.
 */
const AnnounceContext = createContext<(message: string) => void>(() => undefined);
/**
 * Takes a sentence back out of the region if it is still the one there: an action that ended
 * (back to idle, or gone from the page) must not leave "Sending…" for a screen reader to find
 * later (Android QA, 22 Dec).
 */
const RetractContext = createContext<(message: string) => void>(() => undefined);

export function LiveRegionProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState("");
  const frame = useRef<number | null>(null);
  const pending = useRef("");
  const retract = useCallback((said: string) => {
    if (said === "") return;
    if (pending.current === said && frame.current !== null) {
      cancelAnimationFrame(frame.current);
      frame.current = null;
    }
    if (pending.current === said) pending.current = "";
    setMessage((m) => (m === said ? "" : m));
  }, []);
  const announce = useCallback((next: string) => {
    if (next === "") return;
    // Clear first so the same sentence twice in a row is still read out.
    setMessage("");
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    pending.current = next;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      setMessage(next);
    });
  }, []);
  return (
    <AnnounceContext.Provider value={announce}>
      <RetractContext.Provider value={retract}>
        {children}
        <div
          className="sr-only"
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-testid="live-region"
        >
          {message}
        </div>
      </RetractContext.Provider>
    </AnnounceContext.Provider>
  );
}

/** Announces one sentence through the page's live region. */
export function useAnnounce(): (message: string) => void {
  return useContext(AnnounceContext);
}

/** Takes an announced sentence back out of the live region, if it is still the one there. */
export function useRetract(): (message: string) => void {
  return useContext(RetractContext);
}
