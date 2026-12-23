/**
 * A reading pace for the landing's pinned scenes. One hard flick of a wheel or trackpad can ask
 * for several screens at once, which skipped a scene before its line could be read. Inside a
 * `[data-paced]` track the smooth scroller may run at most `PACE` screens ahead of what is
 * painted, so its top speed is a little over 2 screens a second. Ordinary scrolling is untouched, nothing
 * snaps, and the page stops when the visitor stops.
 */
export const PACE = 0.35;

/** The part of a wheel's `delta` to take, when the scroller already runs `lead` px ahead. */
export function paced(delta: number, lead: number, vh: number): number {
  const cap = PACE * vh;
  if (delta === 0) return 0;
  // Turning back always answers at once: only what runs ahead in the same direction counts.
  const room = delta > 0 ? cap - Math.max(0, lead) : cap + Math.min(0, lead);
  return Math.sign(delta) * Math.min(Math.abs(delta), Math.max(0, room));
}
