/**
 * How the merchant finds its holds: `hold_created` events with its address as a topic (RPC keeps
 * about 7 days of events), plus approvals made in this browser. Each hold is matched to a
 * request by its rule name (`arrha <request id>`).
 */
import { requestIdFromRuleName } from "./encoding.ts";
import { ChainError } from "./errors.ts";
import type { HoldStepEvent } from "./reader.ts";
import { type HoldRef, type LocalStore, addRef } from "./local-store.ts";

/** First scan looks back about one day. */
export const FIRST_SCAN_LEDGERS = 17_280;

/** A rule this new (about a minute) may only be missing from an RPC node that is behind. */
const NEW_RULE_LEDGERS = 12;

export interface ScanReads {
  contextRule(account: string, ruleId: number): Promise<{ name: string }>;
  holdCreatedEvents(
    filter: { merchant: string },
    startLedger: number,
  ): Promise<{
    events: { account: string; ruleId: number; ledger?: number }[];
    steps: HoldStepEvent[];
    latestLedger: number;
  }>;
}

export interface ScanResult {
  /** Every hold known so far, also after a failed scan. */
  holds: HoldRef[];
  /** Why new holds may be missing from `holds`; null when the scan reached the latest ledger. */
  error: unknown;
}

/**
 * Holds the merchant may have, from events since the last scan and from local approvals.
 *
 * The cursor moves only after every event before it is in `holds` and every rule name was read
 * (or is gone for good), so a failed scan reads the same range again. It never throws: known
 * holds are still listed from their records, and the caller decides what to do with `error`.
 */
export async function scanMerchantHolds(
  reads: ScanReads,
  store: LocalStore,
  merchant: string,
  latest: number,
): Promise<ScanResult> {
  store.forgetOldNetwork(latest);
  const scan = store.scan(merchant, Math.max(1, latest - FIRST_SCAN_LEDGERS));
  // Same-browser approvals are known before the event scan reaches them.
  for (const s of store.requests()) {
    if (s.request.merchant === merchant && s.payer && s.ruleId !== null) {
      addRef(scan, s.payer, s.ruleId, s.request.id);
    }
  }
  let error: unknown = null;
  try {
    const { events, steps, latestLedger } = await reads.holdCreatedEvents(
      { merchant },
      scan.fromLedger,
    );
    store.addSteps(steps);
    for (const ev of events) {
      const known = scan.holds.find((h) => h.account === ev.account && h.ruleId === ev.ruleId);
      if (known?.requestId) continue;
      let requestId: string | null = null;
      try {
        requestId = requestIdFromRuleName((await reads.contextRule(ev.account, ev.ruleId)).name);
      } catch (e) {
        // A removed rule has no name; the hold record says the rest. Anything but the
        // contract's answer (a dropped connection) is read again by the next scan, and so is a
        // rule made just now: the node asked may not have it yet.
        const isNew = latestLedger - (ev.ledger ?? 0) < NEW_RULE_LEDGERS;
        if (isNew || !(e instanceof ChainError)) error ??= e;
      }
      addRef(scan, ev.account, ev.ruleId, requestId);
    }
    if (error === null) scan.fromLedger = Math.max(scan.fromLedger, latestLedger);
  } catch (e) {
    error = e;
  }
  store.saveScan(merchant, scan);
  return { holds: scan.holds, error };
}
