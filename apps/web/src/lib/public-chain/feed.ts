/**
 * The public ledger feed: recent Arrha holds, captures and releases read from the policy
 * contract's events on Stellar testnet. Read only, server side, cached, fail soft.
 *
 * Used by `GET /api/chain/ledger` (the landing's "Live from testnet" and `/ledger`). Nothing
 * here signs or submits, and nothing here spends relay or faucet budget.
 */
import { rpc, scValToNative, xdr, type rpc as RpcTypes } from "@stellar/stellar-sdk";
import { z } from "zod";

export type FeedKind = "hold" | "capture" | "release";

/** One event, as the browser receives it: amounts as 7-decimal strings of the smallest unit. */
export interface FeedItem {
  kind: FeedKind;
  /** The payer's smart account. */
  account: string;
  merchant: string;
  ruleId: number;
  /** Held (hold), captured by this call (capture) or freed (release), in stroops. */
  amount: string;
  /** Capture only: what the merchant can still capture. */
  remaining?: string;
  /** Hold only: last ledger at which a capture is accepted. */
  validUntil?: number;
  ledger: number;
  at: string;
  txHash: string;
  /** Stable id: the RPC event id. */
  id: string;
}

export type Feed =
  | {
      ok: true;
      items: FeedItem[];
      latestLedger: number;
      /** First ledger the search covered (the RPC keeps about 7 days of events). */
      fromLedger: number;
      fetchedAt: string;
    }
  | { ok: false; reason: string; fetchedAt: string };

const strkey = z.string().regex(/^[GC][A-Z2-7]{55}$/);
const u32 = z.number().int().nonnegative();
const i128 = z.bigint();

const NAMES: Record<string, FeedKind> = {
  hold_created: "hold",
  hold_captured: "capture",
  hold_released: "release",
};

const Created = z.object({ rule_id: u32, amount: i128, valid_until: u32 });
const Captured = z.object({ rule_id: u32, amount: i128, remaining: i128 });
const Released = z.object({ rule_id: u32, released: i128 });

/** Minimal event shape this parser reads (a subset of the RPC's `EventResponse`). */
export interface RawEvent {
  id: string;
  topic: xdr.ScVal[];
  value: xdr.ScVal;
  ledger: number;
  ledgerClosedAt: string;
  txHash: string;
}

/** One RPC event as a feed item, or null when it is not a hold event this page shows. */
export function parseFeedEvent(e: RawEvent): FeedItem | null {
  if (e.topic.length < 4) return null;
  const [ns, name, account, merchant] = e.topic.map((t) => scValToNative(t) as unknown);
  if (ns !== "arrha" || typeof name !== "string") return null;
  const kind = NAMES[name];
  if (kind === undefined) return null;
  const parties = { account: strkey.parse(account), merchant: strkey.parse(merchant) };
  const base = {
    kind,
    ...parties,
    ledger: e.ledger,
    at: new Date(e.ledgerClosedAt).toISOString(),
    txHash: e.txHash,
    id: e.id,
  };
  const body = scValToNative(e.value) as unknown;
  if (kind === "hold") {
    const v = Created.parse(body);
    return { ...base, ruleId: v.rule_id, amount: v.amount.toString(), validUntil: v.valid_until };
  }
  if (kind === "capture") {
    const v = Captured.parse(body);
    return {
      ...base,
      ruleId: v.rule_id,
      amount: v.amount.toString(),
      remaining: v.remaining.toString(),
    };
  }
  const v = Released.parse(body);
  return { ...base, ruleId: v.rule_id, amount: v.released.toString() };
}

/** Newest first, at most `limit`, no duplicates. */
export function newestFirst(items: readonly FeedItem[], limit: number): FeedItem[] {
  const seen = new Set<string>();
  return [...items]
    .sort((a, b) => b.ledger - a.ledger || b.id.localeCompare(a.id))
    .filter((i) => (seen.has(i.id) ? false : (seen.add(i.id), true)))
    .slice(0, limit);
}

/** Ledgers per search window (about 14 hours at 5 s a ledger). */
export const WINDOW = 10_000;
/** How far back the feed looks at most: the RPC keeps about 7 days. */
export const MAX_WINDOWS = 12;
export const FEED_LIMIT = 30;

/**
 * Windows from newest to oldest: [start, end] pairs covering (oldest, latest], each at most
 * `WINDOW` ledgers. Pure, so the paging is tested without a network.
 */
export function windows(latest: number, oldest: number, size = WINDOW, max = MAX_WINDOWS) {
  const out: { start: number; end: number }[] = [];
  let end = latest;
  while (end > oldest && out.length < max) {
    const start = Math.max(oldest + 1, end - size + 1);
    out.push({ start, end });
    end = start - 1;
  }
  return out;
}

function sym(s: string): string {
  return xdr.ScVal.scvSymbol(s).toXdr("base64");
}

/** Reads events window by window, newest first, until it has `limit` or runs out of history. */
export async function readFeed(
  server: Pick<RpcTypes.Server, "getEvents" | "getHealth">,
  policyId: string,
  limit = FEED_LIMIT,
): Promise<{ items: FeedItem[]; latestLedger: number; fromLedger: number }> {
  const health = await server.getHealth();
  const filters: rpc.Api.EventFilter[] = [
    {
      type: "contract",
      contractIds: [policyId],
      topics: Object.keys(NAMES).map((n) => [sym("arrha"), sym(n), "*", "*"]),
    },
  ];
  const found: FeedItem[] = [];
  let fromLedger = health.latestLedger;
  for (const w of windows(health.latestLedger, health.oldestLedger)) {
    fromLedger = w.start;
    let page = await server.getEvents({
      startLedger: w.start,
      endLedger: w.end + 1,
      filters,
      limit: 100,
    });
    // A full page may not reach the window's end: follow the cursor (bounded).
    for (let i = 0; i < 10; i++) {
      for (const e of page.events) {
        if (e.ledger > w.end) continue;
        // One malformed event is skipped, not allowed to empty the whole feed.
        let item: FeedItem | null = null;
        try {
          item = parseFeedEvent(e);
        } catch {
          item = null;
        }
        if (item) found.push(item);
      }
      if (page.events.length < 100) break;
      page = await server.getEvents({ cursor: page.cursor, filters, limit: 100 });
    }
    if (found.length >= limit) break;
  }
  return { items: newestFirst(found, limit), latestLedger: health.latestLedger, fromLedger };
}
