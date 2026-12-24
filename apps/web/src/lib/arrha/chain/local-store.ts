/**
 * What the smart-account backend keeps in this browser: the requests it created or opened, and
 * the merchant's event-scan position. The chain stays the source of truth for amounts and status.
 *
 * The merchant console and the guest wallet can be open in two tabs of one browser, so every
 * write first merges what the other tab wrote; the higher revision of a request wins, and objects
 * are updated in place (an operation in flight keeps its reference).
 */
import { SETTLE_MS } from "../sent.ts";
import type { HoldEvent } from "../types.ts";
import type { HoldStepEvent } from "./reader.ts";
import type { SharedRequest } from "./requests.ts";

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type RequestStatus = "requested" | "cancelled" | "declined" | "approved";

export interface StoredEvent {
  kind: HoldEvent["kind"];
  at: string;
  amount?: string;
  txHash?: string;
}

export interface StoredRequest {
  request: SharedRequest;
  status: RequestStatus;
  payer: string | null;
  ruleId: number | null;
  createdAt: string;
  updatedAt: string;
  /** Bumped on every change; the higher revision wins when tabs merge. */
  rev?: number;
  events: StoredEvent[];
}

export interface HoldRef {
  account: string;
  ruleId: number;
  requestId: string | null;
}

export interface MerchantScan {
  /** Every `hold_created` event before this ledger is already in `holds`. */
  fromLedger: number;
  holds: HoldRef[];
}

interface LocalState {
  requests: Record<string, StoredRequest>;
  scans: Record<string, MerchantScan>;
  /**
   * When each step of a hold really happened, by `account:ruleId`, as the chain's events told it.
   * Kept because the RPC forgets events after about 7 days.
   */
  steps: Record<string, StoredEvent[]>;
  /** Actions of unknown fate, by what they act on: when, and the chain's figure before them. */
  sent: Record<string, SentMark>;
}

interface SentMark {
  at: number;
  before: string;
}

const stepsKey = (account: string, ruleId: number) => `${account}:${String(ruleId)}`;

export const STORAGE_KEY = "arrha.smart-account-backend.v1";

export class LocalStore {
  private state: LocalState = { requests: {}, scans: {}, steps: {}, sent: {} };
  private readonly store: KeyValueStore | null;
  private readonly now: () => Date;

  constructor(store: KeyValueStore | null, now: () => Date) {
    this.store = store;
    this.now = now;
    this.merge();
  }

  /** Takes in what another tab wrote. */
  reload(): void {
    this.merge();
  }

  request(id: string): StoredRequest | undefined {
    return this.state.requests[id];
  }

  requests(): StoredRequest[] {
    return Object.values(this.state.requests);
  }

  /** The request behind an on-chain hold, if this browser knows it. */
  requestFor(account: string, ruleId: number): StoredRequest | null {
    return this.requests().find((s) => s.payer === account && s.ruleId === ruleId) ?? null;
  }

  /** The on-chain hold a merchant scan matched to request `id` by its rule name, if any. */
  refFor(id: string): HoldRef | null {
    for (const scan of Object.values(this.state.scans)) {
      const ref = scan.holds.find((h) => h.requestId === id);
      if (ref) return ref;
    }
    return null;
  }

  /** Adds a request seen for the first time (created here or opened from a link). */
  addRequest(request: SharedRequest): StoredRequest {
    const existing = this.state.requests[request.id];
    if (existing) return existing;
    const at = this.now().toISOString();
    const s: StoredRequest = {
      request,
      status: "requested",
      payer: null,
      ruleId: null,
      createdAt: at,
      updatedAt: at,
      rev: 0,
      events: [{ kind: "requested", at, amount: request.amount }],
    };
    this.state.requests[request.id] = s;
    this.commit();
    return s;
  }

  /** Applies a change to a request, logs `event` and saves. */
  update(
    s: StoredRequest,
    change: Partial<Pick<StoredRequest, "status" | "payer" | "ruleId">>,
    event?: Omit<StoredEvent, "at">,
  ): void {
    const at = this.now().toISOString();
    Object.assign(s, change);
    s.updatedAt = at;
    s.rev = (s.rev ?? 0) + 1;
    if (event) logEvent(s, { ...event, at });
    this.commit();
  }

  /**
   * The merchant's scan position, or a first one from `startLedger`. Reads the other tab's
   * first: a tab that starts fresh would otherwise leave a gap before its own first ledger.
   */
  scan(merchant: string, startLedger: number): MerchantScan {
    this.merge();
    return this.state.scans[merchant] ?? { fromLedger: startLedger, holds: [] };
  }

  saveScan(merchant: string, scan: MerchantScan): void {
    this.state.scans[merchant] = scan;
    this.commit();
  }

  /** The steps of one hold whose times are known. */
  steps(account: string, ruleId: number): readonly StoredEvent[] {
    return this.state.steps[stepsKey(account, ruleId)] ?? [];
  }

  /** Keeps what the chain's events said about holds; true when any of it was new. */
  addSteps(steps: readonly HoldStepEvent[]): boolean {
    let added = false;
    for (const s of steps) {
      const event = { kind: s.kind, at: s.at, amount: s.amount.toString(), txHash: s.txHash };
      added = this.addStep(stepsKey(s.account, s.ruleId), event) || added;
    }
    if (added) this.commit();
    return added;
  }

  /** Keeps when a hold ended by itself: no transaction does that, so no event tells it later. */
  addExpiry(account: string, ruleId: number, at: string): void {
    if (this.addStep(stepsKey(account, ruleId), { kind: "expired", at })) this.commit();
  }

  /** An action on `key` may have been sent; `before` is the figure on chain it would change. */
  markSent(key: string, before: string): void {
    this.state.sent[key] = { at: this.now().getTime(), before };
    this.commit();
  }

  /**
   * Whether an earlier action on `key` may still land: it was marked less than {@link SETTLE_MS}
   * ago and the chain still shows the figure from before it.
   */
  mayStillLand(key: string, figure: string): boolean {
    this.merge();
    const mark = this.state.sent[key];
    return mark?.before === figure && this.now().getTime() - mark.at < SETTLE_MS;
  }

  private addStep(key: string, step: StoredEvent): boolean {
    const list = (this.state.steps[key] ??= []);
    if (list.some((e) => e.kind === step.kind && e.txHash === step.txHash)) return false;
    list.push(step);
    return true;
  }

  private commit(): void {
    this.merge();
    this.store?.setItem(STORAGE_KEY, JSON.stringify(this.state));
  }

  private merge(): void {
    const stored = readState(this.store);
    for (const [id, theirs] of Object.entries(stored.requests)) {
      const ours = this.state.requests[id];
      if (!ours) {
        this.state.requests[id] = theirs;
        oneApproval(theirs, null);
        continue;
      }
      // Whichever side wins, an approval's hash either tab saw is kept (live, 22 Dec).
      const hash = approvalHash(ours) ?? approvalHash(theirs);
      if ((theirs.rev ?? 0) > (ours.rev ?? 0)) Object.assign(ours, theirs);
      oneApproval(ours, hash);
    }
    for (const [key, theirs] of Object.entries(stored.steps)) {
      for (const step of theirs) this.addStep(key, step);
    }
    for (const [key, theirs] of Object.entries(stored.sent)) {
      if (theirs.at > (this.state.sent[key]?.at ?? 0)) this.state.sent[key] = theirs;
    }
    for (const [merchant, theirs] of Object.entries(stored.scans)) {
      const ours = this.state.scans[merchant];
      if (!ours) {
        this.state.scans[merchant] = theirs;
        continue;
      }
      for (const h of theirs.holds) addRef(ours, h.account, h.ruleId, h.requestId);
      // The later position is safe: each side's list has every hold up to its own position, and
      // `ours` now has both lists. The earlier one never moved past the first scan, so after
      // the RPC's 7 days of events every scan failed (review, 22 Dec).
      ours.fromLedger = Math.max(ours.fromLedger, theirs.fromLedger);
    }
  }
}

/**
 * Logs `event`. An approval is logged once: the hold's own approval and a read that found the
 * hold on chain first (another tab, or this tab's poll) are the same approval, and the one with
 * the transaction hash fills it in (live, 22 Dec: "Held $20" without its link).
 */
function logEvent(s: StoredRequest, event: StoredEvent): void {
  const logged = event.kind === "approved" ? s.events.find((e) => e.kind === "approved") : null;
  if (!logged) s.events.push(event);
  else if (event.txHash && !logged.txHash) logged.txHash = event.txHash;
}

function approvalHash(s: StoredRequest): string | null {
  return s.events.find((e) => e.kind === "approved" && e.txHash)?.txHash ?? null;
}

/** Keeps one "approved" event, with `hash` or any hash one of them had; never invents one. */
function oneApproval(s: StoredRequest, hash: string | null): void {
  const approvals = s.events.filter((e) => e.kind === "approved");
  const first = approvals[0];
  if (!first) return;
  const known = hash ?? approvalHash(s);
  if (approvals.length > 1) s.events = s.events.filter((e) => e.kind !== "approved" || e === first);
  if (known && !first.txHash) first.txHash = known;
}

export function addRef(
  scan: MerchantScan,
  account: string,
  ruleId: number,
  requestId: string | null,
): void {
  const existing = scan.holds.find((h) => h.account === account && h.ruleId === ruleId);
  if (existing) existing.requestId ??= requestId;
  else scan.holds.push({ account, ruleId, requestId });
}

function readState(store: KeyValueStore | null): LocalState {
  const raw = store?.getItem(STORAGE_KEY);
  if (!raw) return { requests: {}, scans: {}, steps: {}, sent: {} };
  try {
    const parsed = JSON.parse(raw) as Partial<LocalState>;
    return {
      requests: parsed.requests ?? {},
      scans: parsed.scans ?? {},
      steps: parsed.steps ?? {},
      sent: parsed.sent ?? {},
    };
  } catch {
    return { requests: {}, scans: {}, steps: {}, sent: {} };
  }
}
