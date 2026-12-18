/**
 * The desk's record of USDC it sent to its Fystack settlement wallet, kept in this browser's
 * localStorage, and the rules for following them up. Pure helpers plus one fetch; no Stellar SDK.
 */
import type { FystackSettlementStatus, FystackWalletInfo } from "./types.ts";

/** The desk panel shows only with `NEXT_PUBLIC_ARRHA_FYSTACK=on` (read when the app is built). */
export const FYSTACK_ON = process.env.NEXT_PUBLIC_ARRHA_FYSTACK === "on";

const KEY = "arrha.fystack-settlements.v1";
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
    typeof o.mock === "boolean"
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

/** Settlements still worth asking about. */
export function toFollowUp(list: SentSettlement[], now: Date): SentSettlement[] {
  return list.filter(
    (s) => !s.received && now.getTime() - new Date(s.sentAt).getTime() < FOLLOW_UP_MS,
  );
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
