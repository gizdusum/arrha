/**
 * Pure helpers for the merchant front desk (`/merchant`). No React, no chain, so they can be
 * unit tested with the node test runner.
 */
import type { HoldRecord } from "../arrha/types.ts";

/**
 * The merchant's holds: the chain-backed list plus the requests kept in this browser.
 *
 * On testnet the merchant list waits for a chain scan, so a request made a moment ago is not in
 * it yet (audit M-01). Requests read from local storage are merged in by id, so a request shows
 * in "Open holds" with "Show QR" and "Cancel" the moment it is created. When both lists know a
 * hold, the newer record wins (a cancel made here is newer than a stale scan); on a tie the chain
 * list wins, because it carries the verification.
 */
export function mergeDeskHolds(
  chain: readonly HoldRecord[],
  local: readonly HoldRecord[],
  merchant: string,
): HoldRecord[] {
  const byId = new Map<string, HoldRecord>();
  for (const h of chain) byId.set(h.id, h);
  for (const h of local) {
    if (h.merchant !== merchant) continue;
    const known = byId.get(h.id);
    if (!known || h.updatedAt > known.updatedAt) byId.set(h.id, h);
  }
  return [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Requests waiting for the guest and holds that can still be captured. */
export function isOpen(h: HoldRecord): boolean {
  return h.status === "requested" || h.status === "active";
}

/** What is left to capture on a hold. Never negative. */
export function remainingOf(h: HoldRecord): bigint {
  const left = h.authorized - h.captured;
  return left > 0n ? left : 0n;
}
