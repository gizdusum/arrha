"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";

/**
 * One polite live region per page (audit G-06). Components call `useAnnounce()` and pass one
 * sentence per state change; the provider in the root layout owns the only `role="status"` node,
 * so nothing is announced twice and nothing fights for the screen reader.
 */
const AnnounceContext = createContext<(message: string) => void>(() => undefined);

export function LiveRegionProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState("");
  const frame = useRef<number | null>(null);
  const announce = useCallback((next: string) => {
    if (next === "") return;
    // Clear first so the same sentence twice in a row is still read out.
    setMessage("");
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => setMessage(next));
  }, []);
  return (
    <AnnounceContext.Provider value={announce}>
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
    </AnnounceContext.Provider>
  );
}

/** Announces one sentence through the page's live region. */
export function useAnnounce(): (message: string) => void {
  return useContext(AnnounceContext);
}
