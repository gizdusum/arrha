/**
 * The desk's record of USDC it sent to its Fystack settlement wallet, kept in this browser's
 * localStorage, and the rules for following them up. Pure helpers plus one fetch; no Stellar SDK.
 */
import type { PaymentBounds, PaymentState } from "../arrha/chain/payment.ts";
import type { FystackSettlementStatus, FystackWalletInfo } from "./types.ts";

/** The desk panel shows only with `NEXT_PUBLIC_ARRHA_FYSTACK=on` (read when the app is built). */
export const FYSTACK_ON = process.env.NEXT_PUBLIC_ARRHA_FYSTACK === "on";

const KEY = "arrha.fystack-settlements.v2";
/** Kept in the list; older ones drop off. */
const MAX_KEPT = 20;
/** How long the desk keeps asking whether Fystack saw a deposit. */
export const FOLLOW_UP_MS = 30 * 60_000;

export interface SentSettlement {
  txHash: string;
  /** Stroops, as a decimal string (bigint does not survive JSON). */
  amount: string;
  to: string;
  sentAt: string;
  /** MOCK: not on chain; the hash is made up. */
  mock: boolean;
  /** What the network says of the payment (`followPayment`); "pending" blocks a new send. */
  chain: PaymentState;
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
    typeof o.maxLedger === "number"
  );
}

export function loadSettlements(store: Pick<Storage, "getItem">): SentSettlement[] {
  try {
    const raw: unknown = JSON.parse(store.getItem(KEY) ?? "[]");
    return Array.isArray(raw)
      ? raw.filter(isSent).map((s) => ({ ...s, received: s.received ?? null }))
      : [];
  } catch {
    return [];
  }
}

export function saveSettlements(store: Pick<Storage, "setItem">, list: SentSettlement[]): void {
  store.setItem(KEY, JSON.stringify(list.slice(0, MAX_KEPT)));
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
  return list.map((s) => (s.txHash === txHash ? { ...s, chain } : s));
}

/** A payment whose outcome is not known yet: no new send until it resolves. */
export function unresolvedSettlement(list: SentSettlement[]): SentSettlement | null {
  return list.find((s) => s.chain === "pending") ?? null;
}

export class SettlementBlocked extends Error {
  override name = "SettlementBlocked";
  readonly txHash: string;
  constructor(txHash: string) {
    super(`Payment ${txHash} is not resolved yet; wait for it before sending again.`);
    this.txHash = txHash;
  }
}

export interface PreparedSettlement extends PaymentBounds {
  hash: string;
  /** Signed envelope, base64 XDR. */
  xdr: string;
}

export interface SendDeps {
  /** Builds and signs; throws if it cannot (then nothing was sent). */
  prepare(): Promise<PreparedSettlement>;
  /** Sends; throws when the answer is lost (the payment may have been accepted). */
  submit(xdr: string): Promise<"accepted" | "rejected">;
  /** Follows the payment by hash until its outcome is certain, or gives up with "pending". */
  follow(p: PreparedSettlement): Promise<PaymentState>;
  /** Applies a change to the stored list. */
  record(f: (list: SentSettlement[]) => SentSettlement[]): void;
  now(): Date;
}

export type SendOutcome =
  | { kind: "rejected" }
  | { kind: "followed"; hash: string; state: PaymentState; answerLost: boolean };

/**
 * One settlement payment, never paid twice by a retry: refused while another is unresolved; the
 * payment is recorded as pending (with its hash) before it is sent, so a lost answer, a slow
 * ledger or a reload still finds it; only a definite refusal removes it.
 */
export async function sendSettlement(
  list: SentSettlement[],
  what: { amount: bigint; to: string },
  deps: SendDeps,
): Promise<SendOutcome> {
  const open = unresolvedSettlement(list);
  if (open) throw new SettlementBlocked(open.txHash);
  const p = await deps.prepare();
  deps.record((l) =>
    addSettlement(l, {
      txHash: p.hash,
      amount: what.amount.toString(),
      to: what.to,
      sentAt: deps.now().toISOString(),
      mock: false,
      chain: "pending",
      submittedLedger: p.submittedLedger,
      maxLedger: p.maxLedger,
      received: null,
    }),
  );
  let answer: "accepted" | "rejected" | "lost";
  try {
    answer = await deps.submit(p.xdr);
  } catch {
    answer = "lost";
  }
  if (answer === "rejected") {
    deps.record((l) => l.filter((s) => s.txHash !== p.hash));
    return { kind: "rejected" };
  }
  const state = await deps.follow(p);
  deps.record((l) => setChainState(l, p.hash, state));
  return { kind: "followed", hash: p.hash, state, answerLost: answer === "lost" };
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
    throw new Error(body?.error ?? `The server answered ${r.status}`);
  }
  return body;
}

export const fetchFystackWallet = () => getJson<FystackWalletInfo>("/api/fystack/wallet");
export const fetchSettlementStatus = (txHash: string) =>
  getJson<FystackSettlementStatus>(`/api/fystack/settlement?tx=${encodeURIComponent(txHash)}`);
