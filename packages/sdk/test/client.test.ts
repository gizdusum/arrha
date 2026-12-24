import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Keypair, Networks } from "@stellar/stellar-sdk";
import { ArrhaMerchant, type MerchantConfig } from "../src/client.ts";
import { ArrhaClientError, type ClientErrorCode } from "../src/errors.ts";
import { createMemoryStore, type StateStore } from "../src/store.ts";
import { FakeChain, signerOf, type Delivery } from "./fake-chain.ts";
import { contract } from "./fixtures.ts";

const T0 = Date.parse("2026-12-24T12:00:00Z");
const REF = "BOOKING-1";
const ASK = {
  reference: REF,
  amount: 200n,
  expiresAt: new Date(T0 + 6 * 3_600_000),
  merchantName: "Hotel Pera",
};

function setup(over: Partial<MerchantConfig> = {}) {
  const chain = new FakeChain();
  const kp = Keypair.random();
  let now = T0;
  const store = createMemoryStore();
  const config: MerchantConfig = {
    chain,
    submitter: chain,
    signer: signerOf(kp),
    store,
    networkPassphrase: Networks.TESTNET,
    ...chain.ids,
    now: () => now,
    // Waiting moves the clock but closes no ledger: tests do that themselves.
    sleep: (ms) => {
      now += ms;
      return Promise.resolve();
    },
    ...over,
  };
  return {
    chain,
    kp,
    store,
    config,
    merchant: new ArrhaMerchant(config),
    pass: (ms: number) => (now += ms),
  };
}

/** A merchant with an accepted 200-unit hold. */
async function booked(over: Partial<MerchantConfig> = {}) {
  const s = setup(over);
  const req = await s.merchant.requestHold(ASK);
  const link = s.chain.approve({
    requestId: req.id,
    merchant: s.kp.publicKey(),
    amount: ASK.amount,
  });
  const accepted = await s.merchant.acceptHold(link);
  assert.equal(accepted?.reference, REF);
  return { ...s, ...link };
}

const code = (c: ClientErrorCode, reason?: string) => (e: unknown) => {
  assert.ok(e instanceof ArrhaClientError, String(e));
  assert.equal(e.code, c, e.message);
  if (reason !== undefined) assert.equal(e.reason, reason);
  return true;
};

describe("network", () => {
  it("refuses mainnet and any other network in the config", () => {
    for (const networkPassphrase of [Networks.PUBLIC, Networks.FUTURENET, "", "testnet"])
      assert.throws(() => setup({ networkPassphrase }), code("NETWORK_NOT_ALLOWED"));
  });

  it("refuses an RPC that serves mainnet, for every method, before anything is signed", async () => {
    const { chain, merchant, account, config } = await booked();
    chain.passphrase = Networks.PUBLIC;
    const fresh = new ArrhaMerchant(config);
    for (const run of [
      () => fresh.requestHold({ ...ASK, reference: "B2" }),
      () => fresh.acceptHold({ account, ruleId: 1 }),
      () => fresh.checkHold(REF),
      () => fresh.status(REF),
      () => fresh.capture(REF, { id: "a", amount: 1n }),
      () => fresh.release(REF),
      () => fresh.resolveCapture(REF, { id: "a", landed: true }),
    ])
      await assert.rejects(run, code("NETWORK_NOT_ALLOWED"));
    assert.equal(chain.submitted.length, 0);
    assert.ok(merchant.address);
  });

  it("does not take an unreachable RPC for a wrong one", async () => {
    const { chain, merchant } = setup();
    chain.fault = () => {
      throw new Error("down");
    };
    await assert.rejects(merchant.requestHold(ASK), code("CHAIN_READ_FAILED"));
    chain.fault = () => undefined;
    assert.equal((await merchant.requestHold(ASK)).reference, REF);
  });
});

describe("requestHold", () => {
  it("is idempotent by reference, also across processes", async () => {
    const { merchant, config } = setup();
    const [a, b] = await Promise.all([
      merchant.requestHold(ASK),
      new ArrhaMerchant(config).requestHold(ASK),
    ]);
    assert.deepEqual(a, b);
    assert.deepEqual(await merchant.requestHold(ASK), a);
    assert.deepEqual(await merchant.status(REF), { state: "requested" });
  });

  it("refuses other values under a used reference", async () => {
    const { merchant } = setup();
    await merchant.requestHold(ASK);
    for (const change of [
      { amount: 201n },
      { expiresAt: new Date(T0 + 1_000) },
      { merchantName: "Other" },
    ])
      await assert.rejects(merchant.requestHold({ ...ASK, ...change }), code("REFERENCE_CONFLICT"));
  });

  it("refuses bad parameters", async () => {
    const { merchant } = setup();
    for (const change of [
      { reference: "" },
      { reference: "x".repeat(41) },
      { reference: "a\nb" },
      { amount: 0n },
      { amount: 5 as unknown as bigint },
      { merchantName: "a\u202eb" },
      { expiresAt: new Date(T0 - 1) },
      { expiresAt: new Date(T0 + 32 * 86_400_000) },
      { expiresAt: new Date("nope") },
    ])
      await assert.rejects(merchant.requestHold({ ...ASK, ...change }), code("INVALID_PARAMS"));
  });

  it("needs a G address as merchant", () => {
    const signer = { address: contract(), sign: () => Promise.resolve(new Uint8Array(64)) };
    assert.throws(() => setup({ signer }), code("INVALID_PARAMS"));
  });
});

describe("acceptHold", () => {
  const ask = async (over: Partial<Parameters<FakeChain["approve"]>[0]> = {}) => {
    const s = setup();
    const req = await s.merchant.requestHold(ASK);
    const merchant = s.kp.publicKey();
    const link = s.chain.approve({ requestId: req.id, merchant, amount: 200n, ...over });
    return { ...s, req, link };
  };

  it("ties a verified hold to its reference and can be repeated", async () => {
    const { merchant, link } = await ask();
    const first = await merchant.acceptHold(link);
    assert.equal(first?.reference, REF);
    assert.equal(first.hold.remaining, 200n);
    assert.deepEqual(await merchant.acceptHold(link), first);
    assert.equal((await merchant.checkHold(REF)).amount, 200n);
  });

  it("refuses another amount, a short hold and a used hold", async () => {
    for (const over of [{ amount: 199n }, { amount: 201n }, { ledgers: 1_000 }]) {
      const { merchant, link } = await ask(over);
      await assert.rejects(merchant.acceptHold(link), code("HOLD_DIFFERS"));
      await assert.rejects(merchant.checkHold(REF), code("HOLD_NOT_LINKED"));
    }
    const { merchant, link, chain } = await ask();
    chain.hold(link.account).captured = 1n;
    await assert.rejects(merchant.acceptHold(link), code("HOLD_DIFFERS"));
  });

  it("refuses a hold for another merchant and one from no Arrha wallet", async () => {
    const other = await ask({ merchant: Keypair.random().publicKey() });
    await assert.rejects(
      other.merchant.acceptHold(other.link),
      code("HOLD_REFUSED", "RULE_SIGNERS_MISMATCH"),
    );
    const fake = await ask();
    fake.chain.wallet(fake.link.account).vouched.clear();
    await assert.rejects(
      fake.merchant.acceptHold(fake.link),
      code("HOLD_REFUSED", "NOT_FACTORY_ACCOUNT"),
    );
  });

  it("returns null for a genuine hold that answers no request here", async () => {
    const { merchant, chain, kp } = setup();
    const link = chain.approve({ requestId: "zzzzzzzzzz", merchant: kp.publicKey(), amount: 5n });
    assert.equal(await merchant.acceptHold(link), null);
    const rule = chain.wallet(link.account).rules.get(1);
    assert.ok(rule);
    rule.name = "groceries";
    assert.equal(await merchant.acceptHold(link), null);
  });

  it("does not let a second hold, or a renamed one, serve twice", async () => {
    const { merchant, link, req, chain, kp } = await ask();
    await merchant.acceptHold(link);
    const second = chain.approve({ requestId: req.id, merchant: kp.publicKey(), amount: 200n });
    await assert.rejects(merchant.acceptHold(second), code("HOLD_ALREADY_LINKED"));
    const next = await merchant.requestHold({ ...ASK, reference: "BOOKING-2" });
    const rule = chain.wallet(link.account).rules.get(1);
    assert.ok(rule);
    rule.name = `arrha ${next.id}`;
    assert.equal((await merchant.acceptHold(link))?.reference, REF);
    assert.deepEqual(await merchant.status("BOOKING-2"), { state: "requested" });
  });

  it("refuses an approval after the request expired", async () => {
    const { merchant, link, pass } = await ask();
    pass(6 * 3_600_000);
    await assert.rejects(merchant.acceptHold(link), code("REQUEST_EXPIRED"));
  });

  it("looks again when the RPC node does not have the hold yet", async () => {
    const { merchant, link, chain } = await ask();
    const w = chain.wallet(link.account);
    const { hold } = w;
    w.hold = null;
    let reads = 0;
    chain.fault = (what) => {
      if (what === "get_holds" && ++reads === 2) w.hold = hold;
    };
    assert.equal((await merchant.acceptHold(link))?.reference, REF);
  });

  it("looks again when a read fails, or nodes answer from ledgers too far apart", async () => {
    for (const fault of ["fails", "lags"]) {
      const { merchant, link, chain } = await ask();
      const w = chain.wallet(link.account);
      let reads = 0;
      chain.fault = (what) => {
        if (what !== "get_holds") return;
        reads += 1;
        if (fault === "fails" && reads <= 2) throw new Error("503");
        if (fault === "lags") w.readLedger.set("get_holds", w.latest - (reads <= 2 ? 9 : 0));
      };
      assert.equal((await merchant.acceptHold(link))?.reference, REF, fault);
      assert.equal(reads, 3, fault);
    }
  });

  it("reports a failed read as retryable, not as a bad hold", async () => {
    const { merchant, link, chain } = await ask();
    chain.fault = (what) => {
      if (what === "is_arrha_account") throw new Error("503");
    };
    await assert.rejects(
      merchant.acceptHold(link),
      (e) => code("CHAIN_READ_FAILED")(e) && (e as ArrhaClientError).retryable,
    );
  });
});

describe("capture", () => {
  it("captures, then reports the same capture on a repeat", async () => {
    const { merchant, chain, account } = await booked();
    const first = await merchant.capture(REF, { id: "checkout", amount: 140n });
    assert.equal(first.capturedTotal, 140n);
    assert.equal(first.alreadyDone, false);
    assert.match(first.txHash ?? "", /^[0-9a-f]{64}$/);
    const again = await merchant.capture(REF, { id: "checkout", amount: 140n });
    assert.deepEqual(again, { ...first, alreadyDone: true });
    assert.equal(chain.submitted.length, 1);
    assert.equal(chain.hold(account).captured, 140n);
  });

  it("captures in parts under different ids", async () => {
    const { merchant } = await booked();
    await merchant.capture(REF, { id: "night-1", amount: 60n });
    const b = await merchant.capture(REF, { id: "night-2", amount: 60n });
    assert.equal(b.capturedTotal, 120n);
    const a = await merchant.capture(REF, { id: "night-1", amount: 60n });
    assert.equal(a.capturedTotal, 60n);
  });

  it("refuses another amount under a used id, and more than is left", async () => {
    const { merchant, chain } = await booked();
    await merchant.capture(REF, { id: "a", amount: 60n });
    await assert.rejects(
      merchant.capture(REF, { id: "a", amount: 61n }),
      code("OPERATION_CONFLICT"),
    );
    await assert.rejects(
      merchant.capture(REF, { id: "b", amount: 141n }),
      code("AMOUNT_ABOVE_REMAINING"),
    );
    assert.equal(chain.submitted.length, 1);
  });

  it("finds a capture that landed although the submitter timed out", async () => {
    const { merchant, chain, account } = await booked();
    chain.deliveries.push("lost");
    const r = await merchant.capture(REF, { id: "checkout", amount: 60n });
    assert.equal(r.capturedTotal, 60n);
    assert.equal(r.txHash, null);
    assert.equal(chain.submitted.length, 1);
    assert.equal(chain.hold(account).captured, 60n);
  });

  it("survives a crash after a successful submission", async () => {
    const { merchant, chain, account, config } = await booked();
    chain.deliveries.push("lost");
    // The process sees the RPC go down right after submitting, and dies.
    let down = false;
    chain.fault = () => {
      if (down) throw new Error("down");
    };
    const { length } = chain.submitted;
    const submit = chain.submit.bind(chain);
    chain.submit = (call) => {
      down = true;
      return submit(call);
    };
    await assert.rejects(
      merchant.capture(REF, { id: "checkout", amount: 60n }),
      code("OUTCOME_PENDING"),
    );
    down = false;
    chain.fault = () => undefined;
    const r = await new ArrhaMerchant(config).capture(REF, { id: "checkout", amount: 60n });
    assert.equal(r.alreadyDone, true);
    assert.equal(chain.submitted.length, length + 1);
    assert.equal(chain.hold(account).captured, 60n);
  });

  it("sends the very same call again while the first may still land", async () => {
    const { merchant, chain, account } = await booked();
    chain.deliveries.push("delayed");
    await assert.rejects(
      merchant.capture(REF, { id: "checkout", amount: 60n }),
      (e) => code("OUTCOME_PENDING")(e) && (e as ArrhaClientError).retryable,
    );
    const status = await merchant.status(REF);
    assert.equal(status.state, "active");
    assert.equal(status.openOperation?.id, "checkout");
    // The retry is sent before the first one lands: only one of them can.
    const r = await merchant.capture(REF, { id: "checkout", amount: 60n });
    assert.equal(r.capturedTotal, 60n);
    assert.deepEqual(chain.submitted[0], chain.submitted[1]);
    chain.tick(100);
    assert.equal(chain.landed, 1);
    assert.equal(chain.hold(account).captured, 60n);
  });

  it("signs again only after the first signature is void", async () => {
    const { merchant, chain, account } = await booked();
    chain.deliveries.push("dropped", "dropped");
    const go = () => merchant.capture(REF, { id: "checkout", amount: 60n });
    await assert.rejects(go, code("OUTCOME_PENDING"));
    const signedUntil = chain.ledger + 60;
    chain.ledger = signedUntil; // valid up to and including this ledger
    await assert.rejects(go, code("OUTCOME_PENDING"));
    assert.deepEqual(chain.submitted[0], chain.submitted[1]);
    chain.ledger = signedUntil + 1;
    assert.equal((await go()).capturedTotal, 60n);
    assert.notDeepEqual(chain.submitted[0], chain.submitted[2]);
    assert.equal(chain.hold(account).captured, 60n);
  });

  it("captures once when many workers run the same job at once", async () => {
    const { chain, account, config } = await booked();
    const jobs = Array.from({ length: 6 }, () =>
      new ArrhaMerchant(config).capture(REF, { id: "checkout", amount: 60n }),
    );
    const results = await Promise.allSettled(jobs);
    assert.ok(results.some((r) => r.status === "fulfilled"));
    for (const r of results)
      if (r.status === "rejected") assert.ok((r.reason as ArrhaClientError).retryable);
    assert.equal(chain.landed, 1);
    assert.equal(chain.hold(account).captured, 60n);
    assert.equal(new Set(chain.submitted.map((c) => JSON.stringify(c))).size, 1);
  });

  it("throws its signature away when another worker was faster", async () => {
    const { merchant, chain, account, config, kp } = await booked();
    let first = true;
    const slow = new ArrhaMerchant({
      ...config,
      signer: {
        ...signerOf(kp),
        sign: async (request) => {
          if (first) {
            first = false; // the other worker does the whole job while this one signs
            await merchant.capture(REF, { id: "checkout", amount: 60n });
          }
          return kp.sign(request.payload);
        },
      },
    });
    const r = await slow.capture(REF, { id: "checkout", amount: 60n });
    assert.equal(r.alreadyDone, true);
    assert.equal(chain.submitted.length, 1);
    assert.equal(chain.hold(account).captured, 60n);
  });

  it("holds back other operations while one is unsettled", async () => {
    const { merchant, chain, account } = await booked();
    chain.deliveries.push("dropped");
    await assert.rejects(merchant.capture(REF, { id: "a", amount: 60n }), code("OUTCOME_PENDING"));
    await assert.rejects(
      merchant.capture(REF, { id: "b", amount: 60n }),
      code("OPERATION_IN_PROGRESS"),
    );
    await assert.rejects(merchant.release(REF), code("OPERATION_IN_PROGRESS"));
    chain.tick(61);
    await merchant.capture(REF, { id: "b", amount: 70n });
    // A late retry of the first job must not capture on top.
    await assert.rejects(
      merchant.capture(REF, { id: "a", amount: 60n }),
      code("OPERATION_SUPERSEDED"),
    );
    assert.equal(chain.hold(account).captured, 70n);
  });

  it("reports a refusal with its reason and keeps the call for the retry", async () => {
    const { merchant, chain } = await booked();
    chain.deliveries.push("refused");
    const go = () => merchant.capture(REF, { id: "checkout", amount: 60n });
    await assert.rejects(go, code("SUBMISSION_REFUSED", "RATE_LIMITED"));
    assert.equal((await go()).capturedTotal, 60n);
    assert.deepEqual(chain.submitted[0], chain.submitted[1]);
  });

  it("does not believe a submitter that only claims success", async () => {
    const submitter = {
      submit: () => Promise.resolve({ hash: "ab".repeat(32), status: "confirmed" as const }),
    };
    const { merchant } = await booked({ submitter });
    await assert.rejects(
      merchant.capture(REF, { id: "checkout", amount: 60n }),
      code("OUTCOME_PENDING"),
    );
  });

  it("does not wait for ever for a submitter that hangs", async () => {
    const submitter = { submit: () => new Promise<never>(() => undefined) };
    const { merchant } = await booked({ submitter, submitTimeoutMs: 5 });
    await assert.rejects(
      merchant.capture(REF, { id: "checkout", amount: 60n }),
      code("OUTCOME_PENDING"),
    );
  });

  it("refuses an expired hold, a released one and a used-up one", async () => {
    const expired = await booked();
    expired.chain.ledger = expired.chain.hold(expired.account).validUntil + 1;
    const released = await booked();
    released.chain.hold(released.account).released = true;
    const used = await booked();
    used.chain.hold(used.account).captured = 200n;
    for (const [s, reason] of [
      [expired, "HOLD_EXPIRED"],
      [released, "HOLD_RELEASED"],
      [used, "HOLD_CAPTURED"],
    ] as const) {
      await assert.rejects(
        s.merchant.capture(REF, { id: "a", amount: 1n }),
        code("HOLD_REFUSED", reason),
      );
      assert.equal(s.chain.submitted.length, 0);
    }
  });

  it("still captures in the hold's last ledgers", async () => {
    const { merchant, chain, account } = await booked();
    chain.ledger = chain.hold(account).validUntil - 3;
    await assert.rejects(merchant.checkHold(REF), code("HOLD_REFUSED", "HOLD_EXPIRES_TOO_SOON"));
    assert.equal((await merchant.capture(REF, { id: "a", amount: 1n })).capturedTotal, 1n);
  });

  it("refuses to sign with another merchant's key", async () => {
    const { chain, config, kp } = await booked();
    const signer = { ...signerOf(Keypair.random()), address: kp.publicKey() };
    const merchant = new ArrhaMerchant({ ...config, signer });
    await assert.rejects(merchant.capture(REF, { id: "a", amount: 1n }), code("SIGNING_FAILED"));
    const stranger = new ArrhaMerchant({ ...config, signer: signerOf(Keypair.random()) });
    await assert.rejects(stranger.capture(REF, { id: "a", amount: 1n }), code("REFERENCE_UNKNOWN"));
    assert.equal(chain.submitted.length, 0);
  });

  it("stops when the chain moved in a way it did not cause, until a person decides", async () => {
    const { merchant, chain, account } = await booked();
    chain.deliveries.push("dropped");
    const go = () => merchant.capture(REF, { id: "a", amount: 60n });
    await assert.rejects(go, code("OUTCOME_PENDING"));
    await assert.rejects(
      merchant.resolveCapture(REF, { id: "a", landed: false }),
      code("INVALID_PARAMS"),
    );
    chain.hold(account).captured = 25n; // the key was used elsewhere
    await assert.rejects(go, code("OUTCOME_UNKNOWN"));
    await assert.rejects(
      merchant.resolveCapture(REF, { id: "a", landed: false }),
      code("OPERATION_IN_PROGRESS"),
    );
    chain.tick(61);
    await assert.rejects(go, code("OUTCOME_UNKNOWN"));
    await merchant.resolveCapture(REF, { id: "a", landed: false });
    await assert.rejects(go, code("OPERATION_SUPERSEDED"));
    assert.equal((await merchant.capture(REF, { id: "b", amount: 60n })).capturedTotal, 85n);
  });

  it("does not guess when the payer deleted the used-up hold before the retry", async () => {
    const { merchant, chain, account } = await booked();
    chain.deliveries.push("delayed");
    const go = () => merchant.capture(REF, { id: "all", amount: 200n });
    await assert.rejects(go, code("OUTCOME_PENDING"));
    chain.tick();
    chain.remove(account);
    await assert.rejects(go, code("OUTCOME_UNKNOWN"));
    await merchant.resolveCapture(REF, { id: "all", landed: true });
    assert.equal((await go()).capturedTotal, 200n);
  });

  it("does not sign on a read older than its own last capture", async () => {
    const { merchant, chain, account } = await booked();
    await merchant.capture(REF, { id: "a", amount: 60n });
    chain.hold(account).captured = 0n; // a node that is behind
    chain.wallet(account).balance = 205n;
    await assert.rejects(
      merchant.capture(REF, { id: "b", amount: 60n }),
      code("CHAIN_READ_FAILED"),
    );
    assert.equal(chain.submitted.length, 1);
  });

  it("refuses chain data that does not fit the hold", async () => {
    const { merchant, chain, account } = await booked();
    chain.hold(account).captured = 201n;
    await assert.rejects(merchant.status(REF), code("CHAIN_READ_FAILED"));
    await assert.rejects(merchant.release(REF), code("CHAIN_READ_FAILED"));
    chain.hold(account).captured = 0n;
    const call = chain.call.bind(chain);
    chain.call = () => Promise.resolve({ value: "garbage", ledger: chain.ledger });
    await assert.rejects(merchant.status(REF), code("CHAIN_READ_FAILED"));
    await assert.rejects(merchant.capture(REF, { id: "a", amount: 1n }), code("CHAIN_READ_FAILED"));
    chain.call = call;
    chain.authEntries = () => Promise.resolve([]);
    await assert.rejects(merchant.capture(REF, { id: "a", amount: 1n }), code("CHAIN_READ_FAILED"));
    assert.equal(chain.submitted.length, 0);
  });

  it("signs nothing but the call it built", async () => {
    const { merchant, chain, kp } = await booked();
    const other = chain.approve({ requestId: "zzzzzzzzzz", merchant: kp.publicKey(), amount: 9n });
    const real = chain.authEntries.bind(chain);
    const { buildCapture } = await import("../src/builders.ts");
    // The RPC swaps in the entry of a larger transfer from the same wallet.
    chain.authEntries = async () => {
      const link = [...chain.wallets.keys()].find((a) => a !== other.account) ?? "";
      const to = kp.publicKey();
      return real(
        buildCapture({ account: link, token: chain.token, to, amount: 199n, ruleId: 1 })
          .hostFunction,
      );
    };
    await assert.rejects(merchant.capture(REF, { id: "a", amount: 1n }), code("SIGNING_FAILED"));
    await assert.rejects(merchant.release(REF), code("SIGNING_FAILED"));
    assert.equal(chain.submitted.length, 0);
  });
});

describe("store", () => {
  const flaky = (over: Partial<StateStore>): StateStore & { broken: boolean } => {
    const inner = createMemoryStore();
    const s = {
      broken: false,
      get: (k: string) => (s.broken && over.get ? over.get(k) : inner.get(k)),
      set: (k: string, v: string, e: string | null) =>
        s.broken && over.set ? over.set(k, v, e) : inner.set(k, v, e),
    };
    return s;
  };

  it("sends nothing it could not store first", async () => {
    for (const set of [
      () => Promise.reject(new Error("db down")),
      () => Promise.resolve(false),
      () => Promise.resolve(1 as unknown as boolean),
    ]) {
      const store = flaky({ set });
      const { merchant, chain } = await booked({ store });
      store.broken = true;
      await assert.rejects(merchant.capture(REF, { id: "a", amount: 1n }), code("STORE_FAILED"));
      assert.equal(chain.submitted.length, 0);
    }
  });

  it("finds the capture again when settling could not be stored", async () => {
    let writes = 0;
    const inner = createMemoryStore();
    const store: StateStore = {
      get: (k) => inner.get(k),
      set: (k, v, e) => {
        if (k.includes(":hold:") && ++writes === 3) return Promise.reject(new Error("db down"));
        return inner.set(k, v, e);
      },
    };
    const { merchant, chain } = await booked({ store });
    const go = () => merchant.capture(REF, { id: "a", amount: 60n });
    await assert.rejects(go, code("STORE_FAILED"));
    assert.equal((await go()).capturedTotal, 60n);
    assert.equal(chain.submitted.length, 1);
  });

  it("refuses a record it cannot read", async () => {
    const store = flaky({ get: () => Promise.resolve('{"v":2}') });
    const { merchant } = await booked({ store });
    store.broken = true;
    await assert.rejects(merchant.capture(REF, { id: "a", amount: 1n }), code("STORE_CORRUPT"));
  });
});

describe("release and status", () => {
  it("captures, releases the rest and says so on a repeat", async () => {
    const { merchant } = await booked();
    await merchant.capture(REF, { id: "checkout", amount: 140n });
    const r = await merchant.release(REF);
    assert.equal(r.released, true);
    assert.equal(r.amount, 60n);
    assert.deepEqual(await merchant.release(REF), r);
    const s = await merchant.status(REF);
    assert.equal(s.state, "released");
    assert.equal(s.captured, 140n);
  });

  it("finds a release that landed although the submitter timed out", async () => {
    for (const how of ["lost", "delayed"] satisfies Delivery[]) {
      const { merchant, chain } = await booked();
      chain.deliveries.push(how);
      if (how === "delayed") {
        await assert.rejects(merchant.release(REF), code("OUTCOME_PENDING"));
        chain.tick();
      }
      const r = await merchant.release(REF);
      assert.deepEqual(r, { released: true, amount: 200n, txHash: null });
      assert.equal(chain.landed, 1);
    }
  });

  it("has nothing to release on a used-up, expired or deleted hold", async () => {
    const nothing = { released: false, amount: 0n, txHash: null };
    const used = await booked();
    await used.merchant.capture(REF, { id: "all", amount: 200n });
    assert.deepEqual(await used.merchant.release(REF), nothing);
    assert.equal((await used.merchant.status(REF)).state, "captured");
    used.chain.remove(used.account);
    assert.deepEqual(await used.merchant.release(REF), nothing);
    assert.equal((await used.merchant.status(REF)).state, "removed");
    const old = await booked();
    old.chain.ledger = old.chain.hold(old.account).validUntil + 1;
    assert.deepEqual(await old.merchant.release(REF), nothing);
    assert.equal((await old.merchant.status(REF)).state, "expired");
  });

  it("never calls a hold active that fails verification", async () => {
    const { merchant, chain, account } = await booked();
    assert.equal((await merchant.status(REF)).state, "active");
    chain.wallet(account).balance = 199n;
    const s = await merchant.status(REF);
    assert.equal(s.state, "refused");
    assert.equal(s.reason, "BALANCE_BELOW_HELD");
    await assert.rejects(merchant.checkHold(REF), code("HOLD_REFUSED", "BALANCE_BELOW_HELD"));
  });

  it("does not know a reference that was never requested", async () => {
    const { merchant } = setup();
    await assert.rejects(merchant.status("nope"), code("REFERENCE_UNKNOWN"));
    await assert.rejects(merchant.release("nope"), code("REFERENCE_UNKNOWN"));
  });
});
