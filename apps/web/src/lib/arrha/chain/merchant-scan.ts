/**
 * How the merchant finds its holds: `hold_created` events with its address as a topic (RPC keeps
 * about 7 days of events), plus approvals made in this browser. Each hold is matched to a
 * request by its rule name (`arrha <request id>`).
 */
import { requestIdFromRuleName } from "./encoding.ts";
import { type HoldRef, type LocalStore, addRef } from "./local-store.ts";

/** First scan looks back about one day. */
export const FIRST_SCAN_LEDGERS = 17_280;

export interface ScanReads {
  contextRule(account: string, ruleId: number): Promise<{ name: string }>;
  holdCreatedEvents(
    filter: { merchant: string },
    startLedger: number,
  ): Promise<{ events: { account: string; ruleId: number }[]; latestLedger: number }>;
}

/** Holds the merchant may have, from events since the last scan and from local approvals. */
export async function scanMerchantHolds(
  reads: ScanReads,
  store: LocalStore,
  merchant: string,
  latest: number,
): Promise<HoldRef[]> {
  const scan = store.scan(merchant, Math.max(1, latest - FIRST_SCAN_LEDGERS));
  // Same-browser approvals are known before the event scan reaches them.
  for (const s of store.requests()) {
    if (s.request.merchant === merchant && s.payer && s.ruleId !== null) {
      addRef(scan, s.payer, s.ruleId, s.request.id);
    }
  }
  try {
    const { events, latestLedger } = await reads.holdCreatedEvents({ merchant }, scan.fromLedger);
    for (const ev of events) {
      if (scan.holds.some((h) => h.account === ev.account && h.ruleId === ev.ruleId)) continue;
      let requestId: string | null = null;
      try {
        requestId = requestIdFromRuleName((await reads.contextRule(ev.account, ev.ruleId)).name);
      } catch {
        // A removed rule has no name; the hold record says the rest.
      }
      addRef(scan, ev.account, ev.ruleId, requestId);
    }
    scan.fromLedger = Math.max(scan.fromLedger, latestLedger);
  } catch {
    // Event scanning is best effort; known holds are still listed from their records.
  }
  store.saveScan(merchant, scan);
  return scan.holds;
}
