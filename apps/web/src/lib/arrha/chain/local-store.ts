/**
 * What the smart-account backend keeps in this browser: the requests it created or opened, and
 * the merchant's event-scan position. The chain stays the source of truth for amounts and status.
 *
 * The merchant console and the guest wallet can be open in two tabs of one browser, so every
 * write first merges what the other tab wrote; the higher revision of a request wins, and objects
 * are updated in place (an operation in flight keeps its reference).
 */
import type { HoldEvent } from "../types.ts";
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
  fromLedger: number;
  holds: HoldRef[];
}

interface LocalState {
  requests: Record<string, StoredRequest>;
  scans: Record<string, MerchantScan>;
}

export const STORAGE_KEY = "arrha.smart-account-backend.v1";

export class LocalStore {
  private state: LocalState = { requests: {}, scans: {} };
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
    if (event) s.events.push({ ...event, at });
    this.commit();
  }

  scan(merchant: string, startLedger: number): MerchantScan {
    return this.state.scans[merchant] ?? { fromLedger: startLedger, holds: [] };
  }

  saveScan(merchant: string, scan: MerchantScan): void {
    this.state.scans[merchant] = scan;
    this.commit();
  }

  private commit(): void {
    this.merge();
    this.store?.setItem(STORAGE_KEY, JSON.stringify(this.state));
  }

  private merge(): void {
    const stored = readState(this.store);
    for (const [id, theirs] of Object.entries(stored.requests)) {
      const ours = this.state.requests[id];
      if (!ours) this.state.requests[id] = theirs;
      else if ((theirs.rev ?? 0) > (ours.rev ?? 0)) Object.assign(ours, theirs);
    }
    for (const [merchant, theirs] of Object.entries(stored.scans)) {
      const ours = this.state.scans[merchant];
      if (!ours) {
        this.state.scans[merchant] = theirs;
        continue;
      }
      for (const h of theirs.holds) addRef(ours, h.account, h.ruleId, h.requestId);
      ours.fromLedger = Math.min(ours.fromLedger, theirs.fromLedger);
    }
  }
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
  if (!raw) return { requests: {}, scans: {} };
  try {
    const parsed = JSON.parse(raw) as Partial<LocalState>;
    return { requests: parsed.requests ?? {}, scans: parsed.scans ?? {} };
  } catch {
    return { requests: {}, scans: {} };
  }
}
