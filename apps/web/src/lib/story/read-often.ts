/** Soon enough that a second phone's approval shows within about 5 s. */
export const QUICK_MS = 3_000;
/** How long the guest is expected to act at any moment. */
export const QUICK_FOR_MS = 60_000;
export const SLOW_MS = 10_000;

/**
 * Calls `read` now and then every 3 s for a minute, and every 10 s after that: a desk left
 * waiting must not keep asking the public testnet node at the first minute's pace. `again` reads
 * at once and starts a new quick minute (the page is looked at again). While `paused` says so,
 * nothing is read.
 */
export function readOften(
  read: () => void,
  paused: () => boolean,
): { again: () => void; stop: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let quickLeft = 0;
  const tick = () => {
    if (!paused()) read();
    const quick = quickLeft > 0;
    quickLeft -= 1;
    timer = setTimeout(tick, quick ? QUICK_MS : SLOW_MS);
  };
  const again = () => {
    clearTimeout(timer);
    quickLeft = QUICK_FOR_MS / QUICK_MS;
    tick();
  };
  again();
  return {
    again,
    stop: () => {
      clearTimeout(timer);
    },
  };
}
