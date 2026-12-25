/**
 * Sealed (docs/sealed-fixes.md, 25 Dec 2026, L1): the network's answer to a send or a lookup is
 * lost. The transaction may have landed, so the relay keeps its claim on it, answers PENDING with
 * the hash and never says that nothing was sent. Before, it forgot a wallet it had made, and the
 * faucet refused that wallet for good.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";
import { FeeBumpTransaction, Keypair, type Transaction } from "@stellar/stellar-sdk";
import { checkRelayCall, decodeRelayBody, type DecodedCall } from "../src/allowlist.ts";
import { MAX_FEE_CEILING_STROOPS } from "../src/config.ts";
import { dripUsdc } from "../src/faucet.ts";
import { POLL_STEP_MS, RpcNetwork, type PollResult, type SendResult } from "../src/network.ts";
import { MemoryRateLimitStore } from "../src/rate-limit.ts";
import { MemoryWalletRegistry } from "../src/registry.ts";
import {
  ANSWER_WITHIN_MS,
  CHECK_AFTER_POLLS,
  SUBMIT_WAIT_MS,
  SponsorLane,
  TX_TIMEOUT_S,
  pollAttempts,
  readFailure,
  sponsorCall,
  type SponsorDeps,
} from "../src/sponsor.ts";
import {
  FakeNetwork,
  LATEST,
  createWallet,
  removeRule,
  testConfig,
  toBody,
  type Call,
} from "./fixtures.ts";

const cfg = testConfig();
const sponsor = Keypair.random();
const meta = { ip: "203.0.113.7" };
/** After this the first transaction has landed or never will. */
const SETTLED_MS = SUBMIT_WAIT_MS + TX_TIMEOUT_S * 1000;

/** What happens to the next transaction, and which answers about it get lost. */
interface Fate {
  readonly lands: boolean;
  readonly loses: readonly ("send" | "poll")[];
}

/** Loses answers, and shows `account` on chain once its deployment landed. */
class LossyNetwork extends FakeNetwork {
  fate: Fate | null = null;
  account = "";

  override async send(tx: Transaction | FeeBumpTransaction): Promise<SendResult> {
    if (this.fate?.lands === false && this.fate.loses.includes("send")) {
      this.sent.push(tx); // it left the relay and never arrived
      throw new Error("socket hang up");
    }
    const r = await super.send(tx);
    if (r.status === "PENDING" && this.fate?.lands !== false) {
      this.wallet(this.account);
      this.settleInFlight(true);
    }
    if (this.fate?.loses.includes("send")) throw new Error("socket hang up");
    return r;
  }

  override poll(hash: string): Promise<PollResult> {
    if (this.fate?.loses.includes("poll")) return Promise.reject(new Error("timeout"));
    if (this.fate?.lands === false) return Promise.resolve({ status: "NOT_FOUND" });
    return super.poll(hash);
  }
}

const dec = (c: Call): DecodedCall => {
  const d = decodeRelayBody(toBody(c));
  assert.ok(d.ok);
  return d;
};
const hashOf = (tx: Transaction | FeeBumpTransaction | undefined) => {
  assert.ok(tx);
  return Buffer.from(tx.hash()).toString("hex");
};
const said = (r: { ok: true; status?: string } | { ok: false; reason: string }) =>
  r.ok ? (r.status ?? "ok") : r.reason;

let t: number;
let net: LossyNetwork;
let deps: SponsorDeps;
let wallet: DecodedCall;
beforeEach(() => {
  t = 1_000;
  net = new LossyNetwork(cfg);
  net.usdcBalance = "10000";
  deps = {
    config: cfg,
    sponsor,
    network: net,
    limits: new MemoryRateLimitStore(),
    registry: new MemoryWalletRegistry(),
    queue: new SponsorLane(),
    now: () => t,
    sleep: () => Promise.resolve(),
  };
  wallet = dec(createWallet(cfg));
  const allowed = checkRelayCall(wallet, cfg, {
    latestLedger: LATEST,
    sponsor: sponsor.publicKey(),
  });
  assert.ok(allowed.ok);
  net.account = allowed.account;
});
const ask = () => sponsorCall(wallet, meta, deps);
const drip = async () => said(await dripUsdc(net.account, meta, deps));

describe("sealed: a deployment whose answer is lost stays the relay's own (L1)", () => {
  it("nothing lost: confirmed, recorded, and the faucet serves it", async () => {
    const r = await ask();
    assert.ok(r.ok && r.status === "SUCCESS");
    assert.equal(r.registered, true);
    assert.equal(await drip(), "ok");
  });

  it("lost at the send, landed: the lookup by hash finds it and it is recorded", async () => {
    net.fate = { lands: true, loses: ["send"] };
    const r = await ask();
    assert.ok(r.ok && r.status === "SUCCESS", said(r));
    assert.equal(r.hash, hashOf(net.sent[0]));
    assert.equal(r.registered, true);
    net.fate = null;
    assert.equal(await drip(), "ok");
  });

  for (const loses of [["send", "poll"], ["poll"]] as const) {
    for (const faucetFirst of [false, true]) {
      it(`lost at the ${loses.join(" and the ")}, landed: PENDING, then known to ${
        faucetFirst ? "the faucet at once" : "the next ask"
      }`, async () => {
        net.fate = { lands: true, loses };
        const r = await ask();
        assert.ok(r.ok && r.status === "PENDING", said(r));
        assert.equal(r.hash, hashOf(net.sent[0]));
        assert.equal(r.registered, false);
        net.fate = null;
        if (faucetFirst) assert.equal(await drip(), "ok");
        const sent = net.sent.length;
        const again = await ask();
        assert.ok(again.ok && again.status === "EXISTS", said(again));
        assert.equal(again.registered, true);
        assert.equal(net.sent.length, sent, "no second deployment");
        if (!faucetFirst) assert.equal(await drip(), "ok");
      });
    }
  }

  it("lost at the send, never landed: in flight until its time bound, then sent again", async () => {
    net.fate = { lands: false, loses: ["send"] };
    const r = await ask();
    assert.ok(r.ok && r.status === "PENDING", said(r));
    assert.equal(r.registered, false);
    assert.equal(await drip(), "NOT_ARRHA_WALLET", "nothing on chain, no test USDC");
    const soon = await ask();
    assert.ok(soon.ok && soon.status === "IN_FLIGHT", said(soon));
    assert.equal(soon.hash, r.hash);
    assert.equal(net.sent.length, 1);

    net.fate = null;
    t += SETTLED_MS;
    const later = await ask();
    assert.ok(later.ok && later.status === "SUCCESS", said(later));
    assert.equal(later.registered, true);
    assert.equal(await drip(), "ok");
  });

  it("the next guest is served after a send that never arrived", async () => {
    net.fate = { lands: false, loses: ["send"] };
    assert.equal(said(await ask()), "PENDING");
    net.fate = null;
    const other = await sponsorCall(dec(createWallet(cfg)), { ip: "198.51.100.9" }, deps);
    assert.equal(said(other), "SUCCESS", "the lane corrects its sequence number by itself");
  });

  it("lost at the send, failed on chain: TX_FAILED, and it may be asked for again at once", async () => {
    net.fate = { lands: true, loses: ["send"] };
    net.wallet = () => ""; // nothing appears on chain
    net.pollStatus = "FAILED";
    assert.equal(said(await ask()), "TX_FAILED");
    net.fate = null;
    net.pollStatus = "SUCCESS";
    assert.equal(said(await ask()), "SUCCESS");
  });

  it("certainly not sent: the claim goes at once", async () => {
    const cases = [
      ["SUBMIT_REJECTED", () => (net.sendStatus = "ERROR")],
      ["NETWORK_BUSY", () => (net.sendStatus = "TRY_AGAIN_LATER")],
      ["SIMULATION_ERROR", () => (net.simError = "no")],
    ] as const;
    for (const [reason, trouble] of cases) {
      trouble();
      assert.equal(said(await ask()), reason);
      assert.equal(await deps.registry.sentByRelay(net.account), false, reason);
      net.sendStatus = "PENDING";
      net.simError = null;
    }
    assert.equal(said(await ask()), "SUCCESS");
  });
});

describe("sealed: a deployment that fails because the wallet is there already (25 Dec)", () => {
  /** Somebody sends the same deployment first: ours fails on chain, and the wallet exists. */
  const beaten = () => {
    net.fate = { lands: true, loses: [] };
    net.pollStatus = "FAILED";
  };

  it("the wallet is kept, and the faucet serves it", async () => {
    beaten();
    const r = await ask();
    assert.ok(r.ok && r.status === "EXISTS", said(r));
    assert.equal(r.registered, true);
    net.fate = null;
    net.pollStatus = "SUCCESS";
    assert.equal(await drip(), "ok");
    assert.equal(net.sent.length, 2, "one deployment, one drip");
  });

  it("the look fails: nothing granted, and the faucet looks again later", async () => {
    beaten();
    const poll = net.poll.bind(net);
    net.poll = (hash: string) => {
      net.readFails = true;
      return poll(hash);
    };
    assert.equal(said(await ask()), "TX_FAILED");
    assert.equal(await deps.registry.has(net.account), false);
    assert.equal(await drip(), "CHAIN_STATE_UNAVAILABLE");
    net.readFails = false;
    net.poll = poll;
    net.fate = null;
    net.pollStatus = "SUCCESS";
    assert.equal(await drip(), "ok");
  });

  it("other code at that address is forgotten; one the factory does not know is never served", async () => {
    for (const [spoil, answer] of [
      [() => net.wasm.set(net.account, "ab".repeat(32)), "FAUCET_WALLET_NOT_SPONSORED"],
      [() => net.arrha.delete(net.account), "NOT_ARRHA_WALLET"],
    ] as const) {
      beaten();
      const poll = net.poll.bind(net);
      net.poll = (hash: string) => {
        spoil();
        return poll(hash);
      };
      assert.equal(said(await ask()), "TX_FAILED");
      assert.equal(await deps.registry.has(net.account), false);
      assert.equal(await drip(), answer);
      await deps.registry.release(net.account);
      net.poll = poll;
      net.wasm.delete(net.account);
      net.arrha.delete(net.account);
    }
  });

  for (const [behind, kept] of [
    [1, true],
    [0, false],
  ] as const) {
    it(`not there, says a node ${behind ? "behind" : "as new as"} the failure: ${kept ? "kept, then served" : "forgotten"}`, async () => {
      net.fate = { lands: true, loses: [] };
      net.wallet = () => ""; // this node shows no wallet
      net.pollStatus = "FAILED";
      net.nodeLedger = LATEST - behind;
      assert.equal(said(await ask()), "TX_FAILED");
      assert.equal(await deps.registry.sentByRelay(net.account), kept);
      assert.equal(await deps.registry.has(net.account), false, "nothing granted");
      FakeNetwork.prototype.wallet.call(net, net.account);
      net.fate = null;
      net.pollStatus = "SUCCESS";
      assert.equal(await drip(), kept ? "ok" : "FAUCET_WALLET_NOT_SPONSORED");
    });
  }

  for (const [why, blind] of [
    ["the node is behind", () => (net.nodeLedger = LATEST - 1)],
    ["the look failed", () => (net.contractAsOf = () => Promise.reject(new Error("timeout")))],
  ] as const) {
    it(`kept because ${why}, but no longer in flight: the next try goes out at once`, async () => {
      const wallet = net.wallet.bind(net);
      net.fate = { lands: true, loses: [] };
      net.wallet = () => ""; // this node shows no wallet
      net.pollStatus = "FAILED";
      blind();
      assert.equal(said(await ask()), "TX_FAILED");
      assert.equal(await deps.registry.sentByRelay(net.account), true, "kept");
      net.wallet = wallet;
      net.pollStatus = "SUCCESS";
      assert.equal(said(await ask()), "SUCCESS");
      assert.equal(net.sent.length, 2);
    });
  }

  it("an earlier deployment of ours is not forgotten when a later try is refused", async () => {
    net.fate = { lands: false, loses: ["send"] };
    assert.equal(said(await ask()), "PENDING");
    net.fate = null;
    t += SETTLED_MS;
    // It landed after all, but shows only after this try looked for it.
    net.simError = "ExistingValue";
    const simulate = net.simulate.bind(net);
    net.simulate = (...a: Parameters<typeof simulate>) => {
      net.wallet(net.account);
      return simulate(...a);
    };
    const r = await ask();
    assert.ok(r.ok && r.status === "EXISTS" && r.registered, said(r));
    net.simError = null;
    assert.equal(await drip(), "ok");
  });

  it("a wallet the relay never sent stays unknown when its own try is refused", async () => {
    net.simError = "ExistingValue";
    const simulate = net.simulate.bind(net);
    net.simulate = (...a: Parameters<typeof simulate>) => {
      net.wallet(net.account);
      return simulate(...a);
    };
    assert.equal(said(await ask()), "SIMULATION_ERROR");
    assert.equal(await drip(), "FAUCET_WALLET_NOT_SPONSORED");
  });
});

describe("sealed: a rule removal whose answer is lost is not paid for twice (L1)", () => {
  it("stays claimed until its time bound passes", async () => {
    const account = net.wallet();
    net.closedHold(account, 5);
    const remove = () => sponsorCall(dec(removeRule(account, 5)), meta, deps);
    net.fate = { lands: false, loses: ["send"] };
    assert.equal(said(await remove()), "PENDING");
    net.fate = null;
    assert.equal(said(await remove()), "REMOVAL_IN_FLIGHT");
    assert.equal(net.sent.length, 1);
    t += SETTLED_MS;
    assert.equal(said(await remove()), "SUCCESS");
  });

  it("goes at once when the network refused the first one", async () => {
    const account = net.wallet();
    net.closedHold(account, 5);
    const remove = () => sponsorCall(dec(removeRule(account, 5)), meta, deps);
    net.sendStatus = "ERROR";
    assert.equal(said(await remove()), "SUBMIT_REJECTED");
    net.sendStatus = "PENDING";
    assert.equal(said(await remove()), "SUCCESS");
  });
});

describe("sealed: an answer comes within 52 s, however slow every step was", () => {
  const cases = [0, 20_000, 41_000, 50_900].flatMap((sendMs) =>
    [0, 30_000, 46_000, 50_500].map((failsAt) => [sendMs, failsAt] as const),
  );
  for (const [sendMs, failsAt] of cases) {
    it(`a send of ${String(sendMs / 1000)} s, found failed after ${String(failsAt / 1000)} s, a look that never ends`, async () => {
      mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
      try {
        const slow = new FakeNetwork(cfg);
        const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
        const send = slow.send.bind(slow);
        slow.send = async (tx) => {
          await wait(sendMs);
          return send(tx);
        };
        let looks = 0;
        slow.poll = async (_hash: string, attempts = 0) => {
          looks += attempts;
          await wait(attempts * POLL_STEP_MS);
          // Failed as late as a look can say so: then the wallet is looked for.
          return Date.now() - from >= failsAt
            ? { status: "FAILED", ledger: LATEST }
            : { status: "NOT_FOUND" };
        };
        slow.overtaken = () => new Promise(() => undefined);
        const read = slow.contractWasmHash.bind(slow);
        slow.contractWasmHash = (c) => (looks > 0 ? new Promise(() => undefined) : read(c));
        const { now: _now, sleep: _sleep, ...rest } = deps;
        const from = Date.now();
        const ends: number[] = [];
        void sponsorCall(wallet, meta, { ...rest, network: slow }).then(() => {
          ends.push(Date.now() - from);
        });
        for (let i = 0; i < 700; i++) {
          for (let k = 0; k < 40; k++) await Promise.resolve();
          mock.timers.tick(100);
        }
        const [took = Infinity] = ends;
        assert.ok(took <= ANSWER_WITHIN_MS, `${String(took)} ms`);
        assert.equal(await deps.registry.has(net.account), false);
      } finally {
        mock.timers.reset();
      }
    });
  }
});

/** Runs `ask` on mock time; how long the answer took, and the answer. */
async function timed<T>(ask: () => Promise<T>): Promise<{ took: number; answer: T | undefined }> {
  const from = Date.now();
  const ends: { took: number; answer: T }[] = [];
  void ask().then((answer) => ends.push({ took: Date.now() - from, answer }));
  for (let i = 0; i < 900; i++) {
    for (let k = 0; k < 40; k++) await Promise.resolve();
    mock.timers.tick(100);
  }
  return ends[0] ?? { took: Infinity, answer: undefined };
}

describe("sealed: the checks before the lane share one limit (review, 25 Dec)", () => {
  /** Every read answers just inside its own limit; a contract read is two of them. */
  const slowReads = () => {
    const slow = new FakeNetwork(cfg);
    slow.usdcBalance = "10000";
    const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    const ledger = slow.latestLedger.bind(slow);
    slow.latestLedger = () => wait(9_900).then(ledger);
    const code = slow.contractWasmHash.bind(slow);
    slow.contractWasmHash = (c) => wait(9_900).then(() => code(c));
    const read = slow.read.bind(slow);
    slow.read = (...a) => wait(19_800).then(() => read(...a));
    return slow;
  };
  // A relay that just started has not checked its factory yet.
  const fresh = { ...cfg, rpcUrl: `${cfg.rpcUrl}/just-started` };

  for (const [name, call] of [
    ["a wallet", () => wallet],
    ["a removal", (account: string) => dec(removeRule(account, 5))],
  ] as const) {
    it(`${name}: refused in time, before anything is sent or counted`, async () => {
      mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
      try {
        const slow = slowReads();
        const account = slow.wallet();
        slow.closedHold(account, 5);
        const { now: _now, sleep: _sleep, ...rest } = deps;
        const d = { ...rest, config: fresh, network: slow };
        const { took, answer } = await timed(() => sponsorCall(call(account), meta, d));
        assert.ok(took <= ANSWER_WITHIN_MS, `${String(took)} ms`);
        assert.ok(answer);
        assert.equal(said(answer), "NETWORK_UNAVAILABLE");
        assert.equal(slow.sent.length, 0);
        assert.equal(await deps.limits.count(`relay:ip:${meta.ip}`, Date.now()), 0);
        assert.equal(await deps.registry.sentByRelay(net.account), false);
      } finally {
        mock.timers.reset();
      }
    });
  }

  it("the faucet too", async () => {
    mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
    try {
      const slow = slowReads();
      const account = slow.wallet();
      await deps.registry.add(account);
      const { now: _now, sleep: _sleep, ...rest } = deps;
      const d = { ...rest, config: fresh, network: slow };
      const { took, answer } = await timed(() => dripUsdc(account, meta, d));
      assert.ok(took <= ANSWER_WITHIN_MS, `${String(took)} ms`);
      assert.ok(answer);
      assert.equal(said(answer), "NETWORK_UNAVAILABLE");
      assert.equal(slow.sent.length, 0);
    } finally {
      mock.timers.reset();
    }
  });

  it("the faucet's own slow steps in the lane end in time as well", async () => {
    mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
    try {
      const slow = new FakeNetwork(cfg);
      const account = slow.wallet();
      await deps.registry.add(account);
      const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
      const code = slow.contractWasmHash.bind(slow);
      slow.contractWasmHash = (c) => wait(12_000).then(() => code(c));
      slow.classicBalance = () => wait(9_900).then(() => "0");
      slow.quoteXlm = () => wait(9_900).then(() => "1");
      const acc = slow.getAccount.bind(slow);
      slow.getAccount = (a) => wait(9_900).then(() => acc(a));
      const queue = new SponsorLane();
      void queue.run(() => wait(24_000));
      const { now: _now, sleep: _sleep, ...rest } = deps;
      const { took, answer } = await timed(() =>
        dripUsdc(account, meta, { ...rest, network: slow, queue }),
      );
      assert.ok(took <= ANSWER_WITHIN_MS, `${String(took)} ms`);
      assert.ok(answer);
      assert.equal(said(answer), "NETWORK_BUSY");
      assert.equal(slow.sent.length, 0);
    } finally {
      mock.timers.reset();
    }
  });
});

describe("sealed: another process used the sequence number (filming, 25 Dec)", () => {
  const setup = () => {
    const net = new FakeNetwork(cfg);
    const polls: number[] = [];
    const poll = net.poll.bind(net);
    net.poll = (hash: string, attempts?: number) => {
      polls.push(attempts ?? 0);
      return poll(hash);
    };
    const deps: SponsorDeps = {
      config: cfg,
      sponsor,
      network: net,
      limits: new MemoryRateLimitStore(),
      registry: new MemoryWalletRegistry(),
      queue: new SponsorLane(),
    };
    return { net, deps, polls };
  };

  it("it can never land: said after a few looks, with the wallet's claim given back", async () => {
    const { net, deps, polls } = setup();
    net.pollStatus = "NOT_FOUND";
    net.gone = true;
    const call = dec(createWallet(cfg));
    const r = await sponsorCall(call, meta, deps);
    assert.ok(!r.ok);
    assert.equal(r.reason, "NOT_LANDED");
    assert.deepEqual(polls, [CHECK_AFTER_POLLS]);
    net.pollStatus = "SUCCESS";
    net.gone = false;
    const again = await sponsorCall(call, meta, deps);
    assert.ok(again.ok && again.status === "SUCCESS");
  });

  it("without that proof it stays PENDING, within the attempts planned", async () => {
    const { net, deps, polls } = setup();
    net.pollStatus = "NOT_FOUND";
    net.overtaken = () => Promise.reject(new Error("rpc down"));
    const r = await sponsorCall(dec(createWallet(cfg)), meta, deps);
    assert.ok(r.ok && r.status === "PENDING");
    assert.ok(polls.length > 1);
    const planned = polls.reduce((a, b) => a + b, 0);
    assert.ok(planned <= pollAttempts(0, 0));
  });

  it("proof: the number is used, and a node as new as that does not know the transaction", async () => {
    const net = new RpcNetwork("https://rpc.invalid", "https://horizon.invalid", "test");
    const inner = "cd".repeat(32);
    const answers = {
      seq: 7n,
      seenAt: 100,
      status: "NOT_FOUND",
      inner: "NOT_FOUND",
      askedAt: 100,
      oldest: 90,
    };
    const server = {
      getLedgerEntries: () =>
        Promise.resolve({
          latestLedger: answers.seenAt,
          entries: [{ val: { type: "account", account: { seqNum: answers.seq } } }],
        }),
      getTransaction: (hash: string) =>
        Promise.resolve({
          status: hash === inner ? answers.inner : answers.status,
          latestLedger: answers.askedAt,
          oldestLedger: answers.oldest,
        }),
    };
    Object.assign(net, { server });
    const source = sponsor.publicKey();
    const gone = () =>
      net.overtaken({ hashes: ["ab".repeat(32), inner], source, sequence: "7", ledger: 95 });
    assert.equal(await gone(), 100);
    for (const [doubt, why] of [
      [{ askedAt: 99 }, "a node that is behind"],
      [{ status: "SUCCESS" }, "it landed"],
      [{ inner: "SUCCESS" }, "the fee bump's inner transaction landed without it"],
      [{ seq: 6n }, "the number is still free"],
      [{ oldest: 96 }, "the node forgot the ledgers since the send"],
      [{ oldest: undefined }, "the node does not say how far back it knows"],
    ] as const) {
      const before = { ...answers };
      Object.assign(answers, doubt);
      assert.equal(await gone(), null, why);
      Object.assign(answers, before);
    }
  });

  it("a fee bump is looked up by both hashes, from the ledger read before the send", async () => {
    const { net, deps } = setup();
    net.pollStatus = "NOT_FOUND";
    net.gone = true;
    net.minResourceFee = "9000000000";
    const top = MAX_FEE_CEILING_STROOPS;
    const rich = {
      ...cfg,
      feeCeilings: { ...cfg.feeCeilings, createWallet: top },
      relayLimits: { ...cfg.relayLimits, feeBudgetStroopsPerDay: 100 * top },
    };
    await sponsorCall(dec(createWallet(cfg)), meta, { ...deps, config: rich });
    const [tx] = net.sent;
    const [asked] = net.overtakenAsked;
    assert.ok(asked);
    const all = tx instanceof FeeBumpTransaction ? [tx, tx.innerTransaction] : [tx];
    assert.deepEqual(asked.hashes, all.map(hashOf));
    assert.equal(all.length, 2, "this call goes out as a fee bump");
    assert.equal(asked.ledger, LATEST);
  });

  it("a refused read says in the log which one it was, without the server's address", () => {
    const line = readFailure("simulate", new Error("connect https://secret.host/key failed"), 12);
    assert.equal(line, "simulate failed after 12 ms: connect <url> failed");
  });
});
