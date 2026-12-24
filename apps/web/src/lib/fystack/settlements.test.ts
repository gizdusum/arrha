import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type PaymentBounds,
  type PaymentState,
  RpcTimeout,
  type TxLookup,
  advanceState,
  followPayment,
  recheckPayment,
  paymentState,
  withTimeout,
} from "../arrha/chain/payment.ts";
import {
  Followers,
  LockBusy,
  MOCK_CONFIRM_MS,
  type PreparedSettlement,
  type SendDeps,
  type SentSettlement,
  SETTLEMENTS_KEY,
  SettlementBlocked,
  StorageCorrupt,
  StorageUnavailable,
  UNREADABLE_KEY,
  acknowledgeUnknown,
  addSettlement,
  crossTabLock,
  keepUnreadable,
  loadSettlements,
  mockLookup,
  readSettlements,
  sendSettlement,
  setAsideUnreadable,
  setChainState,
  toFollowUp,
  unresolvedSettlement,
  updateSettlements,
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
const WHAT = {
  amount: 125_000_000n,
  to: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
};

/** A localStorage stand-in shared by "tabs"; `broken` makes every access throw. */
function memoryStorage() {
  const m = new Map<string, string>();
  const st = {
    broken: false,
    getItem(k: string) {
      if (st.broken) throw new Error("SecurityError");
      return m.get(k) ?? null;
    },
    setItem(k: string, v: string) {
      if (st.broken) throw new Error("QuotaExceededError");
      m.set(k, v);
    },
    removeItem(k: string) {
      m.delete(k);
    },
  };
  return st;
}

const noLock = <T>(fn: () => Promise<T>) => fn();

/** One desk tab: its deps read and write the shared storage. */
function tab(store: ReturnType<typeof memoryStorage>, over: Partial<SendDeps> = {}) {
  const calls = { prepare: 0, submit: 0, follow: 0 };
  const deps: SendDeps = {
    load: () => readSettlements(store),
    lock: noLock,
    prepare: () => (calls.prepare++, Promise.resolve(PREP)),
    submit: () => (calls.submit++, Promise.resolve("accepted")),
    follow: () => (calls.follow++, Promise.resolve("confirmed")),
    record: (f) => void updateSettlements(store, f),
    now: () => new Date("2026-12-19T10:00:00Z"),
    ...over,
  };
  return { deps, calls, list: () => readSettlements(store) };
}

test("the sending desk account is recorded, and older records without it still read", async () => {
  const store = memoryStorage();
  const t = tab(store);
  const from = "GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";
  await sendSettlement({ ...WHAT, from }, t.deps);
  assert.equal(t.list()[0]?.from, from);
  const older = t.list().map(({ from: _drop, ...rest }) => rest);
  store.setItem(SETTLEMENTS_KEY, JSON.stringify(older));
  assert.equal(readSettlements(store)[0]?.from, undefined);
  store.setItem(SETTLEMENTS_KEY, JSON.stringify([{ ...older[0], from: 7 }]));
  assert.throws(() => readSettlements(store), StorageCorrupt);
});

test("a confirmed send is recorded with its hash and bounds", async () => {
  const t = tab(memoryStorage());
  const out = await sendSettlement(WHAT, t.deps);
  assert.deepEqual(out, {
    kind: "followed",
    hash: PREP.hash,
    state: "confirmed",
    answerLost: false,
  });
  assert.equal(t.list()[0]?.chain, "confirmed");
  assert.equal(t.list()[0]?.maxLedger, 112);
  assert.equal(toFollowUp(t.list(), new Date("2026-12-19T10:01:00Z")).length, 1);
});

test("the payment is recorded as pending before it is sent", async () => {
  const store = memoryStorage();
  const seen: { list: SentSettlement[] } = { list: [] };
  const t = tab(store, {
    submit: () => {
      seen.list = readSettlements(store);
      return Promise.resolve("accepted");
    },
  });
  await sendSettlement(WHAT, t.deps);
  const [first] = seen.list;
  assert.ok(first);
  assert.equal(first.txHash, PREP.hash);
  assert.equal(first.chain, "pending");
});

test("poll error after accept: the answer is lost, the payment stays pending, never 'not sent'", async () => {
  const t = tab(memoryStorage(), {
    submit: () => Promise.reject(new Error("socket hang up")),
    follow: () => Promise.resolve("pending"),
  });
  const out = await sendSettlement(WHAT, t.deps);
  assert.deepEqual(out, { kind: "followed", hash: PREP.hash, state: "pending", answerLost: true });
  assert.equal(t.list().length, 1);
  assert.equal(unresolvedSettlement(t.list())?.txHash, PREP.hash);
  assert.equal(toFollowUp(t.list(), new Date("2026-12-19T10:01:00Z")).length, 0);
});

test("retry blocked while pending: no second payment is even signed", async () => {
  const store = memoryStorage();
  await sendSettlement(WHAT, tab(store, { follow: () => Promise.resolve("pending") }).deps);
  const again = tab(store);
  await assert.rejects(
    sendSettlement(WHAT, again.deps),
    (e: unknown) => e instanceof SettlementBlocked && e.txHash === PREP.hash,
  );
  assert.deepEqual(again.calls, { prepare: 0, submit: 0, follow: 0 });
});

test("two tabs at once: one payment, the other is refused before signing", async () => {
  const store = memoryStorage();
  const lock = crossTabLock("arrha.fystack-send", store, undefined, { sleep: tick });
  const slowPrepare = (hash: string) => () =>
    new Promise<PreparedSettlement>((r) => setTimeout(() => r({ ...PREP, hash }), 20));
  const a = tab(store, {
    lock,
    prepare: slowPrepare("a".repeat(64)),
    follow: () => Promise.resolve("pending"),
  });
  const b = tab(store, {
    lock,
    prepare: slowPrepare("c".repeat(64)),
    follow: () => Promise.resolve("pending"),
  });
  const results = await Promise.allSettled([
    sendSettlement(WHAT, a.deps),
    sendSettlement(WHAT, b.deps),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const refused = results.find((r) => r.status === "rejected");
  assert.ok(refused && refused.reason instanceof SettlementBlocked);
  assert.equal(a.calls.submit + b.calls.submit, 1);
  assert.equal(readSettlements(store).length, 1);
});

test("a second tab's stale view does not matter: the guard reads storage again", async () => {
  const store = memoryStorage();
  // Tab B loaded before tab A sent, so its own list is empty; it is never consulted.
  await sendSettlement(WHAT, tab(store, { follow: () => Promise.resolve("pending") }).deps);
  const b = tab(store);
  await assert.rejects(sendSettlement(WHAT, b.deps), SettlementBlocked);
  assert.equal(b.calls.prepare, 0);
});

test("saving merges: one tab's update never drops another tab's record", () => {
  const store = memoryStorage();
  const rec = (txHash: string, chain: SentSettlement["chain"]): SentSettlement => ({
    txHash,
    amount: "1",
    to: WHAT.to,
    sentAt: "2026-12-19T10:00:00Z",
    mock: false,
    chain,
    submittedLedger: 100,
    maxLedger: 112,
    received: null,
  });
  updateSettlements(store, (l) => addSettlement(l, rec("a".repeat(64), "pending")));
  // Tab B, holding an old empty copy, records its own change through storage.
  updateSettlements(store, (l) => addSettlement(l, rec("c".repeat(64), "confirmed")));
  updateSettlements(store, (l) => setChainState(l, "a".repeat(64), "confirmed"));
  const list = readSettlements(store);
  assert.deepEqual(
    list.map((s) => [s.txHash[0], s.chain]),
    [
      ["c", "confirmed"],
      ["a", "confirmed"],
    ],
  );
});

test("storage that throws stops the send before anything is signed or sent", async () => {
  const store = memoryStorage();
  store.broken = true;
  const t = tab(store);
  await assert.rejects(sendSettlement(WHAT, t.deps), StorageUnavailable);
  assert.deepEqual(t.calls, { prepare: 0, submit: 0, follow: 0 });
  // Storage that fails only on the write: signed, but never sent.
  const store2 = memoryStorage();
  const t2 = tab(store2, {
    record: () => {
      throw new StorageUnavailable();
    },
  });
  await assert.rejects(sendSettlement(WHAT, t2.deps), StorageUnavailable);
  assert.equal(t2.calls.submit, 0);
  assert.deepEqual(loadSettlements(store), []); // a display read never throws
});

test("once the pending payment resolves for certain, sending is allowed again", async () => {
  for (const state of ["expired", "failed", "confirmed"] as const) {
    const t = tab(memoryStorage(), { follow: () => Promise.resolve(state) });
    await sendSettlement(WHAT, t.deps);
    assert.equal(unresolvedSettlement(t.list()), null, state);
  }
});

test("a definite refusal removes the entry: nothing was sent", async () => {
  const t = tab(memoryStorage(), { submit: () => Promise.resolve("rejected") });
  assert.deepEqual(await sendSettlement(WHAT, t.deps), { kind: "rejected" });
  assert.equal(t.list().length, 0);
  assert.equal(t.calls.follow, 0);
});

test("a failure while signing records nothing", async () => {
  const t = tab(memoryStorage(), { prepare: () => Promise.reject(new Error("account not found")) });
  await assert.rejects(sendSettlement(WHAT, t.deps), /account not found/);
  assert.equal(t.list().length, 0);
});

// --- "unknown" payments ------------------------------------------------------------------

test("an 'unknown' payment blocks a new send: it may have landed", async () => {
  const store = memoryStorage();
  await sendSettlement(WHAT, tab(store, { follow: () => Promise.resolve("unknown") }).deps);
  const again = tab(store);
  await assert.rejects(
    sendSettlement(WHAT, again.deps),
    (e: unknown) =>
      e instanceof SettlementBlocked &&
      e.state === "unknown" &&
      e.txHash === PREP.hash &&
      e.message.includes("may have landed"),
  );
  assert.equal(again.calls.prepare, 0);
});

test("the merchant's acknowledgement is the only way past 'unknown' without proof", async () => {
  const store = memoryStorage();
  await sendSettlement(WHAT, tab(store, { follow: () => Promise.resolve("unknown") }).deps);
  // Acknowledging a pending payment does nothing: the network is still deciding.
  const stored = readSettlements(store)[0];
  assert.ok(stored);
  const pendingOnly = acknowledgeUnknown([{ ...stored, chain: "pending" }], PREP.hash);
  assert.equal(pendingOnly[0]?.acknowledged, undefined);
  updateSettlements(store, (l) => acknowledgeUnknown(l, PREP.hash));
  assert.equal(unresolvedSettlement(readSettlements(store)), null);
  // It survives storage and another state write, and a new payment can go.
  updateSettlements(store, (l) => setChainState(l, PREP.hash, "pending"));
  assert.equal(readSettlements(store)[0]?.acknowledged, true);
  const next = tab(store, {
    prepare: () => Promise.resolve({ ...PREP, hash: "f".repeat(64) }),
  });
  assert.equal((await sendSettlement(WHAT, next.deps)).kind, "followed");
});

test("the transaction's sequence number is stored with the record", async () => {
  const t = tab(memoryStorage(), {
    prepare: () => Promise.resolve({ ...PREP, sequence: "4242" }),
  });
  await sendSettlement(WHAT, t.deps);
  assert.equal(t.list()[0]?.sequence, "4242");
});

test("re-checking an 'unknown' payment resolves only on proof from the chain", () => {
  const rec = { submittedLedger: 100, maxLedger: 112, sequence: "500" };
  const gone = { latestLedger: 900_000, oldestLedger: 800_000 }; // the RPC lost those ledgers
  // Found: the chain says what happened.
  assert.equal(recheckPayment({ status: "SUCCESS", ...gone }, rec, null), "confirmed");
  assert.equal(recheckPayment({ status: "FAILED", ...gone }, rec, null), "failed");
  // Not found, past the bound, and the account never reached the payment's sequence: it cannot land.
  assert.equal(recheckPayment({ status: "NOT_FOUND", ...gone }, rec, "499"), "expired");
  // Account sequence at or past the payment's: it may have been this payment. No proof.
  assert.equal(recheckPayment({ status: "NOT_FOUND", ...gone }, rec, "500"), "unknown");
  assert.equal(recheckPayment({ status: "NOT_FOUND", ...gone }, rec, "731"), "unknown");
  // No sequence known (older record, or the account could not be read): no proof.
  const { sequence: _drop, ...noSeq } = rec;
  assert.equal(recheckPayment({ status: "NOT_FOUND", ...gone }, noSeq, "1"), "unknown");
  assert.equal(recheckPayment({ status: "NOT_FOUND", ...gone }, rec, null), "unknown");
  // Before the bound has passed, a low sequence proves nothing yet.
  assert.equal(
    recheckPayment({ status: "NOT_FOUND", latestLedger: 110, oldestLedger: 1 }, rec, "499"),
    "unknown",
  );
});

test("a proven outcome replaces 'unknown' and unblocks; nothing replaces a proven outcome", () => {
  const base: SentSettlement = {
    txHash: PREP.hash,
    amount: "1",
    to: WHAT.to,
    sentAt: "2026-12-19T10:00:00Z",
    mock: false,
    chain: "unknown",
    ...B,
    received: null,
  };
  for (const proof of ["confirmed", "failed", "expired"] as const) {
    const l = setChainState([base], PREP.hash, proof);
    assert.equal(l[0]?.chain, proof);
    assert.equal(unresolvedSettlement(l), null);
    assert.equal(setChainState(l, PREP.hash, "unknown")[0]?.chain, proof);
  }
});

const STORED_OK = {
  txHash: PREP.hash,
  amount: "1",
  to: WHAT.to,
  sentAt: "2026-12-19T10:00:00Z",
  mock: false,
  chain: "unknown",
  submittedLedger: 1,
  maxLedger: 2,
  received: null,
};

test("a stored list that cannot be trusted fails closed: it never reads as empty", () => {
  const bad = [
    "{not json",
    JSON.stringify({ not: "a list" }),
    JSON.stringify([STORED_OK, { ...STORED_OK, txHash: "1".repeat(64), sequence: "12a" }]),
    JSON.stringify([STORED_OK, { ...STORED_OK, txHash: "2".repeat(64), acknowledged: "yes" }]),
    JSON.stringify([STORED_OK, { ...STORED_OK, txHash: "short" }]),
    JSON.stringify([{ ...STORED_OK, chain: "landed" }]),
  ];
  for (const raw of bad) {
    const store = memoryStorage();
    store.setItem(SETTLEMENTS_KEY, raw);
    assert.throws(
      () => readSettlements(store),
      (e: unknown) => e instanceof StorageCorrupt && e.raw === raw,
      raw,
    );
    assert.deepEqual(loadSettlements(store), []); // display only
  }
  const store = memoryStorage();
  store.setItem(SETTLEMENTS_KEY, JSON.stringify([STORED_OK]));
  assert.equal(readSettlements(store).length, 1);
  assert.deepEqual(readSettlements(memoryStorage()), []); // nothing stored yet is fine
});

test("an unreadable list blocks the send and is never overwritten", async () => {
  const store = memoryStorage();
  // A pending payment's record, damaged: it must still stop a second payment.
  const raw = JSON.stringify([{ ...STORED_OK, chain: "pending", amount: "1.5" }]);
  store.setItem(SETTLEMENTS_KEY, raw);
  const t = tab(store);
  await assert.rejects(sendSettlement(WHAT, t.deps), StorageCorrupt);
  assert.deepEqual(t.calls, { prepare: 0, submit: 0, follow: 0 });
  assert.throws(() => updateSettlements(store, (l) => l), StorageCorrupt);
  assert.equal(store.getItem(SETTLEMENTS_KEY), raw);
});

test("an unreadable list is kept aside, and a different one never replaces that copy", () => {
  const store = memoryStorage();
  assert.equal(
    keepUnreadable(store, "first", () => 7),
    UNREADABLE_KEY,
  );
  assert.equal(
    keepUnreadable(store, "first", () => 8),
    UNREADABLE_KEY,
  ); // same value: no copy
  assert.equal(
    keepUnreadable(store, "second", () => 9),
    `${UNREADABLE_KEY}.9`,
  );
  assert.equal(store.getItem(UNREADABLE_KEY), "first");
  assert.equal(store.getItem(`${UNREADABLE_KEY}.9`), "second");
});

test("setting an unreadable list aside keeps it first, and refuses if it changed", () => {
  const store = memoryStorage();
  store.setItem(SETTLEMENTS_KEY, "{broken");
  assert.throws(() => setAsideUnreadable(store, "{other"), /changed meanwhile/);
  assert.equal(store.getItem(SETTLEMENTS_KEY), "{broken");
  assert.equal(setAsideUnreadable(store, "{broken"), UNREADABLE_KEY);
  assert.equal(store.getItem(UNREADABLE_KEY), "{broken");
  assert.deepEqual(readSettlements(store), []);
  // Where the copy cannot be written, nothing is removed.
  const full = memoryStorage();
  full.setItem(SETTLEMENTS_KEY, "{broken");
  const noWrite = { ...full, setItem: () => undefined };
  assert.throws(() => setAsideUnreadable(noWrite, "{broken"), StorageUnavailable);
  assert.equal(full.getItem(SETTLEMENTS_KEY), "{broken");
});

// --- crossTabLock -------------------------------------------------------------------------

const tick = () => new Promise<void>((r) => setTimeout(r, 1));

test("the storage lock runs one holder at a time and frees itself", async () => {
  const store = memoryStorage();
  const lock = crossTabLock("l", store, undefined, { sleep: tick });
  let inside = 0;
  let most = 0;
  const work = () =>
    lock(async () => {
      inside++;
      most = Math.max(most, inside);
      await new Promise((r) => setTimeout(r, 5));
      inside--;
    });
  await Promise.all([work(), work(), work()]);
  assert.equal(most, 1);
  assert.equal(store.getItem("l.lease"), null);
});

test("a lease left by a closed tab expires", async () => {
  const store = memoryStorage();
  let t = 1_000;
  store.setItem("l.lease", JSON.stringify({ id: "gone", until: 5_000 }));
  const lock = crossTabLock("l", store, undefined, {
    now: () => t,
    sleep: (ms) => ((t += ms), Promise.resolve()),
  });
  assert.equal(await lock(() => Promise.resolve("ran")), "ran");
  assert.ok(t >= 5_000);
});

test("the Web Locks API is used when the browser has it", async () => {
  const names: string[] = [];
  const locks = {
    request<T>(name: string, _o: { signal: AbortSignal }, fn: () => Promise<T>) {
      names.push(name);
      return fn();
    },
  };
  const lock = crossTabLock("arrha.fystack-send", memoryStorage(), locks);
  assert.equal(await lock(() => Promise.resolve(1)), 1);
  assert.deepEqual(names, ["arrha.fystack-send"]);
});

/**
 * Web Locks as the browser does it: one holder at a time, waiters queue, and a waiter whose signal
 * aborts leaves the queue with an AbortError.
 */
function fakeWebLocks() {
  let tail: Promise<void> = Promise.resolve();
  return {
    request<T>(_name: string, o: { signal: AbortSignal }, fn: () => Promise<T>): Promise<T> {
      const before = tail;
      let release = (): void => undefined;
      tail = new Promise<void>((r) => (release = r));
      return new Promise<T>((resolve, reject) => {
        const abort = () => {
          release();
          reject(new DOMException("aborted", "AbortError"));
        };
        o.signal.addEventListener("abort", abort, { once: true });
        void before.then(() => {
          if (o.signal.aborted) return;
          o.signal.removeEventListener("abort", abort);
          fn().then(resolve, reject).finally(release);
        });
      });
    },
  };
}

test("a hung holder under Web Locks: the next tab gives up after waitMs, nothing sent", async () => {
  const locks = fakeWebLocks();
  const lockA = crossTabLock("s", memoryStorage(), locks, { waitMs: 30 });
  const lockB = crossTabLock("s", memoryStorage(), locks, { waitMs: 30 });
  void lockA(() => new Promise<never>(() => undefined)); // a tab whose RPC never answers
  const ran = { b: false };
  await assert.rejects(
    lockB(() => ((ran.b = true), Promise.resolve())),
    LockBusy,
  );
  assert.equal(ran.b, false);
});

test("Web Locks: a holder's own error is passed on, not read as 'busy'", async () => {
  const lock = crossTabLock("s", memoryStorage(), fakeWebLocks(), { waitMs: 30 });
  await assert.rejects(
    lock(() => Promise.reject(new Error("boom"))),
    /boom/,
  );
  assert.equal(await lock(() => Promise.resolve("next")), "next");
});

/**
 * Virtual time for tests that are about ordering, not speed: `sleep` and `at` queue work at a
 * virtual instant, and `run` fires the queue one timer at a time, earliest first (ties in the
 * order they were queued), letting every promise settle in between. Nothing waits on the real
 * clock, so a busy machine cannot reorder anything.
 */
function virtualTime() {
  let t = 0;
  let seq = 0;
  const queue: { at: number; seq: number; fn: () => void }[] = [];
  const at = (ms: number, fn: () => void) => {
    queue.push({ at: t + ms, seq: seq++, fn });
  };
  const settle = () => new Promise<void>((r) => setImmediate(r));
  return {
    now: () => t,
    at,
    sleep: (ms: number) => new Promise<void>((r) => at(ms, r)),
    async run(work: Promise<unknown>): Promise<void> {
      const state = { done: false };
      const finish = () => {
        state.done = true;
      };
      work.then(finish, finish);
      for (;;) {
        await settle();
        if (state.done) {
          await work;
          return;
        }
        queue.sort((a, b) => a.at - b.at || a.seq - b.seq);
        const next = queue.shift();
        if (!next) throw new Error("stuck: work pending with no timer queued");
        t = next.at;
        next.fn();
      }
    },
  };
}

/**
 * localStorage as several tabs see it: each tab sees its own write at once; writes reach one
 * shared store `lag` ms later and every tab sees the store's value `lag` ms after that.
 */
function laggedStorage(lagMs: number, at: (ms: number, fn: () => void) => void) {
  const views: Map<string, string>[] = [];
  const backend = new Map<string, string | null>();
  const later = (f: () => void) => at(lagMs, f);
  const publish = (k: string, v: string | null) =>
    later(() => {
      backend.set(k, v);
      later(() => {
        const now = backend.get(k) ?? null;
        for (const view of views) {
          if (now === null) view.delete(k);
          else view.set(k, now);
        }
      });
    });
  return () => {
    const own = new Map<string, string>();
    views.push(own);
    return {
      getItem: (k: string) => own.get(k) ?? null,
      setItem: (k: string, v: string) => {
        own.set(k, v);
        publish(k, v);
      },
      removeItem: (k: string) => {
        own.delete(k);
        publish(k, null);
      },
    };
  };
}

test("the lease fallback with storage that reaches other tabs late: one holder at a time", async () => {
  // Virtual time: a write is seen by other tabs 2 x 3 ms after it, always before the lock's 20 ms
  // read-back, however busy the machine is. Each round staggers the three tabs differently, so
  // the rounds cover tabs that start together, inside one another's lag, and inside the read-back.
  for (let round = 0; round < 30; round++) {
    const clock = virtualTime();
    const tabStore = laggedStorage(3, clock.at);
    let inside = 0;
    let most = 0;
    let done = 0;
    const work = (startMs: number) => {
      const store = tabStore();
      return clock.sleep(startMs).then(() =>
        crossTabLock("l", store, undefined, {
          waitMs: 2_000,
          now: clock.now,
          sleep: clock.sleep,
        })(async () => {
          inside++;
          most = Math.max(most, inside);
          await clock.sleep(5);
          inside--;
          done++;
        }),
      );
    };
    const starts = [0, round % 7, (round * 5) % 23];
    await clock.run(Promise.all(starts.map(work)));
    assert.equal(most, 1, `round ${String(round)}, starts ${starts.join("/")}`);
    assert.equal(done, 3);
  }
});

test("a slow holder keeps its lease: another tab cannot take it while fn runs", async () => {
  const store = memoryStorage();
  const opts = { leaseMs: 300, waitMs: 5_000 };
  const order: string[] = [];
  const a = crossTabLock(
    "l",
    store,
    undefined,
    opts,
  )(async () => {
    order.push("a in");
    await new Promise((r) => setTimeout(r, 900)); // three lease lengths
    order.push("a out");
  });
  await new Promise((r) => setTimeout(r, 400));
  const b = crossTabLock(
    "l",
    store,
    undefined,
    opts,
  )(() => (order.push("b in"), Promise.resolve()));
  await Promise.all([a, b]);
  assert.deepEqual(order, ["a in", "a out", "b in"]);
});

test("lease renewal is compare-and-set: once lost it is never written again", async () => {
  const store = memoryStorage();
  const writes: string[] = [];
  const spy = {
    getItem: (k: string) => store.getItem(k),
    setItem: (k: string, v: string) => {
      writes.push(v);
      store.setItem(k, v);
    },
    removeItem: (k: string) => store.removeItem(k),
  };
  await crossTabLock("l", spy, undefined, { leaseMs: 15 })(async () => {
    await new Promise((r) => setTimeout(r, 12)); // renewed at least once while ours
    store.setItem("l.lease", JSON.stringify({ id: "other", until: Date.now() + 60_000 }));
    const before = writes.length;
    await new Promise((r) => setTimeout(r, 40)); // several renewal ticks
    assert.equal(writes.length, before);
  });
  assert.ok(writes.length >= 2);
});

test("a holder whose lease was taken over does not remove the new holder's lease", async () => {
  const store = memoryStorage();
  await crossTabLock("l", store, undefined, { leaseMs: 30 })(async () => {
    // A frozen tab: another tab took the lease meanwhile.
    store.setItem("l.lease", JSON.stringify({ id: "other", until: Date.now() + 60_000 }));
    await new Promise((r) => setTimeout(r, 40)); // a renewal tick passes: it must not reclaim
  });
  assert.equal((JSON.parse(store.getItem("l.lease") ?? "{}") as { id?: string }).id, "other");
});

// --- timeouts and forward-only state --------------------------------------------------------

test("withTimeout: answers in time pass through, hung calls end with RpcTimeout", async () => {
  assert.equal(await withTimeout(Promise.resolve(7), 20), 7);
  await assert.rejects(withTimeout(new Promise(() => undefined), 20), RpcTimeout);
});

test("signing that hangs gives up, records nothing and frees the lock", async () => {
  const store = memoryStorage();
  const lock = crossTabLock("s", store, undefined, { sleep: tick });
  const hung = tab(store, { lock, timeoutMs: 20, prepare: () => new Promise(() => undefined) });
  await assert.rejects(sendSettlement(WHAT, hung.deps), RpcTimeout);
  assert.equal(hung.calls.submit, 0);
  assert.equal(readSettlements(store).length, 0);
  const next = tab(store, { lock });
  assert.equal((await sendSettlement(WHAT, next.deps)).kind, "followed");
});

test("sending that hangs is a lost answer: pending, followed, lock freed", async () => {
  const store = memoryStorage();
  const followed = { n: 0 };
  const t = tab(store, {
    timeoutMs: 20,
    submit: () => new Promise(() => undefined),
    follow: () => (followed.n++, Promise.resolve("pending")),
  });
  const out = await sendSettlement(WHAT, t.deps);
  assert.deepEqual(out, { kind: "followed", hash: PREP.hash, state: "pending", answerLost: true });
  assert.equal(followed.n, 1);
  assert.equal(unresolvedSettlement(t.list())?.txHash, PREP.hash);
});

test("payment state only moves forward", () => {
  const all: PaymentState[] = ["pending", "unknown", "confirmed", "failed", "expired"];
  for (const final of ["confirmed", "failed", "expired"] as const) {
    for (const next of all) assert.equal(advanceState(final, next), final, `${final}<-${next}`);
    assert.equal(advanceState("pending", final), final);
    assert.equal(advanceState("unknown", final), final);
  }
  assert.equal(advanceState("pending", "unknown"), "unknown");
  assert.equal(advanceState("unknown", "pending"), "unknown");
});

test("a tab unmounted mid-send never undoes another tab's 'confirmed'", async () => {
  const store = memoryStorage();
  const t = tab(store, {
    // While this tab follows, another tab sees the payment land; then this one is unmounted
    // and its follower stops with "pending".
    follow: (p) => {
      updateSettlements(store, (l) => setChainState(l, p.hash, "confirmed"));
      return Promise.resolve("pending");
    },
  });
  await sendSettlement(WHAT, t.deps);
  assert.equal(t.list()[0]?.chain, "confirmed");
  assert.equal(unresolvedSettlement(t.list()), null);
});

// --- Followers ----------------------------------------------------------------------------

test("a re-render mid-follow still resolves: followers outlive the effect and restart cleanly", async () => {
  const pending: SentSettlement = {
    txHash: "d".repeat(64),
    amount: "1",
    to: WHAT.to,
    sentAt: "2026-12-19T10:00:00Z",
    mock: false,
    chain: "pending",
    ...B,
    received: null,
  };
  let landed = false;
  let lookups = 0;
  const resolved: [string, string][] = [];
  const f = new Followers(
    () => {
      lookups++;
      return Promise.resolve(look(landed ? "SUCCESS" : "NOT_FOUND", 105));
    },
    (hash, state) => resolved.push([hash[0] ?? "", state]),
    { pollMs: 1 },
  );
  f.sync([pending]);
  f.sync([pending]); // a re-render: no second follower
  await tick();
  assert.ok(f.isFollowing(pending.txHash));
  // An effect cleanup in the middle (stop), then the next effect run (sync): it starts again.
  f.stop();
  assert.equal(f.isFollowing(pending.txHash), false);
  const before = lookups;
  f.sync([pending]);
  landed = true;
  assert.equal(await f.follow(pending), "confirmed");
  assert.deepEqual(resolved, [["d", "confirmed"]]);
  assert.equal(f.isFollowing(pending.txHash), false);
  assert.ok(lookups > before);
});

test("mock payments land after the demo delay", () => {
  const s: SentSettlement = {
    txHash: "e".repeat(64),
    amount: "1",
    to: WHAT.to,
    sentAt: "2026-12-19T10:00:00.000Z",
    mock: true,
    chain: "pending",
    submittedLedger: 0,
    maxLedger: 0,
    received: null,
  };
  const at = (ms: number) => new Date(Date.parse(s.sentAt) + ms);
  assert.equal(paymentState(mockLookup(s, at(1_000)), s), "pending");
  assert.equal(paymentState(mockLookup(s, at(MOCK_CONFIRM_MS)), s), "confirmed");
});
