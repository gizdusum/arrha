"use client";

import { useEffect, useState } from "react";
import { updatedAgo } from "./wallet-copy";

/**
 * "Updated 8 s ago" under the balances (C-06). It ticks on its own, so the page does not
 * re-render every second. A failed read is said once in an alert that does not change while the
 * time ticks, so a screen reader hears it once.
 */
export function Freshness({
  updatedAt,
  failed,
  part = "both",
}: {
  updatedAt: number | null;
  failed: boolean;
  /** Phase 2: the time lives in Wallet details, a failure stays on the main path. */
  part?: "both" | "time" | "error";
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    // A clock behind a newer `updatedAt` reads as "just now" until the next tick. It does not
    // tick while the tab is hidden (A2-45) and catches up when it is shown.
    if (updatedAt === null) return;
    let t: number | undefined;
    const start = () => {
      setNow(Date.now());
      t ??= window.setInterval(() => {
        setNow(Date.now());
      }, 1_000);
    };
    const stop = () => {
      if (t !== undefined) window.clearInterval(t);
      t = undefined;
    };
    const onVisibility = () => {
      if (document.hidden) stop();
      else start();
    };
    if (!document.hidden) {
      t = window.setInterval(() => {
        setNow(Date.now());
      }, 1_000);
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [updatedAt]);
  return (
    <>
      {updatedAt !== null && part !== "error" && (
        <p className="wallet-updated muted small" data-testid="balances-updated">
          <time dateTime={new Date(updatedAt).toISOString()}>{updatedAgo(updatedAt, now)}</time>
        </p>
      )}
      {failed && part !== "time" && (
        <p className="error" role="alert">
          {updatedAt === null
            ? "Couldn't load your balances from the test network. Arrha tries again every 15 s."
            : "Couldn't refresh your balances, so they may be out of date. Arrha tries again every 15 s."}
        </p>
      )}
    </>
  );
}
