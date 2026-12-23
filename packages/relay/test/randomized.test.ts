/**
 * Inputs nobody wrote by hand. The deny matrix proves each refusal with a chosen example; here
 * every single bit of an allowed request is flipped, and hundreds of random network answers are
 * played through the pipeline. Seeded, so a run is the same everywhere.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { Keypair, type xdr } from "@stellar/stellar-sdk";
import {
  checkRelayCall,
  decodeRelayBody,
  type Action,
  type Allowed,
  type DecodedCall,
} from "../src/allowlist.ts";
import { MemoryRateLimitStore } from "../src/rate-limit.ts";
import { MemoryWalletRegistry } from "../src/registry.ts";
import { SqliteRateLimitStore, openRelayDb } from "../src/sqlite.ts";
import { FEE_BUDGET_KEY, SponsorLane, sponsorCall, type SponsorDeps } from "../src/sponsor.ts";
import {
  FakeNetwork,
  LATEST,
  addHoldRule,
  capture,
  contract,
  createWallet,
  executeTransfer,
  gAddress,
  release,
  removeRule,
  testConfig,
  toBody,
  type Call,
} from "./fixtures.ts";

const cfg = testConfig();
const sponsor = Keypair.random();
const ctx = { latestLedger: LATEST, sponsor: sponsor.publicKey() };

/** mulberry32: small and seeded. Returns a number in [0, 1). */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** `b64` with one bit flipped, for every bit. */
function* bitFlips(b64: string): Generator<string> {
  const raw = Buffer.from(b64, "base64");
  for (let bit = 0; bit < raw.length * 8; bit++) {
    const copy = Buffer.from(raw);
    const byte = bit >> 3;
    copy.writeUInt8(copy.readUInt8(byte) ^ (1 << (bit & 7)), byte);
    yield copy.toString("base64");
  }
}

const allow = (body: unknown): Allowed | null => {
  const call = decodeRelayBody(body);
  if (!call.ok) return null;
  const d = checkRelayCall(call, cfg, ctx);
  return d.ok ? d : null;
};

const account = contract();
const merchant = gAddress();
/** Every action whose call is authorized by an auth entry (all but the factory deployment). */
const authorized: readonly (readonly [Action, Call])[] = [
  ["addHold", addHoldRule(cfg, account)],
  ["capture", capture(cfg, account, merchant)],
  ["execute", executeTransfer(cfg, account, gAddress())],
  ["release", release(cfg, account, merchant)],
  ["removeRule", removeRule(account)],
];

describe("allowlist: one flipped bit", () => {
  for (const [action, call] of authorized) {
    it(`${action}: no other call passes under the same authorization`, () => {
      const body = toBody(call);
      assert.equal(allow(body)?.action, action, "the untouched request is allowed");
      let tried = 0;
      for (const func of bitFlips(body.func)) {
        tried++;
        const d = allow({ ...body, func });
        assert.equal(d, null, `allowed a call nobody authorized: ${func}`);
      }
      assert.ok(tried > 500, `only ${String(tried)} flips`);
    });

    it(`${action}: changed auth entries never change what is paid for`, () => {
      const body = toBody(call);
      let refused = 0;
      body.auth.forEach((whole, i) => {
        for (const flipped of bitFlips(whole)) {
          const auth = body.auth.map((a, j) => (j === i ? flipped : a));
          const d = allow({ func: body.func, auth });
          if (d === null) {
            refused++;
            continue;
          }
          // Still allowed (a nonce, say): the same call, and the chain checks still name
          // this wallet, so the network's own signature check decides.
          assert.equal(d.action, action);
          assert.equal(d.account, account);
          assert.equal(d.func.toXdr("base64"), body.func);
          assert.ok(d.checks.some((c) => c.kind === "arrhaWallet" && c.account === account));
          for (const c of d.checks) {
            // Rule 0 is the guard: it can never be the hold a call is paid for.
            if (c.kind === "hold" || c.kind === "closedHold") assert.notEqual(c.ruleId, 0);
          }
        }
      });
      assert.ok(refused > 100, `only ${String(refused)} refused`);
    });
  }

  it("createWallet: only the salt and the passkey can differ, never the factory or the call", () => {
    const body = toBody(createWallet(cfg));
    const before = allow(body);
    assert.equal(before?.action, "createWallet");
    for (const func of bitFlips(body.func)) {
      const d = allow({ ...body, func });
      if (d === null) continue;
      assert.equal(d.action, "createWallet");
      assert.notEqual(d.account, before.account, "another salt or passkey is another wallet");
      assert.ok(d.func.type === "hostFunctionTypeInvokeContract");
      const call: xdr.InvokeContractArgs = d.func.invokeContract;
      assert.equal(call.functionName.toString(), "deploy");
    }
  });
});

it("random JSON and random XDR bytes are refused, never thrown", () => {
  const r = rng(1);
  const junk = (depth: number): unknown => {
    const kind = Math.floor(r() * (depth > 3 ? 5 : 8));
    const text = () =>
      Buffer.from(Array.from({ length: Math.floor(r() * 60) }, () => Math.floor(r() * 256)));
    if (kind === 0) return null;
    if (kind === 1) return r() * 1e9;
    if (kind === 2) return text().toString("base64");
    if (kind === 3) return text().toString("latin1");
    if (kind === 4) return r() < 0.5;
    if (kind === 5) return Array.from({ length: Math.floor(r() * 5) }, () => junk(depth + 1));
    if (kind === 6) return { xdr: junk(depth + 1) };
    return { func: junk(depth + 1), auth: junk(depth + 1) };
  };
  for (let i = 0; i < 5_000; i++) assert.equal(allow(junk(0)), null);
});

describe("the sponsor's daily fee budget under random network answers", () => {
  const LIMIT = 6_000_000;
  const roomy = testConfig({
    ...cfg,
    relayLimits: {
      ...cfg.relayLimits,
      perWalletPerHour: 10_000,
      perIpPerHour: 10_000,
      globalPerHour: 10_000,
      failuresPerMinute: 10_000,
      feeBudgetStroopsPerDay: LIMIT,
    },
  });
  const setup = () => {
    const net = new FakeNetwork(roomy);
    let now = 1;
    const deps: SponsorDeps = {
      config: roomy,
      sponsor,
      network: net,
      limits: new MemoryRateLimitStore(),
      registry: new MemoryWalletRegistry(),
      queue: new SponsorLane(),
      now: () => now,
      sleep: (ms) => {
        now += ms;
        return Promise.resolve();
      },
    };
    const removal = (): DecodedCall => {
      const d = decodeRelayBody(toBody(net.removal()));
      assert.ok(d.ok);
      return d;
    };
    return { net, deps, removal };
  };

  it("is charged exactly the fees of accepted transactions and is never exceeded", async () => {
    const seen = new Map<string, number>();
    for (let seed = 0; seed < 20; seed++) {
      const r = rng(seed);
      const { net, deps, removal } = setup();
      let accepted = 0;
      for (let i = 0; i < 40; i++) {
        net.minResourceFee = String(1 + Math.floor(r() * 1_100_000)); // now and then over the ceiling
        net.simError = r() < 0.1 ? "HostError" : null;
        net.sendStatus = r() < 0.15 ? "TRY_AGAIN_LATER" : r() < 0.15 ? "ERROR" : "PENDING";
        net.pollStatus = r() < 0.2 ? "FAILED" : r() < 0.2 ? "NOT_FOUND" : "SUCCESS";
        const before = net.sent.length;
        const res = await sponsorCall(removal(), { ip: "203.0.113.7" }, deps);
        // A transaction the network took costs its fee whether it then succeeds or fails.
        const took = res.ok || res.reason === "TX_FAILED";
        if (took) {
          const tx = net.sent.at(-1);
          assert.ok(tx !== undefined && net.sent.length > before);
          accepted += Number(tx.fee);
        }
        const key = res.ok ? "ok" : res.reason;
        seen.set(key, (seen.get(key) ?? 0) + 1);
        const charged = await deps.limits.count(FEE_BUDGET_KEY, deps.now?.() ?? 0);
        assert.equal(charged, accepted, `seed ${String(seed)}, call ${String(i)}: ${key}`);
        assert.ok(charged <= LIMIT, `seed ${String(seed)}: ${String(charged)} over the budget`);
      }
    }
    for (const want of [
      "ok",
      "TX_FAILED",
      "FEE_BUDGET_EXHAUSTED",
      "FEE_OVER_CEILING",
      "NETWORK_BUSY",
      "SIMULATION_ERROR",
      "SUBMIT_REJECTED",
    ]) {
      assert.ok((seen.get(want) ?? 0) > 0, `never reached ${want}`);
    }
  });

  it("holds when many calls arrive at once", async () => {
    const { net, deps, removal } = setup();
    net.minResourceFee = "900000";
    const all = await Promise.all(
      Array.from({ length: 12 }, () => sponsorCall(removal(), { ip: "203.0.113.7" }, deps)),
    );
    const paid = net.sent.reduce((sum, tx) => sum + Number(tx.fee), 0);
    assert.equal(all.filter((x) => x.ok).length, 6);
    assert.ok(paid <= LIMIT, `${String(paid)} stroops offered`);
  });

  /** The network takes the transaction, or never sees it; either way the relay gets no answer. */
  const unanswered = (net: FakeNetwork, times: number, taken: boolean) => {
    const send = net.send.bind(net);
    net.send = async (tx) => {
      if (times <= 0) return send(tx);
      times -= 1;
      if (taken) await send(tx);
      throw new Error("socket hang up");
    };
  };
  const budget = (deps: SponsorDeps) =>
    deps.limits.count(FEE_BUDGET_KEY, deps.now?.() ?? Number.NaN);
  const FEE = 50_100; // FakeNetwork's resource fee and the inclusion bid
  const ip = { ip: "203.0.113.7" };

  it("a transaction whose send was never answered stays charged", async () => {
    for (const taken of [true, false]) {
      const { net, deps, removal } = setup();
      unanswered(net, 1, taken);
      const r = await sponsorCall(removal(), ip, deps);
      assert.equal(r.ok ? "ok" : r.reason, "NETWORK_UNAVAILABLE");
      assert.equal(await budget(deps), FEE, `taken: ${String(taken)}`);
    }
  });

  it("sending again and building again count the fee once", async () => {
    for (const script of [
      ["TRY_AGAIN_LATER", "TRY_AGAIN_LATER"],
      ["txBadSeq", "txBadSeq"],
      ["TRY_AGAIN_LATER", "txBadSeq", "TRY_AGAIN_LATER"],
    ] as const) {
      const { net, deps, removal } = setup();
      net.sendScript.push(...script);
      const r = await sponsorCall(removal(), ip, deps);
      assert.ok(r.ok, script.join());
      assert.equal(net.sent.length, script.length + 1);
      assert.equal(await budget(deps), FEE, script.join());

      // The same, but the last answer is lost: still once.
      const lost = setup();
      lost.net.sendScript.push(...script);
      const send = lost.net.send.bind(lost.net);
      lost.net.send = (tx) =>
        lost.net.sent.length < script.length ? send(tx) : Promise.reject(new Error("timeout"));
      const again = await sponsorCall(lost.removal(), ip, lost.deps);
      assert.equal(again.ok ? "ok" : again.reason, "NETWORK_UNAVAILABLE");
      assert.equal(await budget(lost.deps), FEE, `${script.join()}, then lost`);
    }
  });

  it("an outage without a working RPC charges nothing", async () => {
    const { net, deps, removal } = setup();
    const call = removal();
    net.latestFails = true;
    for (let i = 0; i < 50; i++) assert.equal((await sponsorCall(call, ip, deps)).ok, false);
    assert.equal(await budget(deps), 0);
  });

  it("sends lost all day fill the budget once, and the next day starts at zero", async () => {
    const day = 24 * 3_600_000;
    const dir = mkdtempSync(join(tmpdir(), "arrha-budget-"));
    const db = openRelayDb(join(dir, "relay.db"));
    for (const limits of [new MemoryRateLimitStore(), new SqliteRateLimitStore(db)]) {
      const { net, deps: base, removal } = setup();
      let now = 1;
      const deps: SponsorDeps = { ...base, limits, now: () => now };
      net.minResourceFee = "900000";
      unanswered(net, 1_000, false);
      const reasons: string[] = [];
      for (let i = 0; i < 24; i++) {
        const r = await sponsorCall(removal(), ip, deps);
        reasons.push(r.ok ? "ok" : r.reason);
        now += day / 24 - 1; // the last one is lost moments before the window ends
      }
      assert.equal(reasons.filter((x) => x === "NETWORK_UNAVAILABLE").length, 6);
      assert.ok(reasons.slice(6).every((x) => x === "FEE_BUDGET_EXHAUSTED"));
      assert.ok((await budget(deps)) <= LIMIT);

      now = 1 + day;
      assert.equal(await budget(deps), 0, "yesterday's reservations are gone");
      net.send = FakeNetwork.prototype.send.bind(net);
      assert.ok((await sponsorCall(removal(), ip, deps)).ok);
      assert.equal(await budget(deps), 900_100);
    }
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
});
