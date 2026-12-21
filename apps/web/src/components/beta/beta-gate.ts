"use client";

import { useSyncExternalStore } from "react";

/**
 * Whether this deployment sits behind the beta access code, read from `GET /api/beta/status`
 * (ARRHA WEB's server-side gate). The landing's buttons lead to the beta entry while the gate is
 * on and straight into the app when it is off (a local demo) or this browser is unlocked.
 *
 * - "locked": the gate is on and this browser has no access. Also the answer before the status
 *   arrives and on any error other than 404, so a public page never opens the app by mistake.
 * - "open": no gate (404 from a build without the beta route, or the status says it is off).
 * - "unlocked": the gate is on and this browser has entered a valid code.
 */
export type BetaGate = "locked" | "open" | "unlocked";

let gate: BetaGate = "locked";
/** The gate is on and this browser holds only a guest pass (a request link). */
let guestOnly = false;
let started = false;
const listeners = new Set<() => void>();

function set(next: BetaGate, guest = false) {
  gate = next;
  guestOnly = next === "locked" && guest;
  for (const l of listeners) l();
}

/** Reads the status answer (`{gate, unlocked}`); anything unclear counts as locked. */
export function gateFromStatus(status: number, body: unknown): BetaGate {
  if (status === 404) return "open";
  if (status < 200 || status >= 300 || typeof body !== "object" || body === null) return "locked";
  const b = body as Record<string, unknown>;
  const on = b.gate ?? b.enabled;
  if (on === false) return "open";
  return b.unlocked === true ? "unlocked" : "locked";
}

/** True only when the status says, in so many words, that this browser has a guest pass only. */
export function guestOnlyFromStatus(status: number, body: unknown): boolean {
  if (status < 200 || status >= 300 || gateFromStatus(status, body) !== "locked") return false;
  return (
    typeof body === "object" && body !== null && (body as Record<string, unknown>).guest === true
  );
}

async function load() {
  try {
    const res = await fetch("/api/beta/status", { cache: "no-store" });
    const body: unknown = res.ok ? await res.json().catch(() => null) : null;
    set(gateFromStatus(res.status, body), guestOnlyFromStatus(res.status, body));
  } catch {
    set("locked");
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!started) {
    started = true;
    void load();
  }
  return () => listeners.delete(listener);
}

export function useBetaGate(): BetaGate {
  return useSyncExternalStore(
    subscribe,
    () => gate,
    () => "locked",
  );
}

/**
 * True when this browser holds only a guest pass: the beta home and the desk would send it to
 * the code door, so the nav leaves them out. False until the status says so (never hides the
 * nav on a guess).
 */
export function useBetaGuestOnly(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => guestOnly,
    () => false,
  );
}
