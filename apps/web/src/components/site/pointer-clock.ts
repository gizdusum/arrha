/**
 * The site's one pointer source: a single passive `pointermove` listener on the window, coalesced
 * to at most one delivery per animation frame, shared by everything that follows the mouse (Arri's
 * eyes, landing details). The listener exists only while someone subscribes.
 *
 * Fine pointers only: touch never moves anything, and `pointerFine()`
 * says whether this device has a hovering, precise pointer at all. Callers also check
 * `motionAllowed()` (lib/motion/pause.ts) and stop listening while off screen; this module does
 * not know about either.
 *
 * Contract:
 *   subscribePointer(fn) -> unsubscribe      fn({ x, y }) in client (viewport) pixels
 *   readPointer()        -> the last { x, y } or null before the first move
 *   pointerFine()        -> true for a mouse or trackpad (hover and a fine pointer)
 *   subscribePointerKind(fn) -> unsubscribe  called when pointerFine() may have changed
 */

export interface PointerPoint {
  x: number;
  y: number;
}
type Listener = (p: PointerPoint) => void;

const listeners = new Set<Listener>();
let last: PointerPoint | null = null;
let frame = 0;

function deliver() {
  frame = 0;
  if (!last) return;
  const p = last;
  for (const l of listeners) l(p);
}

function onMove(e: PointerEvent) {
  if (e.pointerType === "touch") return;
  last = { x: e.clientX, y: e.clientY };
  if (frame === 0) frame = requestAnimationFrame(deliver);
}

export function subscribePointer(listener: Listener): () => void {
  if (listeners.size === 0) window.addEventListener("pointermove", onMove, { passive: true });
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.removeEventListener("pointermove", onMove);
      if (frame !== 0) cancelAnimationFrame(frame);
      frame = 0;
    }
  };
}

export function readPointer(): PointerPoint | null {
  return last;
}

const FINE = "(hover: hover) and (pointer: fine)";

export function pointerFine(): boolean {
  return window.matchMedia(FINE).matches;
}

export function subscribePointerKind(listener: () => void): () => void {
  const mq = window.matchMedia(FINE);
  mq.addEventListener("change", listener);
  return () => mq.removeEventListener("change", listener);
}
