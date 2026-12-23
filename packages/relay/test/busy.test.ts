/**
 * Several people at once on one sponsor account. Stellar keeps one pending transaction per
 * source account and answers TRY_AGAIN_LATER to the next until a ledger closes: the relay waits
 * and sends the same transaction again (live, 23 Dec 2026: the second of two guests who made
 * wallets at the same moment was refused).
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { Keypair, type FeeBumpTransaction, type Transaction } from "@stellar/stellar-sdk";
import { decodeRelayBody, type DecodedCall } from "../src/allowlist.ts";
import { XLM_BUDGET_KEY, dripUsdc } from "../src/faucet.ts";
import type { PollResult, SendResult } from "../src/network.ts";
import { MemoryRateLimitStore } from "../src/rate-limit.ts";
import { MemoryWalletRegistry } from "../src/registry.ts";
import {
  ANSWER_WITHIN_MS,
  FEE_BUDGET_KEY,
  SUBMIT_WAIT_MS,
  SponsorLane,
  TX_TIMEOUT_S,
  pollAttempts,
  sponsorCall,
  submitWaitMs,
  type SponsorDeps,
} from "../src/sponsor.ts";
import {
  FakeNetwork,
  LATEST,
  createWallet,
  markCreated,
  release,
  gAddress,
  testConfig,
  toBody,
  type Call,
} from "./fixtures.ts";

const cfg = testConfig();
const sponsor = Keypair.random();
const LEDGER_MS = 5_000;

const dec = (c: Call): DecodedCall => {
  const d = decodeRelayBody(toBody(c));
  assert.ok(d.ok);
  return d;
};
const hashes = (txs: readonly (Transaction | FeeBumpTransaction)[]) =>
  txs.map((t) => Buffer.from(t.hash()).toString("hex"));
const outcome = (r: { ok: true } | { ok: false; reason: string }) => (r.ok ? "ok" : r.reason);

/** Time that moves only when `run` moves it, one second at a time. */
class Clock {
  t = 1_000;
  onSecond: () => void = () => undefined;
  private waiting: { at: number; wake: () => void }[] = [];

  readonly now = (): number => this.t;
  readonly sleep = (ms: number): Promise<void> =>
    new Promise((wake) => this.waiting.push({ at: this.t + ms, wake }));

  async run<T>(work: Promise<T>): Promise<T> {
    const state = { over: false };
    const done = work.finally(() => {
      state.over = true;
    });
    for (let s = 0; !state.over && s < 600; s++) {
      for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
      this.t += 1_000;
      this.onSecond();
      const due = this.waiting.filter((w) => w.at <= this.t);
      this.waiting = this.waiting.filter((w) => w.at > this.t);
      for (const w of due) w.wake();
    }
    return done;
  }
}

/** One pending transaction per source account; a ledger every five seconds includes it. */
class LedgerNetwork extends FakeNetwork {
  private pending: string | null = null;
  private readonly clock: Clock;

  constructor(clock: Clock) {
    super(cfg);
    this.clock = clock;
    clock.onSecond = () => {
      if (clock.t % LEDGER_MS !== 0) return;
      this.settleInFlight(true);
      this.pending = null;
    };
  }

  override async send(tx: Transaction | FeeBumpTransaction): Promise<SendResult> {
    if (this.pending !== null) {
      this.sent.push(tx);
      return { hash: Buffer.from(tx.hash()).toString("hex"), status: "TRY_AGAIN_LATER" };
    }
    const r = await super.send(tx);
    if (r.status === "PENDING") this.pending = r.hash;
    return r;
  }

  override async poll(hash: string): Promise<PollResult> {
    while (this.pending === hash) await this.clock.sleep(1_000);
    return { status: "SUCCESS" };
  }
}

let clock: Clock;
let net: FakeNetwork;
let limits: MemoryRateLimitStore;
let deps: SponsorDeps;

function use(network: FakeNetwork): void {
  net = network;
  limits = new MemoryRateLimitStore();
  deps = {
    config: cfg,
    sponsor,
    network,
    limits,
    registry: new MemoryWalletRegistry(),
    queue: new SponsorLane(),
    now: clock.now,
    sleep: clock.sleep,
  };
}

beforeEach(() => {
  clock = new Clock();
  use(new FakeNetwork(cfg));
});

describe("sealed: people at the same moment (23 Dec, NETWORK_BUSY for the second guest)", () => {
  it("three guests creating wallets together all get one, a ledger apart", async () => {
    use(new LedgerNetwork(clock));
    const start = clock.t;
    const took: number[] = [];
    const all = [1, 2, 3].map(async (i) => {
      const r = await sponsorCall(dec(createWallet(cfg)), { ip: `198.51.100.${String(i)}` }, deps);
      took.push(clock.t - start);
      return r;
    });
    const results = await clock.run(Promise.all(all));
    assert.deepEqual(results.map(outcome), ["ok", "ok", "ok"]);
    assert.ok(
      took.every((ms) => ms <= 4 * LEDGER_MS),
      `took ${took.join(", ")} ms`,
    );
    const seqs = new Set(net.sent.map((t) => ("sequence" in t ? t.sequence : "bump")));
    assert.deepEqual([...seqs], ["101", "102", "103"], "one transaction each, sent again as is");
    assert.equal(new Set(hashes(net.sent)).size, 3);
    const fees = results.map((r) => (r.ok && "feeStroops" in r ? Number(r.feeStroops) : 0));
    assert.equal(
      await limits.count(FEE_BUDGET_KEY, clock.t),
      fees.reduce((a, b) => a + b),
      "each fee charged once",
    );
    assert.equal(await limits.count("relay:creations", clock.t), 3);
  });

  it("three faucet drips together all arrive", async () => {
    use(new LedgerNetwork(clock));
    net.usdcBalance = "100000";
    const wallets = await Promise.all(
      [1, 2, 3].map(() => markCreated(deps.registry, net.wallet())),
    );
    // Someone else's call is pending when they start, so the first of them has to wait too.
    const before = sponsorCall(dec(createWallet(cfg)), { ip: "203.0.113.1" }, deps);
    while (net.sent.length === 0) await new Promise((r) => setImmediate(r));
    const drips = wallets.map((w, i) => dripUsdc(w, { ip: `198.51.100.${String(i)}` }, deps));
    const all = await clock.run(Promise.all([before, ...drips]));
    assert.deepEqual(all.map(outcome), ["ok", "ok", "ok", "ok"]);
    assert.ok(net.sent.length > 4, "the first drip was sent more than once");
    assert.equal(new Set(hashes(net.sent)).size, 4);
  });

  it("resends the identical transaction and charges its fee once", async () => {
    net.sendScript.push("TRY_AGAIN_LATER", "TRY_AGAIN_LATER");
    const r = await clock.run(sponsorCall(dec(createWallet(cfg)), { ip: "1.1.1.1" }, deps));
    assert.ok(r.ok && r.status === "SUCCESS");
    assert.equal(net.sent.length, 3);
    assert.equal(new Set(hashes(net.sent)).size, 1);
    assert.equal(await limits.count(FEE_BUDGET_KEY, clock.t), Number(r.feeStroops));
  });

  it("gives up within the wait: busy, nothing charged, and the wallet can be asked for again", async () => {
    net.sendStatus = "TRY_AGAIN_LATER";
    const start = clock.t;
    const call = dec(createWallet(cfg));
    const r = await clock.run(sponsorCall(call, { ip: "1.1.1.1" }, deps));
    assert.equal(outcome(r), "NETWORK_BUSY");
    const waited = clock.t - start;
    assert.ok(waited > 20_000 && waited <= SUBMIT_WAIT_MS + 1_000, `waited ${String(waited)} ms`);
    assert.equal(await limits.count(FEE_BUDGET_KEY, clock.t), 0);
    assert.equal(await limits.count("relay:creations", clock.t), 0);
    net.sendStatus = "PENDING";
    const again = await clock.run(sponsorCall(call, { ip: "1.1.1.1" }, deps));
    assert.ok(again.ok && again.status === "SUCCESS");
  });

  it("a drip that never gets its turn gives every quota back, the refill's XLM too", async () => {
    net.sendStatus = "TRY_AGAIN_LATER";
    const wallet = await markCreated(deps.registry, net.wallet());
    for (const usdc of ["100000", "0"]) {
      net.usdcBalance = usdc;
      const r = await clock.run(dripUsdc(wallet, { ip: "1.1.1.1" }, deps));
      assert.equal(outcome(r), usdc === "0" ? "FAUCET_REFILL_FAILED" : "NETWORK_BUSY");
      assert.equal(await limits.count(FEE_BUDGET_KEY, clock.t), 0);
      assert.equal(await limits.count(XLM_BUDGET_KEY, clock.t), 0);
    }
    net.sendStatus = "PENDING";
    assert.ok((await clock.run(dripUsdc(wallet, { ip: "1.1.1.1" }, deps))).ok);
  });

  it("a number too high (the one before never landed) gives way to the network's, charged once", async () => {
    // The lane still expects a transaction that never landed: its next number is one too high.
    net.pollStatus = "NOT_FOUND";
    assert.ok((await clock.run(sponsorCall(dec(createWallet(cfg)), { ip: "1.1.1.1" }, deps))).ok);
    const charged = await limits.count(FEE_BUDGET_KEY, clock.t);
    net.settleInFlight(false);
    net.pollStatus = "SUCCESS";
    const r = await clock.run(sponsorCall(dec(createWallet(cfg)), { ip: "1.1.1.2" }, deps));
    assert.ok(r.ok && r.status === "SUCCESS", outcome(r));
    assert.deepEqual(
      net.sent.map((t) => ("sequence" in t ? t.sequence : "bump")),
      ["101", "102", "102", "102", "102", "101"],
    );
    const total = await limits.count(FEE_BUDGET_KEY, clock.t);
    assert.equal(total, charged + Number(r.feeStroops));
  });

  it("an RPC node a moment behind refuses the right number: the lane keeps its count", async () => {
    // Testnet, 23 Dec: the third guest was refused just as the first one's ledger closed.
    let land: () => void = () => undefined;
    net.pollGate = new Promise((r) => (land = r));
    net.usdcBalance = "100000";
    const wallet = await markCreated(deps.registry, net.wallet());
    const first = sponsorCall(dec(createWallet(cfg)), { ip: "1.1.1.1" }, deps);
    while (net.sent.length === 0) await new Promise((r) => setImmediate(r));
    net.sendScript.push("TRY_AGAIN_LATER", "txBadSeq", "txBadSeq");
    const second = sponsorCall(dec(createWallet(cfg)), { ip: "1.1.1.2" }, deps);
    while (net.sent.length < 5) await clock.run(Promise.resolve());
    net.sendScript.push("txBadSeq", "txBadSeq");
    const drip = dripUsdc(wallet, { ip: "1.1.1.3" }, deps);
    while (net.sent.length < 8) await clock.run(Promise.resolve());
    land();
    const all = await clock.run(Promise.all([first, second, drip]));
    assert.deepEqual(all.map(outcome), ["ok", "ok", "ok"]);
    assert.deepEqual(
      net.sent.map((t) => ("sequence" in t ? t.sequence : "bump")),
      ["101", "102", "102", "102", "102", "103", "103", "103"],
    );
    const fees = await limits.count(FEE_BUDGET_KEY, clock.t);
    const [a] = all;
    assert.ok(a.ok && "feeStroops" in a);
    assert.equal(fees, 3 * Number(a.feeStroops), "refused tries are not charged");
  });

  it("a refusal for any other reason is not sent again", async () => {
    net.sendStatus = "ERROR";
    const r = await clock.run(sponsorCall(dec(createWallet(cfg)), { ip: "1.1.1.1" }, deps));
    assert.equal(outcome(r), "SUBMIT_REJECTED");
    assert.equal(net.sent.length, 1);
  });

  it("a request whose turn does not come is refused in time and never sent afterwards", async (t) => {
    let free: () => void = () => undefined;
    const lane = new SponsorLane();
    void lane.run(() => new Promise<void>((r) => (free = r)));
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const wallet = await markCreated(deps.registry, net.wallet());
    const waiting = Promise.all([
      sponsorCall(dec(createWallet(cfg)), { ip: "1.1.1.1" }, { ...deps, queue: lane }),
      dripUsdc(wallet, { ip: "1.1.1.2" }, { ...deps, queue: lane }),
    ]);
    for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r));
    t.mock.timers.tick(SUBMIT_WAIT_MS);
    assert.deepEqual((await waiting).map(outcome), ["NETWORK_BUSY", "NETWORK_BUSY"]);
    free();
    await lane.run(() => Promise.resolve());
    assert.equal(net.sent.length, 0);
    assert.equal(await limits.count("relay:creations", clock.t), 0);
  });
});

describe("the waits fit inside each other", () => {
  it("a wait ends well before the transaction's own time bound", () => {
    assert.ok(SUBMIT_WAIT_MS + 10_000 < TX_TIMEOUT_S * 1000);
  });

  it("confirmation stops in time for nginx's 60 s, however long the queue took", () => {
    assert.equal(pollAttempts(0, 0), 30, "alone: the usual 30 s");
    for (const waited of [0, 10_000, SUBMIT_WAIT_MS, SUBMIT_WAIT_MS + 5_000]) {
      const end = waited + pollAttempts(0, waited) * 1_250;
      assert.ok(end <= Math.min(ANSWER_WITHIN_MS, 55_000), String(end));
    }
    assert.equal(pollAttempts(0, 90_000), 1, "at least one look");
  });

  it("a signature about to run out shortens the wait", () => {
    const account = new FakeNetwork(cfg).wallet();
    const c = release(cfg, account, gAddress());
    const usual = submitWaitMs(c.auth, LATEST);
    assert.equal(usual, SUBMIT_WAIT_MS);
    assert.equal(submitWaitMs([], LATEST), SUBMIT_WAIT_MS);
    const creds = c.auth[0]?.credentials;
    assert.ok(
      creds?.type === "sorobanCredentialsAddress" || creds?.type === "sorobanCredentialsAddressV2",
    );
    const exp = (creds.type === "sorobanCredentialsAddress" ? creds.address : creds.addressV2)
      .signatureExpirationLedger;
    assert.equal(submitWaitMs(c.auth, exp - 6), 5_000);
    assert.equal(submitWaitMs(c.auth, exp - 5), 0);
  });
});
