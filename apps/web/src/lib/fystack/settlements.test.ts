import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type PaymentBounds,
  type TxLookup,
  followPayment,
  paymentState,
} from "../arrha/chain/payment.ts";
import {
  type PreparedSettlement,
  type SendDeps,
  type SentSettlement,
  SettlementBlocked,
  sendSettlement,
  toFollowUp,
  unresolvedSettlement,
} from "./settlements.ts";

const B: PaymentBounds = { submittedLedger: 100, maxLedger: 112 };
const look = (status: TxLookup["status"], latestLedger: number, oldestLedger = 1): TxLookup => ({
  status,
  latestLedger,
  oldestLedger,
});

/** A fake clock: `sleep` moves time on instead of waiting. */
function clock() {
  let t = 0;
  return { now: () => t, sleep: (ms: number) => ((t += ms), Promise.resolve()) };
}

// --- paymentState -------------------------------------------------------------------------

test("not found is 'pending' until the payment's last ledger has passed", () => {
  assert.equal(paymentState(look("NOT_FOUND", 105), B), "pending");
  assert.equal(paymentState(look("NOT_FOUND", 112), B), "pending");
  assert.equal(paymentState(look("NOT_FOUND", 113), B), "expired");
  assert.equal(paymentState(look("SUCCESS", 103), B), "confirmed");
  assert.equal(paymentState(look("FAILED", 103), B), "failed");
});

test("past the bounds, not found proves nothing once the RPC dropped those ledgers", () => {
  assert.equal(paymentState(look("NOT_FOUND", 5_000, 101), B), "expired");
  assert.equal(paymentState(look("NOT_FOUND", 5_000, 102), B), "unknown");
});

// --- followPayment ------------------------------------------------------------------------

test("slow inclusion: keeps asking past 30 s and reports the payment that landed late", async () => {
  const c = clock();
  // One ledger every 5 s from ledger 100; the payment lands in ledger 111 (55 s later).
  const lookup = () => {
    const ledger = 100 + Math.floor(c.now() / 5_000);
    return Promise.resolve(look(ledger >= 111 ? "SUCCESS" : "NOT_FOUND", ledger));
  };
  const state = await followPayment(lookup, B, c);
  assert.equal(state, "confirmed");
  assert.ok(c.now() >= 55_000);
});

test("lookup errors are retried and never read as 'not sent'", async () => {
  const c = clock();
  let calls = 0;
  const lookup = () => {
    calls++;
    if (calls <= 5) return Promise.reject(new Error("rpc down"));
    return Promise.resolve(look("SUCCESS", 104));
  };
  assert.equal(await followPayment(lookup, B, c), "confirmed");

  // An RPC that never answers: still "pending" (unresolved), not "expired".
  const c2 = clock();
  const down = () => Promise.reject(new Error("rpc down"));
  assert.equal(await followPayment(down, B, { ...c2, giveUpMs: 300_000 }), "pending");
});

test("a payment never included is 'expired' once the network is past its last ledger", async () => {
  const c = clock();
  const lookup = () => Promise.resolve(look("NOT_FOUND", 100 + Math.floor(c.now() / 5_000)));
  assert.equal(await followPayment(lookup, B, c), "expired");
});

// --- sendSettlement -----------------------------------------------------------------------

const PREP: PreparedSettlement = { hash: "b".repeat(64), xdr: "AAAA", ...B };

function harness(over: Partial<SendDeps> = {}) {
  let list: SentSettlement[] = [];
  const calls = { prepare: 0, submit: 0, follow: 0 };
  const deps: SendDeps = {
    prepare: () => (calls.prepare++, Promise.resolve(PREP)),
    submit: () => (calls.submit++, Promise.resolve("accepted")),
    follow: () => (calls.follow++, Promise.resolve("confirmed")),
    record: (f) => {
      list = f(list);
    },
    now: () => new Date("2026-12-19T10:00:00Z"),
    ...over,
  };
  return { deps, calls, list: () => list };
}

const WHAT = {
  amount: 125_000_000n,
  to: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
};

test("a confirmed send is recorded with its hash and bounds", async () => {
  const h = harness();
  const out = await sendSettlement([], WHAT, h.deps);
  assert.deepEqual(out, {
    kind: "followed",
    hash: PREP.hash,
    state: "confirmed",
    answerLost: false,
  });
  assert.equal(h.list()[0]?.chain, "confirmed");
  assert.equal(h.list()[0]?.maxLedger, 112);
  assert.equal(toFollowUp(h.list(), new Date("2026-12-19T10:01:00Z")).length, 1);
});

test("the payment is recorded as pending before it is sent", async () => {
  const seen: { list: SentSettlement[] } = { list: [] };
  const h = harness();
  h.deps.submit = () => {
    seen.list = h.list();
    return Promise.resolve("accepted");
  };
  await sendSettlement([], WHAT, h.deps);
  const [first] = seen.list;
  assert.ok(first);
  assert.equal(first.txHash, PREP.hash);
  assert.equal(first.chain, "pending");
});

test("poll error after accept: the answer is lost, the payment stays pending, never 'not sent'", async () => {
  const h = harness({
    submit: () => Promise.reject(new Error("socket hang up")),
    follow: () => Promise.resolve("pending"),
  });
  const out = await sendSettlement([], WHAT, h.deps);
  assert.deepEqual(out, { kind: "followed", hash: PREP.hash, state: "pending", answerLost: true });
  assert.equal(h.list().length, 1);
  assert.equal(unresolvedSettlement(h.list())?.txHash, PREP.hash);
  // Not asked about at Fystack until the chain confirms it.
  assert.equal(toFollowUp(h.list(), new Date("2026-12-19T10:01:00Z")).length, 0);
});

test("retry blocked while pending: no second payment is even signed", async () => {
  const first = harness({ follow: () => Promise.resolve("pending") });
  await sendSettlement([], WHAT, first.deps);
  const second = harness();
  await assert.rejects(
    sendSettlement(first.list(), WHAT, second.deps),
    (e: unknown) => e instanceof SettlementBlocked && e.txHash === PREP.hash,
  );
  assert.deepEqual(second.calls, { prepare: 0, submit: 0, follow: 0 });
});

test("once the pending payment resolves as expired or failed, sending is allowed again", async () => {
  for (const state of ["expired", "failed", "confirmed", "unknown"] as const) {
    const h = harness({ follow: () => Promise.resolve(state) });
    await sendSettlement([], WHAT, h.deps);
    assert.equal(unresolvedSettlement(h.list()), null, state);
  }
});

test("a definite refusal removes the entry: nothing was sent", async () => {
  const h = harness({ submit: () => Promise.resolve("rejected") });
  assert.deepEqual(await sendSettlement([], WHAT, h.deps), { kind: "rejected" });
  assert.equal(h.list().length, 0);
  assert.equal(h.calls.follow, 0);
});

test("a failure while signing records nothing", async () => {
  const h = harness({ prepare: () => Promise.reject(new Error("account not found")) });
  await assert.rejects(sendSettlement([], WHAT, h.deps), /account not found/);
  assert.equal(h.list().length, 0);
});
