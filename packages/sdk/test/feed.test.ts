import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Networks } from "@stellar/stellar-sdk";
import { ArrhaClientError, type ClientErrorCode } from "../src/errors.ts";
import { createHoldFeed, type HoldEvent } from "../src/feed.ts";
import { addr, i128, struct, sym, toB64, u32 } from "../src/scval.ts";
import { FakeChain } from "./fake-chain.ts";
import { LATEST, contract, gAddress } from "./fixtures.ts";

const code = (c: ClientErrorCode) => (e: unknown) => e instanceof ArrhaClientError && e.code === c;
const merchant = gAddress();
const start = { fromLedger: LATEST };

function setup(n: number, pageSize = 2, merchants = [merchant]) {
  const chain = new FakeChain();
  for (let i = 0; i < n; i++)
    chain.approve({ requestId: "aaaaaaaaaa", merchant, amount: BigInt(i + 1) });
  const feed = createHoldFeed({ chain, policy: chain.policy, merchants, pageSize });
  return { chain, feed };
}

const amounts = (events: readonly HoldEvent[]) => events.map((e) => e.amount);

/** Reads until caught up, resuming from the cursor alone with a new feed each time. */
async function drain(chain: FakeChain, from: { fromLedger: number } | { cursor: string }) {
  const events: HoldEvent[] = [];
  let at = from;
  for (let i = 0; i < 100; i++) {
    const feed = createHoldFeed({
      chain,
      policy: chain.policy,
      merchants: [merchant],
      pageSize: 2,
    });
    const batch = await feed.read(at);
    events.push(...batch.events);
    at = { cursor: batch.cursor };
    if (batch.caughtUp) return { events, cursor: batch.cursor };
  }
  throw new Error("never caught up");
}

describe("hold feed", () => {
  it("decodes the three hold events", async () => {
    const { chain, feed } = setup(1);
    const [account] = [...chain.wallets.keys()];
    assert.ok(account);
    chain.emit("hold_captured", account, merchant, {
      rule_id: u32(1),
      amount: i128(3n),
      captured_total: i128(7n),
      remaining: i128(4n),
    });
    const { events, cursor } = await feed.read(start);
    chain.emit("hold_released", account, merchant, { rule_id: u32(1), released: i128(4n) });
    chain.emit("hold_paused", account, merchant, { rule_id: u32(1) }); // from a later version
    const next = await feed.read({ cursor: events.at(-1)?.id ?? cursor });
    const [created, captured] = events;
    assert.equal(created?.type, "created");
    assert.equal(created.validUntilLedger, chain.hold(account).validUntil);
    assert.equal(created.account, account);
    assert.equal(captured?.type, "captured");
    assert.equal(captured.capturedTotal, 7n);
    assert.deepEqual(
      next.events.map((e) => [e.type, e.amount, e.ruleId]),
      [["released", 4n, 1]],
    );
  });

  it("pages to the end without a gap or a repeat, across empty pages", async () => {
    const { chain } = setup(5);
    chain.ledger += 25_000; // the RPC scans 10 000 ledgers a request: empty pages come first
    chain.approve({ requestId: "aaaaaaaaaa", merchant, amount: 6n });
    const { events, cursor } = await drain(chain, start);
    assert.deepEqual(amounts(events), [1n, 2n, 3n, 4n, 5n, 6n]);
    assert.equal(new Set(events.map((e) => e.id)).size, 6);
    chain.approve({ requestId: "aaaaaaaaaa", merchant, amount: 7n });
    assert.deepEqual(amounts((await drain(chain, { cursor })).events), [7n]);
  });

  it("does not stop when a full page ends inside the latest ledger", async () => {
    const { chain, feed } = setup(1);
    const [account] = [...chain.wallets.keys()];
    for (let i = 0; i < 3; i++)
      chain.emit("hold_released", account ?? "", merchant, { rule_id: u32(1), released: i128(1n) });
    assert.equal((await feed.read(start)).caughtUp, false);
    assert.equal((await drain(chain, start)).events.length, 4);
  });

  it("gives a provider the events of its merchants only, few or many", async () => {
    for (const extra of [1, 7]) {
      const others = Array.from({ length: extra }, gAddress);
      const { chain, feed } = setup(1, 50, [merchant, ...others]);
      chain.approve({ requestId: "aaaaaaaaaa", merchant: others[0] ?? "", amount: 20n });
      chain.approve({ requestId: "aaaaaaaaaa", merchant: gAddress(), amount: 99n });
      assert.deepEqual(amounts((await feed.read(start)).events), [1n, 20n]);
    }
  });

  it("reports a gap instead of skipping events the RPC dropped", async () => {
    const { chain, feed } = setup(1);
    const { cursor } = await drain(chain, start);
    chain.ledger += 200_000;
    chain.oldestLedger = chain.ledger - 120_960;
    await assert.rejects(feed.read({ cursor }), code("EVENTS_GAP"));
    const follow = feed.follow({ from: { cursor }, onError: () => assert.fail("not retryable") });
    await assert.rejects(follow.next(), code("EVENTS_GAP"));
  });

  it("waits, with its cursor, for a node that is behind", async () => {
    const { chain, feed } = setup(1);
    const { cursor } = await drain(chain, start);
    chain.ledger -= 1;
    assert.deepEqual(await feed.read({ cursor }), { events: [], cursor, caughtUp: true });
    await assert.rejects(feed.read({ fromLedger: LATEST + 99 }), code("CHAIN_READ_FAILED"));
  });

  it("refuses bad RPC data and does not move on", async () => {
    const { chain, feed } = setup(1);
    const good = await chain.events({
      contractId: chain.policy,
      topics: [["*", "*", "*", "*"]],
      from: { startLedger: LATEST },
      limit: 10,
    });
    const [event] = good.events;
    assert.ok(event);
    for (const page of [
      null,
      {},
      { ...good, cursor: "" },
      { ...good, cursor: "nope" },
      { ...good, cursor: "1-0" },
      { ...good, latestLedger: -1 },
      { ...good, events: [{ ...event, value: "AAAA" }] },
      { ...good, events: [{ ...event, value: toB64(u32(1)) }] },
      { ...good, events: [{ ...event, value: toB64(struct({ rule_id: u32(1) })) }] },
      { ...good, events: [{ ...event, topics: event.topics.slice(0, 3) }] },
      { ...good, events: [{ ...event, contractId: contract() }] },
      { ...good, events: [{ ...event, txHash: "0x1" }] },
    ]) {
      chain.events = () => Promise.resolve(page as unknown as typeof good);
      await assert.rejects(feed.read(start), code("CHAIN_READ_FAILED"));
    }
  });

  it("refuses positions that are not positions", async () => {
    const { feed } = setup(0);
    for (const from of [{ cursor: "abc" }, { fromLedger: 0 }, { fromLedger: Number.NaN }, {}])
      await assert.rejects(feed.read(from as { cursor: string }), code("INVALID_PARAMS"));
    const chain = new FakeChain();
    assert.throws(() => createHoldFeed({ chain, merchants: [] }), code("INVALID_PARAMS"));
    assert.throws(() => createHoldFeed({ chain, merchants: ["G1"] }), code("INVALID_PARAMS"));
  });

  it("refuses an RPC of another network", async () => {
    const { chain, feed } = setup(1);
    chain.passphrase = Networks.PUBLIC;
    await assert.rejects(feed.read(start), code("NETWORK_NOT_ALLOWED"));
  });

  it("follows through an outage from the same cursor and stops when told", async () => {
    const { chain, feed } = setup(3);
    const stop = new AbortController();
    const errors: string[] = [];
    const seen: bigint[] = [];
    let reads = 0;
    chain.fault = (what) => {
      if (what === "events" && ++reads === 2) throw new Error("502");
    };
    for await (const batch of feed.follow({
      from: start,
      signal: stop.signal,
      onError: (e) => errors.push(e.code),
      sleep: () => Promise.resolve(),
    })) {
      seen.push(...amounts(batch.events));
      if (batch.caughtUp) stop.abort();
    }
    assert.deepEqual(seen, [1n, 2n, 3n]);
    assert.deepEqual(errors, ["CHAIN_READ_FAILED"]);
  });

  it("throws an outage when nobody listens, and wakes from its sleep on abort", async () => {
    const { chain, feed } = setup(0);
    const stop = new AbortController();
    const follow = feed.follow({ from: start, signal: stop.signal, pollMs: 60_000 });
    await follow.next();
    const waiting = follow.next();
    stop.abort();
    assert.equal((await waiting).done, true);
    chain.fault = () => {
      throw new Error("502");
    };
    await assert.rejects(feed.follow({ from: start }).next(), code("CHAIN_READ_FAILED"));
  });

  it("asks the RPC for the policy's hold events of the merchant", async () => {
    const { chain, feed } = setup(0);
    let asked: unknown;
    const real = chain.events.bind(chain);
    chain.events = (q) => {
      asked = q;
      return real(q);
    };
    await feed.read(start);
    assert.deepEqual(asked, {
      contractId: chain.policy,
      topics: [[toB64(sym("arrha")), "*", "*", toB64(addr(merchant))]],
      from: { startLedger: LATEST },
      limit: 2,
    });
  });
});
