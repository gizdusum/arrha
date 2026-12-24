import { useCallback, useEffect, useRef } from "react";

/** A finger's own click comes right after the field loses the focus; this long is well past it. */
const PRESS_OVER_MS = 300;

/**
 * Runs something once no press is under way. A note that appears when a field loses the focus
 * moves everything below it, and a press on a button there takes the focus away first: the button
 * was gone from under the finger before the click, and the tap was lost (iPhone, 25 Dec). Only the
 * latest call runs; `cancel` drops it.
 */
export function useAfterPress(): { later: (show: () => void) => void; cancel: () => void } {
  const down = useRef(false);
  const timer = useRef(0);
  const waiting = useRef<(() => void) | null>(null);

  const start = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (down.current) return; // the press's end starts it again
      const show = waiting.current;
      waiting.current = null;
      show?.();
    }, PRESS_OVER_MS);
  }, []);

  useEffect(() => {
    const press = () => {
      down.current = true;
    };
    const release = () => {
      down.current = false;
      if (waiting.current) start();
    };
    window.addEventListener("pointerdown", press, true);
    window.addEventListener("pointerup", release, true);
    window.addEventListener("pointercancel", release, true);
    return () => {
      window.clearTimeout(timer.current);
      window.removeEventListener("pointerdown", press, true);
      window.removeEventListener("pointerup", release, true);
      window.removeEventListener("pointercancel", release, true);
    };
  }, [start]);

  return {
    later: useCallback(
      (show: () => void) => {
        waiting.current = show;
        start();
      },
      [start],
    ),
    cancel: useCallback(() => {
      waiting.current = null;
      window.clearTimeout(timer.current);
    }, []),
  };
}
