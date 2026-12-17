import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { Keypair, Networks, TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";
import { decodeRelayBody, type Decoded } from "../src/allowlist.ts";
import { MemoryRateLimitStore } from "../src/rate-limit.ts";
import { sponsorCall, type SponsorDeps } from "../src/sponsor.ts";
import {
  FakeNetwork,
  LATEST,
  addHoldRule,
  capture,
  contract,
  createWallet,
  executeTransfer,
  gAddress,
  invoke,
  release,
  removeRule,
  testConfig,
  toBody,
  u32,
  type Call,
} from "./fixtures.ts";

const cfg = testConfig();
let net: FakeNetwork;
let deps: SponsorDeps;
const sponsor = Keypair.random();
const meta = { ip: "203.0.113.7" };

const dec = (c: Call): Decoded => {
  const d = decodeRelayBody(toBody(c));
  assert.ok(!("ok" in d));
  return d as Decoded;
};

beforeEach(() => {
  net = new FakeNetwork(cfg);
  deps = { config: cfg, sponsor, network: net, limits: new MemoryRateLimitStore(), now: () => 1_000_000 };
});

describe("sponsorCall", () => {
  it("sponsors wallet creation: sponsor is source, signs, fee within ceiling, auth untouched", async () => {
    const call = createWallet(cfg);
    const r = await sponsorCall(dec(call), meta, deps);
    assert.equal(r.ok, true, r.ok ? "" : r.reason);
    assert.equal(net.sent.length, 1);
    const tx = net.sent[0] as Transaction;
    assert.equal(tx.source, sponsor.publicKey());
    assert.ok(BigInt(tx.fee) <= BigInt(cfg.feeCeilingStroops));
    assert.equal(tx.signatures.length, 1);
    assert.ok(sponsor.verify(Buffer.from(tx.hash()), Buffer.from(tx.signatures[0]!.signature.toBytes())));
    const op = tx.operations[0];
    assert.ok(op?.type === "invokeHostFunction");
    assert.equal(op.auth![0]!.toXdr("base64"), call.auth[0]!.toXdr("base64"));
    assert.ok(r.ok && r.status === "SUCCESS" && /^[0-9a-f]{64}$/.test(r.hash));
    assert.deepEqual(net.simModes, ["enforce"], "relay never lets simulation record new auth");
  });

  it("sponsors payer calls on a verified Arrha wallet", async () => {
    const account = net.wallet();
    for (const c of [addHoldRule(cfg, account), executeTransfer(cfg, account, gAddress()), removeRule(account)]) {
      const r = await sponsorCall(dec(c), meta, deps);
      assert.equal(r.ok, true, r.ok ? "" : r.reason);
    }
  });

  it("sponsors capture and release when the hold belongs to the merchant", async () => {
    const account = net.wallet();
    const merchant = gAddress();
    net.hold(account, 3, merchant);
    assert.equal((await sponsorCall(dec(capture(cfg, account, merchant)), meta, deps)).ok, true);
    assert.equal((await sponsorCall(dec(release(cfg, account, merchant)), meta, deps)).ok, true);
  });

  it("denies a wallet that does not run the kit wasm", async () => {
    const account = net.wallet();
    net.wasm.set(account, "00".repeat(32));
    const r = await sponsorCall(dec(removeRule(account)), meta, deps);
    assert.ok(!r.ok && r.code === "UNAUTHORIZED" && /wasm/.test(r.reason));
    assert.equal(net.sent.length, 0);
  });

  it("denies a kit wallet without the Arrha USDC guard", async () => {
    const account = net.wallet();
    net.guarded.delete(account);
    const r = await sponsorCall(dec(executeTransfer(cfg, account, gAddress())), meta, deps);
    assert.ok(!r.ok && /guard/.test(r.reason));
  });

  it("denies capture without a hold, or by another merchant, or for another token", async () => {
    const account = net.wallet();
    const merchant = gAddress();
    let r = await sponsorCall(dec(capture(cfg, account, merchant)), meta, deps);
    assert.ok(!r.ok && /no such hold/.test(r.reason));
    net.hold(account, 3, gAddress());
    r = await sponsorCall(dec(capture(cfg, account, merchant)), meta, deps);
    assert.ok(!r.ok && /merchant/.test(r.reason));
    net.hold(account, 3, merchant, contract());
    r = await sponsorCall(dec(release(cfg, account, merchant)), meta, deps);
    assert.ok(!r.ok && /USDC/.test(r.reason));
    assert.equal(net.sent.length, 0);
  });

  it("fails closed when chain state cannot be read", async () => {
    const account = net.wallet();
    net.readFails = true;
    const r = await sponsorCall(dec(removeRule(account)), meta, deps);
    assert.ok(!r.ok && r.code === "UNAVAILABLE");
  });

  it("denies when the resource fee is over the ceiling", async () => {
    net.minResourceFee = String(cfg.feeCeilingStroops + 1);
    const r = await sponsorCall(dec(createWallet(cfg)), meta, deps);
    assert.ok(!r.ok && r.code === "FEE_LIMIT_EXCEEDED");
    assert.equal(net.sent.length, 0);
  });

  it("denies when resource + inclusion fee is over the ceiling", async () => {
    net.minResourceFee = String(cfg.feeCeilingStroops - 50);
    const r = await sponsorCall(dec(createWallet(cfg)), meta, deps);
    assert.ok(!r.ok && r.code === "FEE_LIMIT_EXCEEDED");
  });

  it("honours a configured lower ceiling", async () => {
    deps.config = testConfig({ ...cfg, feeCeilingStroops: 10_000 });
    const r = await sponsorCall(dec(createWallet(deps.config)), meta, deps);
    assert.ok(!r.ok && r.code === "FEE_LIMIT_EXCEEDED");
  });

  it("returns SIMULATION_FAILED when the policy rejects in simulation", async () => {
    net.simError = "HostError: Error(Auth, InvalidAction)\nmore";
    const r = await sponsorCall(dec(createWallet(cfg)), meta, deps);
    assert.ok(!r.ok && r.code === "SIMULATION_FAILED" && r.reason === "HostError: Error(Auth, InvalidAction)");
  });

  it("reports on-chain failure", async () => {
    net.pollStatus = "FAILED";
    const r = await sponsorCall(dec(createWallet(cfg)), meta, deps);
    assert.ok(!r.ok && r.code === "ONCHAIN_FAILED");
  });

  it("denies before touching the network for non-allowlisted calls", async () => {
    const account = net.wallet();
    const r = await sponsorCall(dec(invoke(account, "upgrade", [], account)), meta, deps);
    assert.ok(!r.ok && r.code === "UNAUTHORIZED");
    assert.equal(net.simulated.length, 0);
  });

  it("denies auth that expires or lives too long against the live ledger", async () => {
    const account = net.wallet();
    net.latest = LATEST + 800; // entry signed for LATEST + 720 is now expired
    const r = await sponsorCall(dec(removeRule(account)), meta, deps);
    assert.ok(!r.ok && r.code === "INVALID_AUTH");
    net.latest = LATEST - 500; // same entry is now valid for 1220 ledgers
    const r2 = await sponsorCall(dec(removeRule(account)), meta, deps);
    assert.ok(!r2.ok && r2.code === "INVALID_AUTH");
  });

  it("rate limits per wallet", async () => {
    const account = net.wallet();
    for (let i = 0; i < cfg.relayLimits.perWalletPerHour; i++) {
      const r = await sponsorCall(dec(invoke(account, "remove_context_rule", [u32(i)], account)), { ip: `10.0.0.${i}` }, deps);
      assert.equal(r.ok, true);
    }
    const r = await sponsorCall(dec(removeRule(account)), { ip: "10.0.0.99" }, deps);
    assert.ok(!r.ok && r.code === "RATE_LIMITED");
    // another wallet is unaffected
    const other = net.wallet();
    assert.equal((await sponsorCall(dec(removeRule(other)), { ip: "10.0.0.99" }, deps)).ok, true);
  });

  it("rate limits per IP", async () => {
    for (let i = 0; i < cfg.relayLimits.perIpPerHour; i++) {
      assert.equal((await sponsorCall(dec(removeRule(net.wallet())), meta, deps)).ok, true);
    }
    const r = await sponsorCall(dec(removeRule(net.wallet())), meta, deps);
    assert.ok(!r.ok && r.code === "RATE_LIMITED");
    assert.equal((await sponsorCall(dec(removeRule(net.wallet())), { ip: "198.51.100.1" }, deps)).ok, true);
  });

  it("serializes concurrent submissions (distinct sequence numbers)", async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => sponsorCall(dec(removeRule(net.wallet())), { ip: String(Math.random()) }, deps)),
    );
    assert.ok(results.every((r) => r.ok));
    const seqs = net.sent.map((t) => (t as Transaction).sequence);
    assert.equal(new Set(seqs).size, 5);
  });

  it("re-encodes the signed envelope deterministically for the network", async () => {
    await sponsorCall(dec(createWallet(cfg)), meta, deps);
    const env = (net.sent[0] as Transaction).toXDR();
    const back = TransactionBuilder.fromXDR(env, Networks.TESTNET) as Transaction;
    assert.equal(back.source, sponsor.publicKey());
  });
});
