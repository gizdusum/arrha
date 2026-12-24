/**
 * The desk's search for new holds (review, 22 Dec 2026): the scan position never moved past the
 * first scan, so about a week later it pointed at ledgers the RPC no longer keeps, every scan
 * failed, the failure was swallowed, and new approvals from other devices never showed.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { rpc } from "@stellar/stellar-sdk";
import { ChainError } from "./errors.ts";
import { type KeyValueStore, LocalStore } from "./local-store.ts";
import { FIRST_SCAN_LEDGERS, type ScanReads, scanMerchantHolds } from "./merchant-scan.ts";
import { ChainReader } from "./reader.ts";

const MERCHANT = "GD4BVKSEUKL2AINU6ENPUJZ3Q5DCMPABUF2WTSBZVC33CBWJZBWYCA2L";
const PAYER = "CAN236N4ZPHU4P34QZJ3S7UKEXTJJRQM4Z4V25OMV66U2FSLP322UMYU";
const POLICY = "CDO56TTNYVURFM4VZB2ASQHKHXYGGVUC7LNPSCNRNFPZMLH54XTHST3V";
const TOKEN = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const DAY = 17_280;
const RETENTION = 7 * DAY;
const T0 = 1_000_000;

function memoryStore(): KeyValueStore {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
}

const tab = (store: KeyValueStore) => new LocalStore(store, () => new Date("2026-12-22T10:00:00Z"));

/** A chain whose RPC refuses a start older than its retention, like the real one. */
class FakeEvents implements ScanReads {
  latest = T0;
  created: { ruleId: number; ledger: number }[] = [];
  starts: number[] = [];
  down = false;
  nameError: Error | null = null;

  contextRule(_account: string, ruleId: number) {
    return this.nameError
      ? Promise.reject(this.nameError)
      : Promise.resolve({ name: `arrha request${String(ruleId)}` });
  }

  holdCreatedEvents(_filter: { merchant: string }, startLedger: number) {
    this.starts.push(startLedger);
    if (this.down) return Promise.reject(new Error("fetch failed"));
    if (startLedger < this.latest - RETENTION) {
      return Promise.reject(new Error("startLedger must be within the ledger range"));
    }
    return Promise.resolve({
      events: this.created
        .filter((e) => e.ledger >= startLedger && e.ledger <= this.latest)
        .map((e) => ({ account: PAYER, ruleId: e.ruleId })),
      steps: [],
      latestLedger: this.latest,
    });
  }
}

const scan = (reads: ScanReads & { latest: number }, store: LocalStore) =>
  scanMerchantHolds(reads, store, MERCHANT, reads.latest);
const rules = (r: { holds: { ruleId: number }[] }) => r.holds.map((h) => h.ruleId).sort();

test("a desk open for ten days still finds a hold approved on another device", async () => {
  const chain = new FakeEvents();
  const desk = tab(memoryStore());
  for (let day = 0; day < 10; day++) {
    chain.latest = T0 + day * DAY;
    assert.equal((await scan(chain, desk)).error, null, `day ${String(day)}`);
  }
  chain.created.push({ ruleId: 5, ledger: chain.latest + 10 });
  chain.latest += 20;
  assert.deepEqual(rules(await scan(chain, desk)), [5]);
  // Each scan starts where the last one stopped, not at the first one's start.
  assert.equal(chain.starts.at(-1), T0 + 9 * DAY);
});

test("two tabs with different holds: the later position wins and no hold is lost", async () => {
  const chain = new FakeEvents();
  const store = memoryStore();
  const a = tab(store);
  const b = tab(store);
  chain.created.push({ ruleId: 1, ledger: T0 - 5 });
  assert.deepEqual(rules(await scan(chain, a)), [1]);
  chain.latest += 100;
  chain.created.push({ ruleId: 2, ledger: T0 + 50 });
  assert.deepEqual(rules(await scan(chain, b)), [1, 2]);
  chain.latest += 100;
  assert.deepEqual(rules(await scan(chain, a)), [1, 2]);
  assert.equal(tab(store).scan(MERCHANT, 0).fromLedger, T0 + 200);
});

test("a tab that has not scanned yet starts at the other tab's position, so no gap opens", async () => {
  const chain = new FakeEvents();
  const store = memoryStore();
  const late = tab(store); // Opened before anything was stored.
  await scan(chain, tab(store));
  // Three days later only the second tab is left; a hold landed on the first of them.
  chain.created.push({ ruleId: 7, ledger: T0 + 100 });
  chain.latest = T0 + 3 * DAY;
  assert.ok(T0 + 100 < chain.latest - FIRST_SCAN_LEDGERS);
  assert.deepEqual(rules(await scan(chain, late)), [7]);
});

test("a failed scan says so, keeps the known holds and does not move the position", async () => {
  const chain = new FakeEvents();
  const desk = tab(memoryStore());
  chain.created.push({ ruleId: 1, ledger: T0 });
  await scan(chain, desk);
  chain.created.push({ ruleId: 2, ledger: T0 + 5 });
  chain.latest += 10;
  chain.down = true;
  const failed = await scan(chain, desk);
  assert.match(String(failed.error), /fetch failed/);
  assert.deepEqual(rules(failed), [1]);
  chain.down = false;
  const next = await scan(chain, desk);
  assert.equal(next.error, null);
  assert.deepEqual(rules(next), [1, 2]);
});

test("a rule name lost to a dropped connection is read again; a removed rule's is not", async () => {
  const chain = new FakeEvents();
  const desk = tab(memoryStore());
  chain.created.push({ ruleId: 3, ledger: T0 });
  chain.nameError = new Error("fetch failed");
  const first = await scan(chain, desk);
  assert.notEqual(first.error, null);
  assert.deepEqual(first.holds, [{ account: PAYER, ruleId: 3, requestId: null }]);
  chain.nameError = null;
  chain.latest += 10;
  const second = await scan(chain, desk);
  assert.equal(second.error, null);
  assert.equal(second.holds.length, 1);
  assert.notEqual(second.holds[0]?.requestId, null);

  const removed = new FakeEvents();
  removed.created.push({ ruleId: 4, ledger: T0 });
  removed.nameError = new ChainError("READ_FAILED", "get_context_rule failed: ContextRuleNotFound");
  const gone = await scan(removed, tab(memoryStore()));
  assert.equal(gone.error, null);
  assert.deepEqual(rules(gone), [4]);
});

/** A `ChainReader` on a fake RPC; `cursors` are the ledgers each page stops at. */
function readerOn(health: { oldestLedger: number; latestLedger: number }, cursors: number[]) {
  const starts: number[] = [];
  let page = 0;
  const server = {
    getHealth: () => Promise.resolve({ status: "healthy", ...health }),
    getEvents: (req: { startLedger?: number }) => {
      if (req.startLedger !== undefined) starts.push(req.startLedger);
      const at = cursors[Math.min(page++, cursors.length - 1)] ?? health.latestLedger;
      return Promise.resolve({
        events: [],
        cursor: `${String(BigInt(at) << 32n)}-0`,
        latestLedger: health.latestLedger,
      });
    },
  } as unknown as rpc.Server;
  const reader = new ChainReader(
    {
      rpcUrl: "https://rpc.invalid",
      networkPassphrase: "Test SDF Network ; September 2015",
      policyId: POLICY,
      token: TOKEN,
    },
    server,
  );
  return { reader, starts };
}

test("event reads start inside the ledgers the RPC still has", async () => {
  const health = { oldestLedger: 500_000, latestLedger: 620_000 };
  const { reader, starts } = readerOn(health, [620_000]);
  const r = await reader.holdCreatedEvents({ merchant: MERCHANT }, 1);
  assert.equal(r.latestLedger, 620_000);
  await reader.outgoingTransfers(PAYER, 1);
  await reader.holdCreatedEvents({ merchant: MERCHANT }, 600_000);
  // The node that answers can be a few ledgers behind the one that set the position.
  await reader.holdCreatedEvents({ merchant: MERCHANT }, 620_003);
  assert.deepEqual(starts, [500_001, 500_001, 600_000, 620_000]);
});

test("a read that stops at the page cap reports where it stopped, not the latest ledger", async () => {
  const { reader } = readerOn({ oldestLedger: 500_000, latestLedger: 620_000 }, [510_000]);
  const r = await reader.holdCreatedEvents({ merchant: MERCHANT }, 1);
  assert.equal(r.latestLedger, 510_000);
});

test("a rule made just now that the asked node does not have yet is read again", async () => {
  const chain = new FakeEvents();
  const desk = tab(memoryStore());
  const reads: ScanReads & { latest: number } = {
    latest: T0,
    contextRule: (a, id) => chain.contextRule(a, id),
    holdCreatedEvents: async (f, start) => {
      const r = await chain.holdCreatedEvents(f, start);
      return { ...r, events: r.events.map((e) => ({ ...e, ledger: T0 })) };
    },
  };
  chain.created.push({ ruleId: 6, ledger: T0 });
  chain.nameError = new ChainError("READ_FAILED", "get_context_rule failed: ContextRuleNotFound");
  assert.notEqual((await scan(reads, desk)).error, null);
  chain.nameError = null;
  chain.latest += 1;
  const next = await scan(reads, desk);
  assert.equal(next.error, null);
  assert.equal(next.holds[0]?.requestId, "request6");
});

test("after a testnet reset the desk forgets the old holds, says so, and finds new ones", async () => {
  const chain = new FakeEvents();
  const store = memoryStore();
  const desk = tab(store);
  const guest = tab(store); // A second window that never scans.
  const request = (id: string) => ({
    v: 1 as const,
    id,
    merchant: MERCHANT,
    merchantName: "Hotel",
    reference: "204",
    token: "T",
    amount: "1",
    expiresAt: "2027-01-10T10:00:00Z",
  });
  const old = desk.addRequest(request("old"));
  desk.update(old, { status: "approved", payer: PAYER, ruleId: 1 }, { kind: "approved" });
  desk.addRequest(request("open"));
  chain.created.push({ ruleId: 1, ledger: T0 });
  await scan(chain, desk);
  guest.reload();
  assert.equal(desk.lostHolds(MERCHANT), false);

  // The network starts over; its ledgers count from 1.
  chain.created = [];
  chain.latest = 5_000;
  assert.deepEqual(rules(await scan(chain, desk)), []);
  assert.equal(desk.lostHolds(MERCHANT), true);
  assert.deepEqual(
    desk.requests().map((r) => r.request.id),
    ["open"],
  );
  // The other window's old memory does not bring them back.
  guest.addRequest(request("new"));
  assert.equal(guest.request("old"), undefined);
  assert.equal(guest.lostHolds(MERCHANT), true);

  // A hold approved on another phone a while before the next look is found.
  chain.created.push({ ruleId: 9, ledger: 5_010 });
  chain.latest = 5_100;
  assert.deepEqual(rules(await scan(chain, desk)), [9]);

  desk.lostHoldsSeen(MERCHANT);
  guest.reload();
  assert.equal(guest.lostHolds(MERCHANT), false);
  assert.equal(tab(store).lostHolds(MERCHANT), false);
});

test("a ledger of 0, or none, is not a reset", async () => {
  const chain = new FakeEvents();
  const desk = tab(memoryStore());
  chain.created.push({ ruleId: 1, ledger: T0 });
  await scan(chain, desk);
  for (const told of [0, -1, NaN, null, undefined] as number[]) {
    desk.forgetOldNetwork(told);
    assert.deepEqual(rules(desk.scan(MERCHANT, 1)), [1], String(told));
  }
  desk.forgetOldNetwork(1);
  assert.deepEqual(rules(desk.scan(MERCHANT, 1)), []);
});

test("an RPC node hours behind is not a reset", async () => {
  const chain = new FakeEvents();
  const desk = tab(memoryStore());
  chain.created.push({ ruleId: 1, ledger: T0 });
  await scan(chain, desk);
  chain.latest -= DAY / 2;
  assert.deepEqual(rules(await scan(chain, desk)), [1]);
});
