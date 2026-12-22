/** `HoldRecord`s from local requests and from the chain's view of a hold. Pure functions. */
import type { HoldEvent, HoldRecord, HoldStatus, HoldVerification } from "../types.ts";
import { type LedgerClock, ledgerEndsBy } from "./ledger-time.ts";
import type { StoredEvent, StoredRequest } from "./local-store.ts";
import { type ChainHold, chainHoldStatus } from "./reader.ts";
import { msg } from "../../i18n/translate.ts";

/** Id of a hold this browser has no request for. */
export const chainId = (account: string, ruleId: number): string => `${account}:${ruleId}`;

export function parseChainId(id: string): { account: string; ruleId: number } | null {
  const m = /^(C[A-Z2-7]{55}):(\d{1,10})$/.exec(id);
  return m?.[1] && m[2] ? { account: m[1], ruleId: Number(m[2]) } : null;
}

export function toEvent(e: StoredEvent): HoldEvent {
  return {
    kind: e.kind,
    at: e.at,
    ...(e.amount === undefined ? {} : { amount: BigInt(e.amount) }),
    ...(e.txHash === undefined ? {} : { txHash: e.txHash }),
  };
}

/** A request not (or no longer) backed by a hold this browser reads. */
export function requestRecord(s: StoredRequest): HoldRecord {
  const r = s.request;
  const status: HoldStatus = s.status === "approved" ? "active" : s.status;
  return {
    id: r.id,
    merchant: r.merchant,
    merchantName: r.merchantName,
    reference: r.reference,
    token: r.token,
    payer: s.payer,
    ruleId: s.ruleId,
    authorized: BigInt(r.amount),
    captured: 0n,
    // Before approval: the latest time the hold may last (the ledger count is sized below it).
    expiresAt: r.expiresAt,
    validUntilLedger: null,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    status,
    verification: { state: "unchecked" },
    events: s.events.map(toEvent),
  };
}

/** What this browser's own log says was captured, and whether the hold is over by it. */
function loggedOutcome(s: StoredRequest): {
  captured: bigint;
  closed: "released" | "captured" | null;
} {
  const captured = s.events
    .filter((e) => e.kind === "captured")
    .reduce((sum, e) => sum + BigInt(e.amount ?? "0"), 0n);
  if (s.events.some((e) => e.kind === "released")) return { captured, closed: "released" };
  return { captured, closed: captured >= BigInt(s.request.amount) ? "captured" : null };
}

/**
 * Whether an approved request's hold must be over: this browser logged its release or full
 * capture, or the request's time has passed (the hold's ledger window ends before it).
 */
export function holdIsOver(s: StoredRequest, now: Date): boolean {
  return loggedOutcome(s).closed !== null || new Date(s.request.expiresAt) <= now;
}

/**
 * An approved request whose hold is gone from the chain: the payer removed its rule once it
 * was closed, and the policy deleted the hold with it. Only for a hold that `holdIsOver`.
 * What is left is this browser's own log, so a capture made from another device is not
 * counted.
 */
export function removedHoldRecord(s: StoredRequest): HoldRecord {
  const { captured, closed } = loggedOutcome(s);
  const status: HoldStatus = closed ?? "expired";
  return { ...requestRecord(s), captured, status };
}

/**
 * An approved request whose hold the chain did not return, without proof that it was
 * removed (a lagging RPC can miss a new hold). Shown as still held but unverified, so no
 * capture is offered until a refresh finds it.
 */
export function unseenHoldRecord(s: StoredRequest): HoldRecord {
  return {
    ...requestRecord(s),
    verification: {
      state: "failed",
      reason: msg("The network did not return this hold just now. Refresh in a moment."),
    },
  };
}

/**
 * A record from the chain's view of a hold, with names and tx hashes from a local request.
 *
 * `expiresAt` comes from the hold's `valid_until` ledger (when that ledger will have closed at
 * the planned, slow pace), never later than the request's time. Events the chain shows but this
 * browser did not log (a capture from another device, an expiry) are added without a tx hash.
 */
export function chainRecord(args: {
  account: string;
  hold: ChainHold;
  stored: StoredRequest | null;
  clock: LedgerClock;
  now: Date;
  verification: HoldVerification;
}): HoldRecord {
  const { account, hold, stored, clock, now, verification } = args;
  const status = chainHoldStatus(hold, clock.latest);
  const byLedger = ledgerEndsBy(hold.valid_until, clock, now);
  const requested = stored ? new Date(stored.request.expiresAt) : null;
  const expiresAt =
    requested && (status !== "active" || requested < byLedger) ? requested : byLedger;
  const at = stored?.updatedAt ?? now.toISOString();
  const events: HoldEvent[] = stored ? stored.events.map(toEvent) : [];
  const has = (k: HoldEvent["kind"]) => events.some((e) => e.kind === k);
  if (!has("approved")) events.push({ kind: "approved", at, amount: hold.authorized });
  if (hold.captured > 0n && !has("captured")) {
    events.push({ kind: "captured", at, amount: hold.captured });
  }
  if (hold.released && !has("released")) {
    events.push({ kind: "released", at, amount: hold.authorized - hold.captured });
  }
  if (status === "expired" && !has("expired")) {
    events.push({ kind: "expired", at, amount: hold.authorized - hold.captured });
  }
  return {
    id: stored?.request.id ?? chainId(account, hold.rule_id),
    merchant: hold.merchant,
    merchantName: stored?.request.merchantName ?? "Merchant",
    reference: stored?.request.reference ?? `Hold #${hold.rule_id}`,
    token: hold.token,
    payer: account,
    ruleId: hold.rule_id,
    authorized: hold.authorized,
    captured: hold.captured,
    expiresAt: expiresAt.toISOString(),
    validUntilLedger: hold.valid_until,
    createdAt: stored?.createdAt ?? at,
    updatedAt: stored?.updatedAt ?? at,
    status,
    verification,
    events,
  };
}
