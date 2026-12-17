import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { Keypair, type Transaction } from "@stellar/stellar-sdk";
import { dripUsdc, fromUnits, toUnits, type FaucetDeps } from "../src/faucet.ts";
import { createFaucetHandler, createRelayHandler } from "../src/handlers.ts";
import { MemoryRateLimitStore, hitAll } from "../src/rate-limit.ts";
import { parseEnvFile, loadConfig } from "../src/config.ts";
import { FakeNetwork, contract, removeRule, testConfig, toBody } from "./fixtures.ts";

const cfg = testConfig();
let net: FakeNetwork;
let deps: FaucetDeps;
const sponsor = Keypair.random();

beforeEach(() => {
  net = new FakeNetwork(cfg);
  deps = { config: cfg, sponsor, network: net, limits: new MemoryRateLimitStore(), now: () => 5_000 };
});

describe("units", () => {
  it("round-trips 7-decimal amounts", () => {
    assert.equal(toUnits("50"), 500_000_000n);
    assert.equal(toUnits("0.0000001"), 1n);
    assert.equal(fromUnits(2_000_000_000n), "200.0000000");
    assert.throws(() => toUnits("1.00000001"));
  });
});

describe("faucet", () => {
  it("refills via trustline + path payment when the sponsor has no USDC, then transfers to the wallet", async () => {
    const w = net.wallet();
    const r = await dripUsdc(w, { ip: "1.1.1.1" }, deps);
    assert.equal(r.ok, true, r.ok ? "" : r.reason);
    assert.equal(net.sent.length, 2);
    const refill = net.sent[0] as Transaction;
    assert.deepEqual(refill.operations.map((o) => o.type), ["changeTrust", "pathPaymentStrictReceive"]);
    const pp = refill.operations[1];
    assert.ok(pp?.type === "pathPaymentStrictReceive");
    assert.equal(pp.destAmount, "200.0000000");
    assert.equal(pp.sendMax, "500.0000000");
    assert.equal(pp.destination, sponsor.publicKey());
    const send = net.sent[1] as Transaction;
    assert.equal(send.operations[0]?.type, "invokeHostFunction");
    assert.ok(r.ok && r.refillHash);
  });

  it("skips the refill when the sponsor already holds enough", async () => {
    net.usdcBalance = "75.0000000";
    const r = await dripUsdc(net.wallet(), { ip: "1.1.1.1" }, deps);
    assert.ok(r.ok && !r.refillHash);
    assert.equal(net.sent.length, 1);
  });

  it("gives each wallet test USDC only once", async () => {
    net.usdcBalance = "1000";
    const w = net.wallet();
    assert.equal((await dripUsdc(w, { ip: "1.1.1.1" }, deps)).ok, true);
    const r = await dripUsdc(w, { ip: "2.2.2.2" }, deps);
    assert.ok(!r.ok && r.code === "RATE_LIMITED" && /already/.test(r.reason));
  });

  it("limits per IP per day and in total per day", async () => {
    net.usdcBalance = "100000";
    for (let i = 0; i < cfg.faucet.perIpPerDay; i++) assert.equal((await dripUsdc(net.wallet(), { ip: "1.1.1.1" }, deps)).ok, true);
    const r = await dripUsdc(net.wallet(), { ip: "1.1.1.1" }, deps);
    assert.ok(!r.ok && r.code === "RATE_LIMITED");
    for (let i = cfg.faucet.perIpPerDay; i < cfg.faucet.totalPerDay; i++) {
      assert.equal((await dripUsdc(net.wallet(), { ip: `9.9.9.${i}` }, deps)).ok, true);
    }
    const t = await dripUsdc(net.wallet(), { ip: "8.8.8.8" }, deps);
    assert.ok(!t.ok && /faucet limit/.test(t.reason));
  });

  it("refuses wallets that are not verified Arrha wallets", async () => {
    const r = await dripUsdc(contract(), { ip: "1.1.1.1" }, deps);
    assert.ok(!r.ok && r.code === "UNAUTHORIZED");
    assert.equal(net.sent.length, 0);
  });

  it("does not use up the wallet's one drip when the transfer fails", async () => {
    net.usdcBalance = "1000";
    const w = net.wallet();
    net.simError = "boom";
    assert.equal((await dripUsdc(w, { ip: "1.1.1.1" }, deps)).ok, false);
    net.simError = null;
    assert.equal((await dripUsdc(w, { ip: "1.1.1.1" }, deps)).ok, true);
  });
});

describe("rate limit store", () => {
  it("counts in a fixed window and resets", async () => {
    const s = new MemoryRateLimitStore();
    assert.equal((await s.hit("k", 2, 1000, 0)).allowed, true);
    assert.equal((await s.hit("k", 2, 1000, 10)).allowed, true);
    const blocked = await s.hit("k", 2, 1000, 20);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.retryAfterMs, 980);
    assert.equal((await s.hit("k", 2, 1000, 1000)).allowed, true);
  });
  it("hitAll counts all limits or none", async () => {
    const s = new MemoryRateLimitStore();
    await s.hit("b", 1, 1000, 0);
    const r = await hitAll(s, [{ key: "a", limit: 1, windowMs: 1000 }, { key: "b", limit: 1, windowMs: 1000 }], 0);
    assert.equal(r?.rule.key, "b");
    assert.equal((await s.hit("a", 1, 1000, 0)).allowed, true, "a was rolled back");
  });
  it("fails closed when the key table is full of live buckets", async () => {
    const s = new MemoryRateLimitStore(2);
    await s.hit("a", 5, 1000, 0);
    await s.hit("b", 5, 1000, 0);
    assert.equal((await s.hit("c", 5, 1000, 0)).allowed, false);
    assert.equal((await s.hit("c", 5, 1000, 1000)).allowed, true, "expired buckets are swept");
  });
});

describe("handlers", () => {
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    new Request("http://localhost/api/relay", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "1.2.3.4, 10.0.0.1", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });

  it("relay answers in smart-account-kit's RelayerClient shape", async () => {
    const h = createRelayHandler(deps);
    const res = await h(post(toBody(removeRule(net.wallet()))));
    assert.equal(res.status, 200);
    const j = (await res.json()) as { success: boolean; data: { hash: string } };
    assert.equal(j.success, true);
    assert.match(j.data.hash, /^[0-9a-f]{64}$/);
  });

  it("relay maps denials to status codes", async () => {
    const h = createRelayHandler(deps);
    let res = await h(post("{not json"));
    assert.equal(res.status, 400);
    res = await h(post({ func: "AAAA", auth: [] }));
    assert.equal(res.status, 400);
    const account = contract(); // not an Arrha wallet
    res = await h(post(toBody(removeRule(account))));
    assert.equal(res.status, 403);
    const j = (await res.json()) as { success: boolean; error: string; code: string };
    assert.deepEqual([j.success, j.code], [false, "UNAUTHORIZED"]);
    res = await h(new Request("http://localhost/api/relay"));
    assert.equal(res.status, 400);
  });

  it("refuses foreign origins when an allowlist is set", async () => {
    const h = createRelayHandler(deps, { allowedOrigins: ["https://arrha.app"] });
    const res = await h(post(toBody(removeRule(net.wallet())), { origin: "https://evil.example" }));
    assert.equal(res.status, 403);
  });

  it("refuses oversized bodies", async () => {
    const h = createRelayHandler(deps);
    const res = await h(post({ xdr: "A".repeat(300_000) }));
    assert.equal(res.status, 400);
  });

  it("faucet handler validates the address and returns 429 on repeat", async () => {
    net.usdcBalance = "1000";
    const h = createFaucetHandler(deps);
    let res = await h(post({ address: "GABC" }));
    assert.equal(res.status, 400);
    const w = net.wallet();
    res = await h(post({ address: w }));
    assert.equal(res.status, 200);
    res = await h(post({ address: w }));
    assert.equal(res.status, 429);
  });
});

describe("config", () => {
  it("parses env files without leaking comments", () => {
    const e = parseEnvFile('# c\nA=1\nB="two"\n  # D=3\n');
    assert.deepEqual(e, { A: "1", B: "two" });
  });
  it("is fail-closed without a policy id and testnet-only", () => {
    assert.throws(() => loadConfig({}));
    assert.throws(() =>
      loadConfig({ ARRHA_POLICY_ID: contract(), STELLAR_NETWORK_PASSPHRASE: "Public Global Stellar Network ; September 2015" }),
    );
    const c = loadConfig({ ARRHA_POLICY_ID: contract() });
    assert.equal(c.feeCeilingStroops, 1_000_000);
    assert.equal(c.usdcSacId, "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA");
  });
});
