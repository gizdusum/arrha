import assert from "node:assert/strict";
import { test } from "node:test";
import { Address, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { makeCache } from "./cache.ts";
import {
  newestFirst,
  parseFeedEvent,
  readFeed,
  windows,
  type FeedItem,
  type RawEvent,
} from "./feed.ts";

const ACCOUNT = "CBQ5ROQHWFWQPZP6HALZSA6ZE33TCMYZ76CVSGA4FWVSMKL746IPNXME";
const MERCHANT = "GC25XA3LIQBIYGKLXZOJMQNRTZMGVSJKEIZFXKIGPACK676JXBTBMXW7";

function ev(name: string, body: Record<string, unknown>, ledger: number, id = `${ledger}-0`) {
  const value = nativeToScVal(body, {
    type: Object.fromEntries(
      Object.entries(body).map(([k, v]) => [k, ["symbol", typeof v === "bigint" ? "i128" : "u32"]]),
    ),
  });
  return {
    id,
    topic: [
      xdr.ScVal.scvSymbol("arrha"),
      xdr.ScVal.scvSymbol(name),
      new Address(ACCOUNT).toScVal(),
      new Address(MERCHANT).toScVal(),
    ],
    value,
    ledger,
    ledgerClosedAt: "2026-12-19T08:25:25Z",
    txHash: "ab".repeat(32),
  } satisfies RawEvent;
}

test("hold, capture and release events become feed items", () => {
  const hold = parseFeedEvent(
    ev("hold_created", { rule_id: 1, amount: 200_0000000n, valid_until: 500 }, 10),
  );
  assert.ok(hold);
  assert.deepEqual(
    { kind: hold.kind, amount: hold.amount, validUntil: hold.validUntil, rule: hold.ruleId },
    { kind: "hold", amount: "2000000000", validUntil: 500, rule: 1 },
  );
  assert.equal(hold.account, ACCOUNT);
  assert.equal(hold.merchant, MERCHANT);
  assert.equal(hold.at, "2026-12-19T08:25:25.000Z");

  const cap = parseFeedEvent(
    ev(
      "hold_captured",
      { rule_id: 1, amount: 140_0000000n, captured_total: 140_0000000n, remaining: 60_0000000n },
      11,
    ),
  );
  assert.ok(cap);
  assert.equal(cap.kind, "capture");
  assert.equal(cap.amount, "1400000000");
  assert.equal(cap.remaining, "600000000");

  const rel = parseFeedEvent(ev("hold_released", { rule_id: 1, released: 60_0000000n }, 12));
  assert.ok(rel);
  assert.equal(rel.kind, "release");
  assert.equal(rel.amount, "600000000");
});

test("other events are skipped, malformed hold events throw", () => {
  assert.equal(parseFeedEvent(ev("guard_installed", { rule_id: 0 }, 1)), null);
  assert.throws(() => parseFeedEvent(ev("hold_created", { rule_id: 1 }, 1)));
});

test("the feed is newest first, without duplicates, capped", () => {
  const item = (ledger: number, id: string) => ({ ledger, id }) as FeedItem;
  const out = newestFirst([item(1, "a"), item(3, "c"), item(2, "b"), item(3, "c")], 2);
  assert.deepEqual(
    out.map((i) => i.id),
    ["c", "b"],
  );
});

test("search windows walk back from the latest ledger and stop at the RPC's history", () => {
  assert.deepEqual(windows(100, 70, 20), [
    { start: 81, end: 100 },
    { start: 71, end: 80 },
  ]);
  assert.deepEqual(windows(100, 0, 10, 2), [
    { start: 91, end: 100 },
    { start: 81, end: 90 },
  ]);
  assert.deepEqual(windows(5, 5), []);
});

test("readFeed stops once it has enough and keeps only events inside each window", async () => {
  const calls: unknown[] = [];
  const server = {
    getHealth: () => Promise.resolve({ latestLedger: 25_000, oldestLedger: 1, status: "healthy" }),
    getEvents: (req: { startLedger?: number }) => {
      calls.push(req);
      // The newest window has one event, plus one past its end that must be ignored.
      const events =
        req.startLedger === 15_001
          ? [
              ev("hold_created", { rule_id: 1, amount: 1n, valid_until: 9 }, 20_000),
              ev("hold_released", { rule_id: 1, released: 1n }, 25_001),
            ]
          : [];
      return Promise.resolve({ events, cursor: "x", latestLedger: 25_000 });
    },
  } as unknown as Parameters<typeof readFeed>[0];
  const feed = await readFeed(server, ACCOUNT, 1);
  assert.equal(feed.items.length, 1);
  assert.equal(feed.items[0]?.kind, "hold");
  assert.equal(calls.length, 1);
  assert.equal(feed.fromLedger, 15_001);
});

test("the cache serves a fresh value, retries a failure later, and times out", async () => {
  let now = 0;
  let reads = 0;
  let fail = true;
  const get = makeCache(
    () => {
      reads += 1;
      return fail ? Promise.reject(new Error("rpc down")) : Promise.resolve("good");
    },
    (reason) => `bad:${reason}`,
    (v) => v === "good",
    { freshMs: 1000, failMs: 100, timeoutMs: 50, now: () => now },
  );
  assert.equal(await get(), "bad:unavailable");
  assert.equal(await get(), "bad:unavailable");
  assert.equal(reads, 1);
  fail = false;
  now = 150;
  assert.equal(await get(), "good");
  now = 900;
  assert.equal(await get(), "good");
  assert.equal(reads, 2);

  const slow = makeCache(
    () => new Promise<string>((r) => setTimeout(() => r("late"), 200)),
    (reason) => reason,
    () => true,
    { freshMs: 1000, failMs: 100, timeoutMs: 20 },
  );
  assert.equal(await slow(), "timeout");
});
