/**
 * Sealed (docs/sealed-fixes.md, 25 Dec 2026): an RPC or Horizon that takes a request and never
 * answers. The relay's clients had no time limit, so one such call held the only sponsor lane for
 * 5 minutes and everyone behind it was told NETWORK_BUSY. These run the real Stellar SDK clients
 * against a local server that accepts and stays silent, with short limits.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  Account,
  Asset,
  BASE_FEE,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import { checkRelayCall, decodeRelayBody, type DecodedCall } from "../src/allowlist.ts";
import { dripUsdc, type FaucetDeps } from "../src/faucet.ts";
import { POLL_STEP_MS, RPC_TIMEOUT_MS, RpcNetwork, readAgain } from "../src/network.ts";
import { MemoryRateLimitStore } from "../src/rate-limit.ts";
import { MemoryWalletRegistry } from "../src/registry.ts";
import {
  ANSWER_WITHIN_MS,
  LANE_HOLD_MS,
  SUBMIT_WAIT_MS,
  SponsorLane,
  laneUntil,
  pollAttempts,
  sponsorCall,
} from "../src/sponsor.ts";
import { FakeNetwork, LATEST, createWallet, markCreated, testConfig, toBody } from "./fixtures.ts";

const LIMIT_MS = 150;
/** Far below the minutes a call without a limit takes, far above a busy machine's delay. */
const SOON_MS = 5_000;
const cfg = testConfig();
const sponsor = Keypair.random();
const meta = { ip: "203.0.113.7" };

/** How the local server behaves: it never answers, or stops in the middle of an answer. */
let behaviour: "silent" | "half" | "flaky" = "silent";
/** Requests the "flaky" server breaks off before it answers again, and what it was asked. */
let broken = 0;
const asked: string[] = [];
let server: Server;
let real: RpcNetwork;
before(async () => {
  server = createServer((req, res) => {
    if (behaviour === "silent") return;
    if (behaviour === "flaky") {
      let body = "";
      req.on("data", (d: Buffer) => (body += d.toString()));
      req.on("end", () => {
        const { id, method } = JSON.parse(body) as { id: unknown; method: string };
        asked.push(method);
        if (broken-- > 0) return req.socket.destroy();
        res.writeHead(200, { "content-type": "application/json" });
        const result = { entries: [], latestLedger: LATEST };
        return res.end(JSON.stringify({ jsonrpc: "2.0", id, result }));
      });
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.write('{"jsonrpc":');
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  real = new RpcNetwork(url, url, Networks.TESTNET, { timeoutMs: LIMIT_MS, allowHttp: true });
});
after(() => {
  server.closeAllConnections();
  server.close();
});

/** Fails, instead of waiting minutes, when `p` has not settled soon. */
async function soon<T>(p: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error("STILL WAITING"));
    }, SOON_MS);
  });
  return Promise.race([p, late]).finally(() => {
    clearTimeout(timer);
  });
}

const someTx = () => {
  const tx = new TransactionBuilder(new Account(sponsor.publicKey(), "1"), {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.bumpSequence({ bumpTo: "2" }))
    .setTimeout(60)
    .build();
  tx.sign(sponsor);
  return tx;
};
const usdc = new Asset("USDC", cfg.usdcIssuer);

describe("sealed: every call to the network has a time limit", () => {
  const calls: Record<string, () => Promise<unknown>> = {
    "a ledger read": () => real.latestLedger(),
    "an account read": () => real.getAccount(sponsor.publicKey()),
    "a simulation": () => real.simulate(someTx(), "record"),
    "a send": () => real.send(someTx()),
    "a Horizon account": () => real.classicBalance(sponsor.publicKey(), usdc),
    "a Horizon quote": () => real.quoteXlm(usdc, "1"),
  };
  for (const how of ["silent", "half"] as const) {
    for (const [name, call] of Object.entries(calls)) {
      it(`${name}, ${how === "silent" ? "never answered" : "answered by half"}`, async () => {
        behaviour = how;
        await assert.rejects(soon(call()), (e: Error) => e.message !== "STILL WAITING");
      });
    }
  }

  it("a lookup takes no longer than its attempts were planned for", async () => {
    behaviour = "silent";
    const url = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    const patient = new RpcNetwork(url, url, Networks.TESTNET, {
      timeoutMs: 60_000,
      allowHttp: true,
    });
    const from = Date.now();
    assert.deepEqual(await soon(patient.poll("ab".repeat(32), 1)), { status: "NOT_FOUND" });
    assert.ok(Date.now() - from < POLL_STEP_MS + 1_500);
  });

  it("no server-side or browser client in the repository is made without one", () => {
    const root = fileURLToPath(new URL("../../../", import.meta.url));
    const files = execFileSync(
      "git",
      ["ls-files", "packages/*/src/*.ts", "packages/relay/scripts/*.ts", "apps/web/src/*.ts"],
      { cwd: root, encoding: "utf8" },
    );
    let seen = 0;
    for (const f of files.split("\n").filter((x) => x && !x.endsWith(".test.ts"))) {
      const src = readFileSync(root + f, "utf8");
      for (const m of src.matchAll(/new (?:rpc|Horizon)\.Server\(/g)) {
        seen += 1;
        assert.match(src.slice(m.index, m.index + 300), /timeout/i, `${f}: no timeout`);
      }
    }
    assert.ok(seen >= 6, "the search still finds the clients");
  });
});

describe("sealed: a read that breaks once is asked again, a send never (filming, 25 Dec)", () => {
  let patient: RpcNetwork;
  beforeEach(() => {
    behaviour = "flaky";
    asked.length = 0;
    const url = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    patient = new RpcNetwork(url, url, Networks.TESTNET, { timeoutMs: 5_000, allowHttp: true });
  });

  it("a read survives two broken connections, and gives up after the third", async () => {
    broken = 2;
    const read = () => patient.contractWasmHash(cfg.factoryId);
    assert.equal(await read(), null);
    assert.equal(asked.length, 3);
    broken = 99;
    await assert.rejects(read());
    assert.equal(asked.length, 6);
  });

  it("a simulation survives one", async () => {
    broken = 1;
    await patient.simulate(someTx(), "record");
    assert.deepEqual(asked, ["simulateTransaction", "simulateTransaction"]);
  });

  it("a send is made once", async () => {
    broken = 1;
    await assert.rejects(patient.send(someTx()));
    assert.deepEqual(asked, ["sendTransaction"]);
  });

  it("a slow read is asked beside the first, and all tries stay within one limit", async () => {
    let calls = 0;
    const from = Date.now();
    const answer = await readAgain(
      () => (++calls === 1 ? new Promise<string>(() => undefined) : Promise.resolve("second")),
      RPC_TIMEOUT_MS,
    );
    assert.equal(answer, "second");
    assert.ok(Date.now() - from < RPC_TIMEOUT_MS - 2_000);
    await assert.rejects(readAgain(() => new Promise(() => undefined), 100));
  });
});

type Step = "getAccount" | "simulate" | "send" | "classicBalance";

/** The fake network, with one step going to the silent server through the real client. */
class PartlySilent extends FakeNetwork {
  silent: Step | null = null;
  /** Runs before each account read and simulation, to make them slow on the test's clock. */
  slow: () => void = () => undefined;

  override getAccount(a: string) {
    this.slow();
    return this.silent === "getAccount" ? real.getAccount(a) : super.getAccount(a);
  }
  override simulate(...a: Parameters<FakeNetwork["simulate"]>) {
    this.slow();
    return this.silent === "simulate" ? real.simulate(...a) : super.simulate(...a);
  }
  override send(tx: Parameters<FakeNetwork["send"]>[0]) {
    if (this.silent !== "send") return super.send(tx);
    this.sent.push(tx); // it left the relay
    return real.send(tx);
  }
  override classicBalance() {
    return this.silent === "classicBalance"
      ? real.classicBalance(sponsor.publicKey(), usdc)
      : super.classicBalance();
  }
}

describe("sealed: a silent network frees the sponsor's lane", () => {
  let t: number;
  let net: PartlySilent;
  let deps: FaucetDeps & { registry: MemoryWalletRegistry };
  beforeEach(() => {
    behaviour = "silent";
    t = 1_000;
    net = new PartlySilent(cfg);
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
  });
  const newWallet = (): { dec: DecodedCall; account: string } => {
    const dec = decodeRelayBody(toBody(createWallet(cfg)));
    assert.ok(dec.ok);
    const ok = checkRelayCall(dec, cfg, { latestLedger: LATEST, sponsor: sponsor.publicKey() });
    assert.ok(ok.ok);
    return { dec, account: ok.account };
  };
  const said = (r: { ok: true; status?: string } | { ok: false; reason: string }) =>
    r.ok ? (r.status ?? "ok") : r.reason;
  const served = async () =>
    said(await soon(sponsorCall(newWallet().dec, { ip: "198.51.100.9" }, deps)));

  for (const step of ["getAccount", "simulate"] as const) {
    it(`${step}: refused, nothing sent, the claim given back, the next one served`, async () => {
      const w = newWallet();
      net.silent = step;
      assert.equal(said(await soon(sponsorCall(w.dec, meta, deps))), "NETWORK_UNAVAILABLE");
      assert.equal(net.sent.length, 0);
      assert.equal(await deps.registry.sentByRelay(w.account), false);
      net.silent = null;
      assert.equal(await served(), "SUCCESS");
    });
  }

  it("send: PENDING with the hash, the claim kept, never sent twice, the next one served", async () => {
    const w = newWallet();
    net.silent = "send";
    net.pollStatus = "NOT_FOUND";
    const r = await soon(sponsorCall(w.dec, meta, deps));
    assert.ok(r.ok && r.status === "PENDING", said(r));
    const [tx] = net.sent;
    assert.ok(tx);
    assert.equal(r.hash, Buffer.from(tx.hash()).toString("hex"));
    assert.equal(await deps.registry.sentByRelay(w.account), true);
    net.silent = null;
    net.pollStatus = "SUCCESS";
    assert.equal(said(await soon(sponsorCall(w.dec, meta, deps))), "IN_FLIGHT");
    assert.equal(net.sent.length, 1);
    assert.equal(await served(), "SUCCESS");
  });

  it("the faucet: a silent Horizon is a refusal, a silent send is not given twice", async () => {
    const account = net.wallet();
    await markCreated(deps.registry, account);
    net.silent = "classicBalance";
    assert.equal(said(await soon(dripUsdc(account, meta, deps))), "FAUCET_REFILL_FAILED");
    assert.equal(net.sent.length, 0);
    net.silent = "send";
    const lost = await soon(dripUsdc(account, meta, deps));
    assert.equal(lost.ok, false);
    assert.equal(net.sent.length, 1);
    net.silent = null;
    const again = await soon(dripUsdc(account, meta, deps));
    assert.equal(again.ok, false, "it may have been sent, so not again");
    assert.equal(net.sent.length, 1);
    assert.equal(await served(), "SUCCESS");
  });

  it("answers that are only slow add up to the lane's own limit: nothing is signed after it", async () => {
    net.slow = () => (t += LANE_HOLD_MS / 2);
    const w = newWallet();
    assert.equal(said(await sponsorCall(w.dec, meta, deps)), "NETWORK_BUSY");
    assert.equal(net.sent.length, 0);
    assert.equal(await deps.registry.sentByRelay(w.account), false);
    const account = net.wallet();
    await markCreated(deps.registry, account);
    assert.equal(said(await dripUsdc(account, meta, deps)), "NETWORK_BUSY");
    assert.equal(net.sent.length, 0);
    net.slow = () => undefined;
    assert.equal(await served(), "SUCCESS");
  });

  it("the last turn still answers before nginx gives up", () => {
    const leave = laneUntil(0, SUBMIT_WAIT_MS);
    assert.ok(leave + RPC_TIMEOUT_MS <= ANSWER_WITHIN_MS);
    assert.equal(laneUntil(0, 0), LANE_HOLD_MS);
    assert.equal(pollAttempts(0, leave, leave), 1);
  });

  it("a request with no time left never takes a turn, even in a free lane", async () => {
    let ran = false;
    const task = () => Promise.resolve((ran = true));
    assert.equal(await new SponsorLane().runWithin(0, task, () => false), false);
    assert.equal(ran, false);
  });
});
