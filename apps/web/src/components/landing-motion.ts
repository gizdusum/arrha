/**
 * Shared play state for the landing's two loops: the hold-flow panel (CSS) and the river
 * (canvas). WCAG 2.2.2 asks for a way to pause anything that moves for more than 5 seconds, so
 * `MotionToggle` drives this store, the river reads it, and the CSS reads
 * `<html data-landing-motion="...">`. Both loops stop by themselves after three cycles.
 */
export type LandingMotion = "running" | "paused" | "stopped";

/** One loop of the hold-flow panel, matching the 12s keyframes in globals.css. */
export const CYCLE_MS = 12_000;
/** Three cycles, then rest on the final frame. */
export const AUTO_STOP_MS = 3 * CYCLE_MS;

let state: LandingMotion = "running";
const listeners = new Set<() => void>();

export function getMotion(): LandingMotion {
  return state;
}

export function getServerMotion(): LandingMotion {
  return "running";
}

export function setMotion(next: LandingMotion): void {
  state = next;
  if (typeof document !== "undefined") document.documentElement.dataset.landingMotion = next;
  for (const l of listeners) l();
}

/** Back to the default when the landing unmounts, so other pages carry no attribute. */
export function resetMotion(): void {
  state = "running";
  if (typeof document !== "undefined") delete document.documentElement.dataset.landingMotion;
  for (const l of listeners) l();
}

export function subscribeMotion(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
