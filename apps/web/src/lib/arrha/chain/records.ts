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
  // Cancelled while the guest approved it: once the desk gave that hold back, it was a hold.
  const givenBack = s.status === "cancelled" && s.events.some((e) => e.kind === "released");
  const status: HoldStatus = s.status === "approved" ? "active" : givenBack ? "released" : s.status;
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
  const record = requestRecord(s);
  if (status === "expired") {
    const amount = record.authorized - captured;
    record.events.push({ kind: "expired", at: s.request.expiresAt, amount });
  }
  return { ...record, captured, status };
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

/** An end this far back (about a day of ledgers) can still be dated by the measured pace. */
const DATED_LEDGERS = 17_280;

/**
 * When a hold that ran out really ended: the close of its `valid_until` ledger, dated back from
 * the latest one at the measured pace, and never after the time both sides were shown. Too far
 * back to date well, it is the time shown; with no request here either, null.
 */
export function holdEndedAt(
  hold: ChainHold,
  requested: Date | null,
  clock: LedgerClock,
  now: Date,
): string | null {
  const behind = clock.latest - hold.valid_until;
  if (behind > DATED_LEDGERS) {
    return requested && requested <= now ? requested.toISOString() : null;
  }
  const byLedger = now.getTime() - Math.max(0, behind) * clock.secondsPerLedger * 1000;
  return new Date(Math.min(byLedger, requested?.getTime() ?? byLedger)).toISOString();
}

/** Order of a hold's story. Times come from two clocks (this device, the ledger); this does not. */
const STORY: Record<HoldEvent["kind"], number> = {
  requested: 0,
  declined: 1,
  cancelled: 1,
  approved: 2,
  captured: 3,
  released: 4,
  expired: 5,
};

/**
 * The hold's events: this browser's log, completed by `steps` (what the chain's events said).
 * A step the chain shows but nobody dated has `at: null`: it never borrows the time of another
 * one (Android test, 24 Dec: every charge had the time of the approval).
 */
function holdEvents(
  hold: ChainHold,
  stored: StoredRequest | null,
  steps: readonly StoredEvent[],
  expired: { at: string | null } | null,
): HoldEvent[] {
  const events = stored ? stored.events.map(toEvent) : [];
  const stepOf = (k: HoldEvent["kind"]) => steps.find((s) => s.kind === k);
  const own = events.find((e) => e.kind === "approved");
  const approval = stepOf("approved");
  if (own) {
    // This browser may have learned of the approval long after it was made.
    if (approval) own.at = approval.at;
    if (!own.txHash && approval?.txHash) own.txHash = approval.txHash;
  } else {
    events.push(
      approval ? toEvent(approval) : { kind: "approved", at: null, amount: hold.authorized },
    );
  }
  let captured = events.reduce(
    (sum, e) => sum + (e.kind === "captured" ? (e.amount ?? 0n) : 0n),
    0n,
  );
  for (const s of steps) {
    if (s.kind !== "captured" || events.some((e) => e.txHash === s.txHash)) continue;
    const amount = BigInt(s.amount ?? "0");
    // The events can be a ledger ahead of the hold just read; the next read has both.
    if (captured + amount > hold.captured) continue;
    captured += amount;
    events.push(toEvent(s));
  }
  if (captured < hold.captured) {
    events.push({ kind: "captured", at: null, amount: hold.captured - captured });
  }
  const amount = hold.authorized - hold.captured;
  if (hold.released && !events.some((e) => e.kind === "released")) {
    const step = stepOf("released");
    events.push(step ? toEvent(step) : { kind: "released", at: null, amount });
  }
  if (expired && !events.some((e) => e.kind === "expired")) {
    events.push({ kind: "expired", at: expired.at, amount });
  }
  // An undated charge is older than the events the RPC still has, so it comes first.
  return events.sort(
    (a, b) => STORY[a.kind] - STORY[b.kind] || (a.at ?? "").localeCompare(b.at ?? ""),
  );
}

/**
 * A record from the chain's view of a hold, with names and tx hashes from a local request.
 *
 * `expiresAt` comes from the hold's `valid_until` ledger (when that ledger will have closed at
 * the planned, slow pace), never later than the request's time. Steps the chain shows but this
 * browser did not log (a capture from another device, an expiry) get the time and hash of the
 * chain's own event when `steps` has it, and no time when it does not.
 */
export function chainRecord(args: {
  account: string;
  hold: ChainHold;
  stored: StoredRequest | null;
  /** What the chain's events said about this hold, with their real times. */
  steps?: readonly StoredEvent[];
  clock: LedgerClock;
  now: Date;
  verification: HoldVerification;
}): HoldRecord {
  const { account, hold, stored, steps = [], clock, now, verification } = args;
  const status = chainHoldStatus(hold, clock.latest);
  const byLedger = ledgerEndsBy(hold.valid_until, clock, now);
  const requested = stored ? new Date(stored.request.expiresAt) : null;
  const expiresAt =
    requested && (status !== "active" || requested < byLedger) ? requested : byLedger;
  const endedAt =
    status === "expired"
      ? (steps.find((e) => e.kind === "expired")?.at ?? holdEndedAt(hold, requested, clock, now))
      : null;
  const events = holdEvents(hold, stored, steps, status === "expired" ? { at: endedAt } : null);
  // Only for the order of a list: a hold nobody dated sorts last. No page shows it.
  const createdAt =
    stored?.createdAt ?? events.find((e) => e.kind === "approved")?.at ?? new Date(0).toISOString();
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
    expiresAt: requested ? expiresAt.toISOString() : (endedAt ?? expiresAt.toISOString()),
    validUntilLedger: hold.valid_until,
    createdAt,
    updatedAt: stored?.updatedAt ?? createdAt,
    status,
    verification,
    events,
  };
}
