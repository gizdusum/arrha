/**
 * What the smart-account backend keeps in this browser: the requests it created or opened, and
 * the merchant's event-scan position. The chain stays the source of truth for amounts and status.
 *
 * The merchant console and the guest wallet can be open in two tabs of one browser, so every
 * write first merges what the other tab wrote; the higher revision of a request wins, and objects
 * are updated in place (an operation in flight keeps its reference).
 */
import { SETTLE_MS } from "../sent.ts";
import type { HoldEvent, PendingKind } from "../types.ts";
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
  /** Actions signed here, by what they act on: they may still land (`guarded-send.ts`). */
  sent: Record<string, SentMark>;
  /** How many network resets this browser has seen; the higher one wins when tabs merge. */
  resets: number;
  /** Merchants whose holds went with a reset: true until the desk has read it. */
  lost: Record<string, boolean>;
}

/** An action that was signed and may be on its way (`guarded-send.ts`). */
export interface SentMark {
  at: number;
  /** The figure on chain it would change. */
  before: string;
  kind?: PendingKind;
  /** Written once more each time, so the tabs agree on the last word. */
  rev?: number;
  /** The chain showed it, or refused it. */
  settled?: boolean;
  /** A send: what, to whom, and the transactions like it that were there before. */
  to?: string;
  amount?: string;
  known?: string[];
}

/** About 5 minutes: how much a page opened again may have to scan once more. */
const SAVE_EVERY_LEDGERS = 60;

/**
 * A scan position this far beyond the newest ledger (about 7 days) is from an older network:
 * a reset testnet counts its ledgers from 1 again. No RPC node is ever that far behind.
 */
export const RESET_GAP_LEDGERS = 120_960;

const emptyState = (): LocalState => ({
  requests: {},
  scans: {},
  steps: {},
  sent: {},
  resets: 0,
  lost: {},
});

const stepsKey = (account: string, ruleId: number) => `${account}:${String(ruleId)}`;

export const STORAGE_KEY = "arrha.smart-account-backend.v1";

export class LocalStore {
  private state: LocalState = emptyState();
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

  /**
   * Forgets what the chain said before a testnet reset. Without this the scan would start at
   * the newest ledger for months and miss new approvals, and holds that are gone would still
   * count as held. Open and closed requests stay: they never were on the chain. An answer
   * without a real ledger number (0, or none) says nothing about a reset.
   */
  forgetOldNetwork(latest: number): void {
    if (!Number.isSafeInteger(latest) || latest < 1) return;
    this.merge();
    const { requests, scans } = this.state;
    if (!Object.values(scans).some((s) => s.fromLedger > latest + RESET_GAP_LEDGERS)) return;
    const gone = Object.values(requests).filter((s) => s.status === "approved");
    this.state = {
      ...emptyState(),
      requests: Object.fromEntries(
        Object.entries(requests).filter(([, s]) => s.status !== "approved"),
      ),
      resets: this.state.resets + 1,
      lost: Object.fromEntries(gone.map((s) => [s.request.merchant, true])),
    };
    this.commit();
  }

  /** Whether a reset took holds of `merchant` that its desk has not been told about. */
  lostHolds(merchant: string): boolean {
    return this.state.lost[merchant] === true;
  }

  /** The desk has read it. */
  lostHoldsSeen(merchant: string): void {
    this.state.lost[merchant] = false;
    this.commit();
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

  /** The on-chain holds a merchant scan matched to request `id` by their rule name. */
  refsFor(id: string): HoldRef[] {
    return Object.values(this.state.scans).flatMap((scan) =>
      scan.holds.filter((h) => h.requestId === id),
    );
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

  /**
   * Keeps a scan. One that found nothing new is written down only every few minutes: each write
   * wakes the other windows (the guest's phone beside the demo reads its whole wallet again).
   */
  saveScan(merchant: string, scan: MerchantScan): void {
    this.state.scans[merchant] = scan;
    const saved = readState(this.store).scans[merchant];
    const known = (h: HoldRef) =>
      saved?.holds.some(
        (s) => s.account === h.account && s.ruleId === h.ruleId && s.requestId === h.requestId,
      );
    if (saved && scan.fromLedger - saved.fromLedger < SAVE_EVERY_LEDGERS && scan.holds.every(known))
      return;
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

  /**
   * An action on `key` is about to be sent, or its answer was just lost. Returns the revision of
   * this mark, for `settle` and `isMarked`.
   */
  mark(key: string, mark: Omit<SentMark, "at" | "rev" | "settled">): number {
    this.merge();
    const rev = (this.state.sent[key]?.rev ?? 0) + 1;
    this.state.sent[key] = { ...mark, at: this.now().getTime(), rev };
    this.commit();
    return rev;
  }

  /** Whether the open mark on `key` is still the one of revision `rev`. */
  isMarked(key: string, rev: number): boolean {
    this.merge();
    const mark = this.state.sent[key];
    return mark !== undefined && !mark.settled && mark.rev === rev;
  }

  /**
   * The chain settled the action on `key`: with `rev`, only that mark, never one that another
   * action wrote since.
   */
  settle(key: string, rev?: number): void {
    this.merge();
    const mark = this.state.sent[key];
    if (!mark || mark.settled || (rev !== undefined && mark.rev !== rev)) return;
    this.state.sent[key] = { ...mark, rev: (mark.rev ?? 0) + 1, settled: true };
    this.commit();
  }

  /**
   * The action on `key` that may still land: marked less than {@link SETTLE_MS} ago, and the
   * chain still shows the figure from before it.
   */
  pending(key: string, figure: string): SentMark | null {
    this.merge();
    const mark = this.state.sent[key];
    if (!mark || mark.settled || mark.before !== figure) return null;
    return this.now().getTime() - mark.at < SETTLE_MS ? mark : null;
  }

  /** The action on `key` that nothing settled yet, however old. */
  unsettled(key: string): SentMark | null {
    this.merge();
    const mark = this.state.sent[key];
    return mark && !mark.settled ? mark : null;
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
    // Another tab saw a reset first: its state is the whole truth. The other way round, what is
    // stored is from before the reset this tab saw.
    if (stored.resets > this.state.resets) this.state = stored;
    if (stored.resets < this.state.resets) return;
    for (const [merchant, open] of Object.entries(stored.lost)) {
      this.state.lost[merchant] = open && (this.state.lost[merchant] ?? true);
    }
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
      const ours = this.state.sent[key];
      if (!ours || (theirs.rev ?? 0) > (ours.rev ?? 0)) this.state.sent[key] = theirs;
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
  if (!raw) return emptyState();
  try {
    const parsed = JSON.parse(raw) as Partial<LocalState>;
    return {
      requests: parsed.requests ?? {},
      scans: parsed.scans ?? {},
      steps: parsed.steps ?? {},
      sent: parsed.sent ?? {},
      resets: parsed.resets ?? 0,
      lost: parsed.lost ?? {},
    };
  } catch {
    return emptyState();
  }
}
