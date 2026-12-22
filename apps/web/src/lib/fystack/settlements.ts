/**
 * The desk's record of USDC it sent to its Fystack settlement wallet, kept in this browser's
 * localStorage, and the rules for following them up. Pure helpers plus one fetch; no Stellar SDK.
 */
import {
  type FollowOptions,
  type PaymentBounds,
  type PaymentState,
  type TxLookup,
  PAYMENT_RPC_TIMEOUT_MS,
  advanceState,
  followPayment,
  withTimeout,
} from "../arrha/chain/payment.ts";
import type { FystackSettlementStatus, FystackWalletInfo } from "./types.ts";
import { fill, msg } from "../i18n/translate.ts";

/** The desk panel shows only with `NEXT_PUBLIC_ARRHA_FYSTACK=on` (read when the app is built). */
export const FYSTACK_ON = process.env.NEXT_PUBLIC_ARRHA_FYSTACK === "on";

export const SETTLEMENTS_KEY = "arrha.fystack-settlements.v2";
const KEY = SETTLEMENTS_KEY;
/** Kept in the list; older ones drop off. */
const MAX_KEPT = 20;
/** How long the desk keeps asking whether Fystack saw a deposit. */
export const FOLLOW_UP_MS = 30 * 60_000;

export interface SentSettlement {
  txHash: string;
  /** Stroops, as a decimal string (bigint does not survive JSON). */
  amount: string;
  to: string;
  /** The desk account that sent it. Each tab has its own demo desk key; older records lack it. */
  from?: string;
  sentAt: string;
  /** MOCK: not on chain; the hash is made up. */
  mock: boolean;
  /**
   * What the network says of the payment (`followPayment`). "pending" blocks a new send, and so
   * does "unknown" (it may have landed) until it is proven or the merchant acknowledges it.
   */
  chain: PaymentState;
  /** The transaction's sequence number, to prove later that it can no longer land. */
  sequence?: string;
  /** "unknown" only: the merchant checked it and chose to allow a new payment anyway. */
  acknowledged?: boolean;
  /** Ledger bounds of the payment, to tell "not yet" from "never" after a reload. */
  submittedLedger: number;
  maxLedger: number;
  /** Set once Fystack's signed deposit webhook reported it. */
  received: { amount: string; at: string } | null;
}

function isSent(v: unknown): v is SentSettlement {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.txHash === "string" &&
    /^[0-9a-f]{64}$/.test(o.txHash) &&
    typeof o.amount === "string" &&
    /^\d+$/.test(o.amount) &&
    typeof o.to === "string" &&
    typeof o.sentAt === "string" &&
    typeof o.mock === "boolean" &&
    typeof o.chain === "string" &&
    ["confirmed", "failed", "expired", "pending", "unknown"].includes(o.chain) &&
    typeof o.submittedLedger === "number" &&
    typeof o.maxLedger === "number" &&
    (o.sequence === undefined || (typeof o.sequence === "string" && /^\d+$/.test(o.sequence))) &&
    (o.acknowledged === undefined || typeof o.acknowledged === "boolean") &&
    (o.from === undefined || typeof o.from === "string")
  );
}

export class StorageUnavailable extends Error {
  override name = "StorageUnavailable";
  constructor() {
    super(
      msg(
        "This browser's storage is not available, so the desk could not find an unconfirmed payment after a reload. Sending is off; allow site storage and reload.",
      ),
    );
  }
}

/**
 * The stored list is there but cannot be trusted: it does not parse, or a record in it is not
 * one the desk wrote. It may hold an unresolved payment, so sending stops (fail closed) and the
 * value is never overwritten; `keepUnreadable` copies it aside.
 */
export class StorageCorrupt extends Error {
  override name = "StorageCorrupt";
  readonly raw: string;
  constructor(raw: string) {
    super(
      fill(
        msg(
          'This desk\'s record of sent settlements could not be read, so an unconfirmed payment in it might be missed. Sending is off. Its contents are kept under "{key}".',
        ),
        { key: UNREADABLE_KEY },
      ),
    );
    this.raw = raw;
  }
}

/** Where an unreadable list is kept aside (never overwritten by a different value). */
export const UNREADABLE_KEY = `${SETTLEMENTS_KEY}.unreadable`;

/**
 * The stored list. Throws `StorageUnavailable` when storage itself cannot be read, and
 * `StorageCorrupt` when what is stored does not parse or holds a record the desk did not write.
 * Either way callers that send or save must stop: fail closed.
 */
export function readSettlements(store: Pick<Storage, "getItem">): SentSettlement[] {
  let text: string | null;
  try {
    text = store.getItem(KEY);
  } catch {
    throw new StorageUnavailable();
  }
  if (text === null) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new StorageCorrupt(text);
  }
  if (!Array.isArray(raw) || !raw.every(isSent)) throw new StorageCorrupt(text);
  return raw.map((s) => ({ ...s, received: s.received ?? null }));
}

/**
 * Copies an unreadable list aside under `UNREADABLE_KEY` (or, if that already holds a different
 * value, under a key with the time), and returns the key it is under. Does not touch the list.
 */
export function keepUnreadable(
  store: Pick<Storage, "getItem" | "setItem">,
  raw: string,
  now: () => number = Date.now,
): string {
  const existing = store.getItem(UNREADABLE_KEY);
  if (existing === raw) return UNREADABLE_KEY;
  const key = existing === null ? UNREADABLE_KEY : `${UNREADABLE_KEY}.${String(now())}`;
  store.setItem(key, raw);
  if (store.getItem(key) !== raw) throw new StorageUnavailable();
  return key;
}

/**
 * The merchant's deliberate way past an unreadable list, after checking the desk's recent
 * payments themselves: the value is kept aside first (`keepUnreadable`), and only then is the
 * list cleared. Refuses if the list changed meanwhile or reads fine.
 */
export function setAsideUnreadable(
  store: Pick<Storage, "getItem" | "setItem" | "removeItem">,
  raw: string,
): string {
  if (store.getItem(KEY) !== raw) throw new Error(msg("The record changed meanwhile; reload."));
  const key = keepUnreadable(store, raw);
  store.removeItem(KEY);
  return key;
}

/** For display only: an unreadable store shows as empty (sending is off then, see above). */
export function loadSettlements(store: Pick<Storage, "getItem">): SentSettlement[] {
  try {
    return readSettlements(store);
  } catch {
    return [];
  }
}

export function saveSettlements(store: Pick<Storage, "setItem">, list: SentSettlement[]): void {
  try {
    store.setItem(KEY, JSON.stringify(list.slice(0, MAX_KEPT)));
  } catch {
    throw new StorageUnavailable();
  }
}

/**
 * Read, change, write: the change applies to what is stored now, so another tab's records are
 * kept, never overwritten by a stale copy. Returns the new list.
 */
export function updateSettlements(
  store: Pick<Storage, "getItem" | "setItem">,
  f: (list: SentSettlement[]) => SentSettlement[],
): SentSettlement[] {
  const next = f(readSettlements(store)).slice(0, MAX_KEPT);
  saveSettlements(store, next);
  return next;
}

/** Newest first; a hash already listed is not added twice. */
export function addSettlement(list: SentSettlement[], s: SentSettlement): SentSettlement[] {
  return [s, ...list.filter((x) => x.txHash !== s.txHash)].slice(0, MAX_KEPT);
}

export function markReceived(
  list: SentSettlement[],
  txHash: string,
  status: FystackSettlementStatus,
): SentSettlement[] {
  if (!status.received) return list;
  return list.map((s) =>
    s.txHash === txHash && !s.received
      ? { ...s, received: { amount: status.amount, at: status.at } }
      : s,
  );
}

/** Confirmed on chain, not yet reported by Fystack, and still worth asking about. */
export function toFollowUp(list: SentSettlement[], now: Date): SentSettlement[] {
  return list.filter(
    (s) =>
      s.chain === "confirmed" &&
      !s.received &&
      now.getTime() - new Date(s.sentAt).getTime() < FOLLOW_UP_MS,
  );
}

export function setChainState(
  list: SentSettlement[],
  txHash: string,
  chain: PaymentState,
): SentSettlement[] {
  return list.map((s) => (s.txHash === txHash ? { ...s, chain: advanceState(s.chain, chain) } : s));
}

/**
 * A payment that may still have landed: no new send while one exists. "pending" until the
 * network decides; "unknown" until a re-check proves the outcome (`recheckPayment`) or the
 * merchant deliberately acknowledges it (`acknowledgeUnknown`).
 */
export function unresolvedSettlement(list: SentSettlement[]): SentSettlement | null {
  return (
    list.find((s) => s.chain === "pending" || (s.chain === "unknown" && s.acknowledged !== true)) ??
    null
  );
}

/**
 * The merchant's explicit "I checked this transaction; allow a new payment". Only for an
 * "unknown" payment: a pending one is still being decided by the network.
 */
export function acknowledgeUnknown(list: SentSettlement[], txHash: string): SentSettlement[] {
  return list.map((s) =>
    s.txHash === txHash && s.chain === "unknown" ? { ...s, acknowledged: true } : s,
  );
}

export class SettlementBlocked extends Error {
  override name = "SettlementBlocked";
  readonly txHash: string;
  readonly state: PaymentState;
  constructor(txHash: string, state: PaymentState = "pending") {
    super(
      state === "unknown"
        ? fill(
            msg(
              "Payment {hash} may have landed (its outcome is unknown); check it before sending again.",
            ),
            { hash: txHash },
          )
        : fill(msg("Payment {hash} is not resolved yet; wait for it before sending again."), {
            hash: txHash,
          }),
    );
    this.txHash = txHash;
    this.state = state;
  }
}

export interface PreparedSettlement extends PaymentBounds {
  hash: string;
  /** The transaction's sequence number (absent for the offline demo). */
  sequence?: string;
  /** Signed envelope, base64 XDR. */
  xdr: string;
}

export interface SendDeps {
  /** The stored list as it is now (all tabs); throws if storage cannot be read. */
  load(): SentSettlement[];
  /** Runs `fn` while no other tab of this desk runs it (`crossTabLock`). */
  lock<T>(fn: () => Promise<T>): Promise<T>;
  /** Builds and signs; throws if it cannot (then nothing was sent). */
  prepare(): Promise<PreparedSettlement>;
  /** Sends; throws when the answer is lost (the payment may have been accepted). */
  submit(xdr: string): Promise<"accepted" | "rejected">;
  /** Follows the payment by hash until its outcome is certain, or gives up with "pending". */
  follow(p: PreparedSettlement): Promise<PaymentState>;
  /** Applies a change to the stored list (read, change, write); throws if it cannot be stored. */
  record(f: (list: SentSettlement[]) => SentSettlement[]): void;
  now(): Date;
  /** MOCK: the offline demo's made-up payments. */
  mock?: boolean;
  /** Longest wait for `prepare` and for `submit`, so a hung RPC cannot hold the lock. */
  timeoutMs?: number;
}

export type SendOutcome =
  | { kind: "rejected" }
  | { kind: "followed"; hash: string; state: PaymentState; answerLost: boolean };

/**
 * One settlement payment, never paid twice by a retry or a second tab. Under a lock shared by
 * the desk's tabs: the stored list is read again, a send is refused while any payment is
 * unresolved, the payment is recorded as pending (with its hash) before it is sent, then sent.
 * A lost answer, a slow ledger or a reload still finds it; only a definite refusal removes it.
 * Storage that cannot be read or written stops the send before anything leaves. Signing and
 * sending each give up after `timeoutMs`, so the lock is never held for long. The final state is
 * recorded only forward: a tab that stopped following never undoes another tab's outcome.
 */
export async function sendSettlement(
  what: { amount: bigint; to: string; from?: string },
  deps: SendDeps,
): Promise<SendOutcome> {
  const sent = await deps.lock(async () => {
    const open = unresolvedSettlement(deps.load());
    if (open) throw new SettlementBlocked(open.txHash, open.chain);
    const timeoutMs = deps.timeoutMs ?? PAYMENT_RPC_TIMEOUT_MS;
    // A hung RPC must not keep the lock (other tabs wait on it): give up, nothing sent yet.
    const p = await withTimeout(deps.prepare(), timeoutMs);
    deps.record((l) =>
      addSettlement(l, {
        txHash: p.hash,
        amount: what.amount.toString(),
        to: what.to,
        ...(what.from === undefined ? {} : { from: what.from }),
        sentAt: deps.now().toISOString(),
        mock: deps.mock ?? false,
        chain: "pending",
        submittedLedger: p.submittedLedger,
        maxLedger: p.maxLedger,
        ...(p.sequence === undefined ? {} : { sequence: p.sequence }),
        received: null,
      }),
    );
    let answer: "accepted" | "rejected" | "lost";
    try {
      // A timeout here is a lost answer: the payment stays pending and is followed by hash.
      answer = await withTimeout(deps.submit(p.xdr), timeoutMs);
    } catch {
      answer = "lost";
    }
    if (answer === "rejected") deps.record((l) => l.filter((s) => s.txHash !== p.hash));
    return { p, answer };
  });
  if (sent.answer === "rejected") return { kind: "rejected" };
  const { p, answer } = sent;
  const state = await deps.follow(p);
  deps.record((l) => setChainState(l, p.hash, state));
  return { kind: "followed", hash: p.hash, state, answerLost: answer === "lost" };
}

export interface LockLike {
  request<T>(name: string, options: { signal: AbortSignal }, fn: () => Promise<T>): Promise<T>;
}

export class LockBusy extends Error {
  override name = "LockBusy";
  constructor() {
    super(msg("Another tab of this desk is sending; try again in a moment."));
  }
}

const sleepMs = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

interface Lease {
  id?: unknown;
  until?: unknown;
}

function readLease(store: Pick<Storage, "getItem">, key: string): Lease | null {
  try {
    return JSON.parse(store.getItem(key) ?? "null") as Lease | null;
  } catch {
    return null;
  }
}

/**
 * A lock shared by this desk's tabs: the Web Locks API where the browser has it, else a lease in
 * localStorage (best effort: written, then read back to check it is ours; renewed while held and
 * expiring `leaseMs` after the last renewal, so a closed tab cannot hold it). Either way it gives
 * up with `LockBusy` if it cannot be had within `waitMs`.
 */
export function crossTabLock(
  name: string,
  store: Pick<Storage, "getItem" | "setItem" | "removeItem">,
  locks: LockLike | undefined,
  opts: { leaseMs?: number; waitMs?: number; now?: () => number; sleep?: typeof sleepMs } = {},
): <T>(fn: () => Promise<T>) => Promise<T> {
  const leaseMs = opts.leaseMs ?? 60_000;
  const waitMs = opts.waitMs ?? 15_000;
  if (locks) {
    return async (fn) => {
      const give = new AbortController();
      const timer = setTimeout(() => give.abort(), waitMs);
      const got: { lock: boolean } = { lock: false };
      try {
        return await locks.request(name, { signal: give.signal }, () => {
          got.lock = true;
          clearTimeout(timer);
          return fn();
        });
      } catch (e) {
        if (!got.lock && give.signal.aborted) throw new LockBusy();
        throw e;
      } finally {
        clearTimeout(timer);
      }
    };
  }
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? sleepMs;
  const key = `${name}.lease`;
  const write = (id: string) => store.setItem(key, JSON.stringify({ id, until: now() + leaseMs }));
  return async (fn) => {
    const me = mockTxHash();
    const start = now();
    for (;;) {
      const held = readLease(store, key);
      if (!held || typeof held.until !== "number" || held.until <= now()) {
        write(me);
        await sleep(20); // let a tab that wrote at the same moment be seen
        if (readLease(store, key)?.id === me) break;
      }
      if (now() - start > waitMs) throw new LockBusy();
      await sleep(100);
    }
    // Renew while `fn` runs, so a slow call never lets another tab in. Compare and set: renew
    // only while the lease is still ours, read it back, and stop for good once it is not.
    const renew = setInterval(
      () => {
        if (readLease(store, key)?.id === me) write(me);
        if (readLease(store, key)?.id !== me) clearInterval(renew);
      },
      Math.max(1, Math.floor(leaseMs / 3)),
    );
    try {
      return await fn();
    } finally {
      clearInterval(renew);
      if (readLease(store, key)?.id === me) store.removeItem(key);
    }
  };
}

/**
 * Follows unresolved payments by hash until each resolves. Lives outside React's effect cycle,
 * so a re-render never strands a payment. `follow` starts a follower for a pending payment (or
 * joins the running one) and resolves with its final state; `sync` does the same for every
 * pending payment in a list (idempotent); `stop` ends them all and forgets them, so a later
 * `sync` starts afresh.
 */
export class Followers {
  private readonly running = new Map<string, { stopped: boolean; done: Promise<PaymentState> }>();
  private readonly lookup: (s: SentSettlement) => Promise<TxLookup>;
  private readonly onResolved: (hash: string, state: PaymentState) => void;
  private readonly opts: FollowOptions;

  constructor(
    lookup: (s: SentSettlement) => Promise<TxLookup>,
    onResolved: (hash: string, state: PaymentState) => void,
    opts: FollowOptions = {},
  ) {
    this.lookup = lookup;
    this.onResolved = onResolved;
    this.opts = opts;
  }

  isFollowing(hash: string): boolean {
    return this.running.has(hash);
  }

  follow(s: SentSettlement): Promise<PaymentState> {
    const existing = this.running.get(s.txHash);
    if (existing) return existing.done;
    const run: { stopped: boolean; done: Promise<PaymentState> } = {
      stopped: false,
      done: Promise.resolve<PaymentState>("pending"),
    };
    run.done = (async () => {
      let state: PaymentState = "pending";
      while (!run.stopped && state === "pending") {
        state = await followPayment(() => this.lookup(s), s, {
          ...this.opts,
          stopped: () => run.stopped,
        });
      }
      if (this.running.get(s.txHash) === run) this.running.delete(s.txHash);
      if (!run.stopped && state !== "pending") this.onResolved(s.txHash, state);
      return state;
    })();
    this.running.set(s.txHash, run);
    return run.done;
  }

  sync(list: SentSettlement[]): void {
    for (const s of list) if (s.chain === "pending") void this.follow(s);
  }

  stop(): void {
    for (const run of this.running.values()) run.stopped = true;
    this.running.clear();
  }
}

/** MOCK: how long the offline demo's payments take to "land". */
export const MOCK_CONFIRM_MS = 2_500;

/** MOCK: the offline demo's network: a payment lands `MOCK_CONFIRM_MS` after it was sent. */
export function mockLookup(s: SentSettlement, now: Date): TxLookup {
  const landed = now.getTime() - new Date(s.sentAt).getTime() >= MOCK_CONFIRM_MS;
  return { status: landed ? "SUCCESS" : "NOT_FOUND", latestLedger: 0, oldestLedger: 0 };
}

/** MOCK: a made-up transaction hash for the offline demo. */
export function mockTxHash(): string {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: "no-store" });
  const body = (await r.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!r.ok || !body) {
    throw new Error(body?.error ?? fill(msg("The server answered {status}"), { status: r.status }));
  }
  return body;
}

export const fetchFystackWallet = () => getJson<FystackWalletInfo>("/api/fystack/wallet");
export const fetchSettlementStatus = (txHash: string) =>
  getJson<FystackSettlementStatus>(`/api/fystack/settlement?tx=${encodeURIComponent(txHash)}`);
