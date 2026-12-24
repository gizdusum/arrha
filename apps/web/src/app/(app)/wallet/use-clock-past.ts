import { useEffect, useState } from "react";

/** The longest a browser timer can wait. */
const MAX_WAIT_MS = 2 ** 31 - 1;

/**
 * The time, read again the moment the next of these ends passes, so a request that runs out
 * while the page is open is seen at once. A phone holds timers back in a hidden tab, so it is
 * read again when the page comes back too.
 */
export function useClockPast(ends: readonly string[]): number {
  const [now, setNow] = useState(() => Date.now());
  const next = Math.min(...ends.map((e) => Date.parse(e)).filter((e) => e > now));
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const read = () => setNow(Date.now());
    const wait = Math.max(0, next - Date.now());
    const timer = window.setTimeout(read, Math.min(wait, MAX_WAIT_MS));
    document.addEventListener("visibilitychange", read);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", read);
    };
  }, [next, now]);
  return now;
}
