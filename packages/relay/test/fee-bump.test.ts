/** Calls dearer than one envelope can carry, and callers without usage limits (22 Dec 2026). */
import {
  Account,
  FeeBumpTransaction,
  Keypair,
  Networks,
  Operation,
  Transaction,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { decodeRelayBody, type DecodedCall } from "../src/allowlist.ts";
import { MAX_ENVELOPE_FEE_STROOPS } from "../src/assemble.ts";
import { MAX_FEE_CEILING_STROOPS, type RelayConfig } from "../src/config.ts";
import { dripUsdc, toUnits, type FaucetDeps } from "../src/faucet.ts";
import { MemoryRateLimitStore } from "../src/rate-limit.ts";
import { MemoryWalletRegistry } from "../src/registry.ts";
import { SponsorLane, sponsorCall } from "../src/sponsor.ts";
import {
  FakeNetwork,
  capture,
  contract,
  createWallet,
  gAddress,
  testConfig,
  toBody,
  type Call,
} from "./fixtures.ts";
import { mergeEnvelope, toAddress } from "../../../deploy/app/sponsor-refill.mjs";

const sponsor = Keypair.random();
const base = testConfig();
const top = MAX_FEE_CEILING_STROOPS;
const cfg: RelayConfig = {
  ...base,
  feeCeilings: { ...base.feeCeilings, createWallet: top, capture: top, faucetTransfer: top },
  relayLimits: { ...base.relayLimits, feeBudgetStroopsPerDay: 100 * top },
};
let net: FakeNetwork;
let deps: FaucetDeps;
beforeEach(() => {
  net = new FakeNetwork(cfg);
  deps = {
    config: cfg,
    sponsor,
    network: net,
    limits: new MemoryRateLimitStore(),
    registry: new MemoryWalletRegistry(),
    queue: new SponsorLane(),
    now: () => 5,
  };
});
const dec = (c: Call): DecodedCall => {
  const d = decodeRelayBody(toBody(c));
  assert.ok(d.ok);
  return d;
};
const reason = (r: { ok: boolean; reason?: string }) => (r.ok ? "ALLOWED" : r.reason);

describe("a call that costs more than one envelope can carry", () => {
  it("goes out in a fee bump that offers exactly the simulated cost, both signed by the sponsor", async () => {
    net.minResourceFee = "9000000000"; // 900 XLM
    const call = createWallet(cfg);
    const r = await sponsorCall(dec(call), { ip: "a" }, deps);
    assert.ok(r.ok, reason(r));
    const [tx] = net.sent;
    assert.ok(tx instanceof FeeBumpTransaction);
    assert.equal(tx.fee, "9000000200");
    assert.equal(tx.feeSource, sponsor.publicKey());
    const inner = tx.innerTransaction;
    assert.equal(inner.fee, "100");
    assert.equal(inner.source, sponsor.publicKey());
    assert.equal(inner.signatures.length, 1);
    const [op] = inner.operations;
    assert.ok(op?.type === "invokeHostFunction");
    assert.equal(op.auth?.[0]?.toXdr("base64"), call.auth[0]?.toXdr("base64"));
  });

  it("stays a plain transaction up to the envelope's limit", async () => {
    net.minResourceFee = String(MAX_ENVELOPE_FEE_STROOPS - 100n);
    assert.ok((await sponsorCall(dec(createWallet(cfg)), { ip: "a" }, deps)).ok);
    assert.ok(net.sent[0] instanceof Transaction);
    net.minResourceFee = String(MAX_ENVELOPE_FEE_STROOPS - 99n);
    assert.ok((await sponsorCall(dec(createWallet(cfg)), { ip: "a" }, deps)).ok);
    assert.ok(net.sent[1] instanceof FeeBumpTransaction);
  });

  it("is still refused over the ceiling, with nothing sent", async () => {
    net.minResourceFee = String(top - 100);
    const r = await sponsorCall(dec(createWallet(cfg)), { ip: "a" }, deps);
    assert.equal(reason(r), "FEE_OVER_CEILING");
    assert.equal(net.sent.length, 0);
  });
});

describe("a call that touches archived entries (a hold or wallet older than 7 days)", () => {
  // Protocol 23 restores them within the call, but only if the transaction names them.
  for (const [kind, fee] of [
    ["plain", "50000"],
    ["fee-bumped", "9000000000"],
  ] as const) {
    it(`is sent with the entries to restore, ${kind}`, async () => {
      const account = net.wallet();
      const merchant = gAddress();
      net.hold(account, 3, merchant);
      net.simArchived = [0, 2];
      net.minResourceFee = fee;
      const r = await sponsorCall(dec(capture(cfg, account, merchant)), { ip: "a" }, deps);
      assert.ok(r.ok, reason(r));
      const [sent] = net.sent;
      assert.ok(sent);
      const inner = sent instanceof FeeBumpTransaction ? sent.innerTransaction : sent;
      const env = xdr.TransactionEnvelope.fromXdr(inner.toXdr(), "base64");
      assert.ok(env.type === "envelopeTypeTx");
      const ext = env.v1.tx.ext;
      assert.ok(ext.type === "sorobanData" && ext.sorobanData.ext.type === "resourceExt");
      assert.deepEqual(ext.sorobanData.ext.resourceExt.archivedSorobanEntries, [0, 2]);
    });
  }
});

describe("a caller without usage limits (a hackathon jury's code)", () => {
  it("passes the hourly limits that stop everyone else, and leaves theirs untouched", async () => {
    const account = net.wallet();
    const merchant = gAddress();
    net.hold(account, 3, merchant);
    const call = dec(capture(cfg, account, merchant));
    const n = cfg.relayLimits.perWalletPerHour + 3;
    for (let i = 0; i < n; i++)
      assert.ok((await sponsorCall(call, { ip: "a", unmetered: true }, deps)).ok);
    for (let i = 0; i < cfg.relayLimits.perWalletPerHour; i++)
      assert.ok((await sponsorCall(call, { ip: "a" }, deps)).ok);
    assert.equal(reason(await sponsorCall(call, { ip: "a" }, deps)), "RATE_LIMIT_WALLET");
  });

  it("still meets the chain checks and the daily fee budget", async () => {
    const stranger = dec(capture(cfg, contract(), gAddress()));
    assert.equal((await sponsorCall(stranger, { ip: "a", unmetered: true }, deps)).ok, false);
    const poor = {
      ...deps,
      config: { ...cfg, relayLimits: { ...cfg.relayLimits, feeBudgetStroopsPerDay: 60_000 } },
    };
    assert.ok((await sponsorCall(dec(createWallet(cfg)), { ip: "a", unmetered: true }, poor)).ok);
    const r = await sponsorCall(dec(createWallet(cfg)), { ip: "a", unmetered: true }, poor);
    assert.equal(reason(r), "FEE_BUDGET_EXHAUSTED");
  });

  it("faucet: any number of wallets and top-ups at once, but a full wallet gets nothing", async () => {
    net.usdcBalance = "100000";
    const free = { ip: "a", unmetered: true };
    let w = "";
    for (let i = 0; i < cfg.faucet.totalPerDay + 2; i++) {
      w = net.wallet();
      await deps.registry.add(w);
      const r = await dripUsdc(w, free, deps);
      assert.ok(r.ok, reason(r));
    }
    for (let i = 0; i < 3; i++) {
      net.walletUsdc.set(w, toUnits("1"));
      assert.ok((await dripUsdc(w, free, deps)).ok);
    }
    net.walletUsdc.set(w, toUnits("200"));
    assert.equal(reason(await dripUsdc(w, free, deps)), "FAUCET_ALREADY_GIVEN");
  });
});

describe("deploy/app/sponsor-refill.mjs", () => {
  it("builds the same merge envelope as the SDK", async () => {
    const { createPrivateKey } = await import("node:crypto");
    const from = Keypair.random();
    const to = Keypair.random().publicKey();
    const pub = Buffer.from(from.rawPublicKey());
    const secret = createPrivateKey({
      key: Buffer.concat([
        Buffer.from("302e020100300506032b657004220420", "hex"),
        Buffer.from(from.rawSecretKey()),
      ]),
      format: "der",
      type: "pkcs8",
    });
    assert.equal(toAddress(pub), from.publicKey());
    const tx = new TransactionBuilder(new Account(from.publicKey(), "41"), {
      fee: "1000",
      networkPassphrase: Networks.TESTNET,
      timebounds: { minTime: 0, maxTime: 1_900_000_000 },
    })
      .addOperation(Operation.accountMerge({ destination: to }))
      .build();
    tx.sign(from);
    assert.equal(mergeEnvelope(pub, secret, 42n, to, 1_900_000_000), tx.toXdr());
  });
});
