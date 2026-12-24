/** Faucet, rate-limit store, HTTP handlers and config behaviour. */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { Keypair, type FeeBumpTransaction, type Transaction } from "@stellar/stellar-sdk";
import { z } from "zod";
import {
  DEFAULT_FEE_CEILING_STROOPS,
  allowedOrigins,
  loadConfig,
  loadSponsor,
  parseEnvFile,
  readEnv,
  TESTNET_FACTORY_ID,
  TESTNET_POLICY_ID,
} from "../src/config.ts";
import { RelayConfigError, deny } from "../src/errors.ts";
import {
  XLM_BUDGET_KEY,
  dripUsdc,
  faucetRules,
  fromUnits,
  toUnits,
  topUpAmount,
  walletKey,
  topUpRules,
  type FaucetDeps,
} from "../src/faucet.ts";
import {
  createFaucetHandler,
  createRelayHandler,
  clientIp,
  ipBucket,
  SHARED_IP,
  MAX_BODY_BYTES,
  type RelayLog,
  deniedResponse,
} from "../src/handlers.ts";
import { MemoryWalletRegistry } from "../src/registry.ts";
import { MemoryRateLimitStore, hitAll, undoAll } from "../src/rate-limit.ts";
import { SponsorLane } from "../src/sponsor.ts";
import { FakeNetwork, contract, markCreated, removeRule, testConfig, toBody } from "./fixtures.ts";

const cfg = testConfig();
const sponsor = Keypair.random();
let net: FakeNetwork;
let deps: FaucetDeps;

const isTx = (t: Transaction | FeeBumpTransaction | undefined): t is Transaction =>
  t !== undefined && "operations" in t;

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

describe("units", () => {
  it("round-trips 7-decimal amounts", () => {
    assert.equal(toUnits("50"), 500_000_000n);
    assert.equal(toUnits("0.0000001"), 1n);
    assert.equal(fromUnits(2_000_000_000n), "200.0000000");
    assert.equal(fromUnits(1n), "0.0000001");
    assert.throws(() => toUnits("1.00000001"), RangeError);
    assert.throws(() => toUnits("-1"), RangeError);
  });
});

/** A verified Arrha wallet deployed through the relay. */
const sw = (): Promise<string> => markCreated(deps.registry, net.wallet());

describe("faucet", () => {
  it("with no USDC: quotes, adds the trustline, buys at quote + 1 %, then transfers", async () => {
    const r = await dripUsdc(await sw(), { ip: "1.1.1.1" }, deps);
    assert.ok(r.ok, r.ok ? "" : r.reason);
    assert.ok(r.refillHash !== undefined);
    assert.deepEqual(net.quotes, ["200.0000000"]);
    const [refill, send] = net.sent;
    assert.ok(isTx(refill) && isTx(send));
    assert.deepEqual(
      refill.operations.map((o) => o.type),
      ["changeTrust", "pathPaymentStrictReceive"],
    );
    const pp = refill.operations[1];
    assert.ok(pp?.type === "pathPaymentStrictReceive");
    assert.equal(pp.destAmount, "200.0000000");
    assert.equal(pp.sendMax, "88.8800001", "quote 88 XLM + 1 % + 1 stroop");
    assert.equal(pp.destination, sponsor.publicKey());
    assert.equal(send.operations[0]?.type, "invokeHostFunction");
    assert.deepEqual(net.simModes, ["record"], "the faucet records only the sponsor's own auth");
  });

  it("sendMax never exceeds the price cap even with slippage", async () => {
    net.dexPrice = "2"; // exactly at the cap
    assert.ok((await dripUsdc(await sw(), { ip: "1.1.1.1" }, deps)).ok);
    const pp = isTx(net.sent[0]) ? net.sent[0].operations[1] : undefined;
    assert.ok(pp?.type === "pathPaymentStrictReceive");
    assert.equal(pp.sendMax, "400.0000000");
  });

  it("refuses to buy above the price cap and sends nothing", async () => {
    net.dexPrice = "2.0000001";
    const r = await dripUsdc(await sw(), { ip: "1.1.1.1" }, deps);
    assert.equal(r.ok ? "ALLOWED" : r.reason, "FAUCET_PRICE_TOO_HIGH");
    assert.equal(net.sent.length, 0);
  });

  it("refills count against the daily XLM budget", async () => {
    const budget = { ...cfg.faucet, xlmBudgetPerDay: "100" };
    const d = { ...deps, config: testConfig({ ...cfg, faucet: budget }) };
    net.usdcBalance = "0";
    assert.ok((await dripUsdc(await sw(), { ip: "1.1.1.1" }, d)).ok, "one drip: 22.22 XLM");
    net.usdcBalance = "0"; // pretend it is gone again
    const r = await dripUsdc(await sw(), { ip: "1.1.1.2" }, d);
    assert.equal(r.ok ? "ALLOWED" : r.reason, "FAUCET_XLM_BUDGET", "77.78 left < 100 at the cap");
  });

  it("shrinks the refill batch so it fits the budget even at the price cap", async () => {
    // 250 XLM a day at up to 2 XLM/USDC covers 2 drips of 50, not the configured 4.
    const budget = { ...cfg.faucet, xlmBudgetPerDay: "250" };
    const d = { ...deps, config: testConfig({ ...cfg, faucet: budget }) };
    net.dexPrice = "1.9";
    assert.ok((await dripUsdc(await sw(), { ip: "1.1.1.1" }, d)).ok);
    assert.deepEqual(net.quotes, ["100.0000000"]);
  });

  it("the config refuses a budget that cannot buy one drip at the cap", () => {
    assert.throws(() => testConfig({ ...cfg, faucet: { ...cfg.faucet, xlmBudgetPerDay: "99" } }));
  });

  it("keeps the XLM spend charged when the refill was accepted but not confirmed", async () => {
    net.pollStatus = "NOT_FOUND";
    const r = await dripUsdc(await sw(), { ip: "1.1.1.1" }, deps);
    assert.equal(r.ok ? "ALLOWED" : r.reason, "FAUCET_REFILL_FAILED");
    assert.equal(await deps.limits.count(XLM_BUDGET_KEY, 1), Number(toUnits("88.8800001")));
  });

  it("gives the XLM spend back when the refill was never accepted", async () => {
    net.sendStatus = "ERROR";
    const r = await dripUsdc(await sw(), { ip: "1.1.1.1" }, deps);
    assert.equal(r.ok ? "ALLOWED" : r.reason, "FAUCET_REFILL_FAILED");
    assert.equal(await deps.limits.count(XLM_BUDGET_KEY, 1), 0);
  });

  it("with a trustline but low balance: buys without a new trustline", async () => {
    net.usdcBalance = "10";
    assert.ok((await dripUsdc(await sw(), { ip: "1.1.1.1" }, deps)).ok);
    const [refill] = net.sent;
    assert.ok(isTx(refill));
    assert.deepEqual(
      refill.operations.map((o) => o.type),
      ["pathPaymentStrictReceive"],
    );
  });

  it("with enough USDC: no refill", async () => {
    net.usdcBalance = "75.0000000";
    const r = await dripUsdc(await sw(), { ip: "1.1.1.1" }, deps);
    assert.ok(r.ok && r.refillHash === undefined);
    assert.equal(net.sent.length, 1);
    assert.equal(net.quotes.length, 0);
  });

  it("a registered address that is not an Arrha wallet is refused after the chain check", async () => {
    const fake = await markCreated(deps.registry, contract());
    const r = await dripUsdc(fake, { ip: "1.1.1.1" }, deps);
    assert.equal(r.ok ? "ALLOWED" : r.reason, "NOT_ARRHA_WALLET");
    assert.equal(net.sent.length, 0);
  });

  it("junk cannot lock real users out: random addresses spend no daily quota", async () => {
    // Default config: no trusted proxy, everyone shares one IP bucket.
    let t = 1;
    const d = { ...deps, config: testConfig({ ...cfg, trustedProxyHops: 0 }), now: () => t };
    for (let i = 0; i < 50; i++) {
      const r = await dripUsdc(contract(), { ip: "shared" }, d);
      assert.ok(!r.ok && ["FAUCET_WALLET_NOT_SPONSORED", "RATE_LIMIT_FAILURES"].includes(r.reason));
    }
    assert.equal(await deps.limits.count("faucet:ip:shared", t), 0);
    assert.equal(await deps.limits.count("faucet:total", t), 0);
    t += 60_001;
    const legit = await dripUsdc(await sw(), { ip: "shared" }, d);
    assert.ok(legit.ok, legit.ok ? "" : legit.reason);
    assert.equal(net.sent.length > 0, true);
  });

  it("refuses Arrha wallets that were not deployed through the relay", async () => {
    net.usdcBalance = "1000";
    const r = await dripUsdc(net.wallet(), { ip: "1.1.1.1" }, deps);
    assert.equal(r.ok ? "ALLOWED" : r.reason, "FAUCET_WALLET_NOT_SPONSORED");
    assert.equal(net.sent.length, 0);
  });

  it("a failed drip uses up no allowance", async () => {
    net.usdcBalance = "1000";
    const w = await sw();
    net.simError = "boom";
    assert.equal((await dripUsdc(w, { ip: "1.1.1.1" }, deps)).ok, false);
    net.simError = null;
    assert.ok((await dripUsdc(w, { ip: "1.1.1.1" }, deps)).ok);
  });

  it("rules name their refusal reasons, IP first", () => {
    assert.deepEqual(
      faucetRules(cfg, "C", "ip").map((r) => r.reason),
      ["FAUCET_LIMIT_IP", "FAUCET_LIMIT_TOTAL", "FAUCET_ALREADY_GIVEN"],
    );
  });
});

describe("faucet top-up (Android QA, 22 Dec: the repeat demo dead end)", () => {
  // The live amounts: 250 per drip, a top-up below 200, once per 6 h.
  const live = testConfig({
    ...cfg,
    faucet: { ...cfg.faucet, amount: "250", topUpBelow: "200", topUpEveryHours: 6 },
  });
  const HOUR = 3_600_000;
  let t = 5;
  let d: FaucetDeps;
  beforeEach(() => {
    t = 5;
    net.usdcBalance = "10000";
    d = { ...deps, config: live, now: () => t };
  });
  const drip = (w: string) => dripUsdc(w, { ip: "1.1.1.1" }, d);
  it("eligible: a wallet down to 110 after a demo is topped back up to 250", async () => {
    const w = await sw();
    assert.ok((await drip(w)).ok);
    net.walletUsdc.set(w, toUnits("110"));
    t += HOUR;
    const r = await drip(w);
    assert.ok(r.ok, r.ok ? "" : r.reason);
    // The transfer is the same amount: 140, back to 250.
    assert.equal(r.amount, "140");
  });

  it("too soon: a second top-up within 6 h is refused and sends nothing", async () => {
    const w = await sw();
    assert.ok((await drip(w)).ok);
    net.walletUsdc.set(w, toUnits("100"));
    assert.ok((await drip(w)).ok);
    const sent = net.sent.length;
    t += 5 * HOUR;
    const r = await drip(w);
    assert.equal(r.ok ? "ALLOWED" : r.reason, "FAUCET_TOPUP_TOO_SOON");
    assert.equal(net.sent.length, sent);
    t += 2 * HOUR;
    assert.ok((await drip(w)).ok, "allowed again after 6 h");
  });

  it("a transfer whose answer is lost uses the allowances up, and a retry tops up what is missing", async () => {
    const send = net.send.bind(net);
    const poll = net.poll.bind(net);
    const lostSend = async (tx: Parameters<typeof send>[0]) => {
      await poll((await send(tx)).hash); // it lands, unseen by the relay
      throw new Error("socket hang up");
    };
    const lostPoll = async (hash: string) => {
      await poll(hash);
      throw new Error("socket hang up");
    };
    for (const which of ["send", "poll"] as const) {
      const w = await sw();
      const ip = `faucet:ip:${which}`;
      const ask = () => dripUsdc(w, { ip: which }, d);
      if (which === "send") net.send = lostSend;
      else net.poll = lostPoll;
      const r = await ask();
      assert.equal(r.ok ? "ALLOWED" : r.reason, "NETWORK_UNAVAILABLE");
      assert.equal(await d.limits.count(walletKey(w), t), 1, which);
      assert.equal(await d.limits.count(ip, t), 1, which);

      // It had landed: the wallet has its 250, and asking again sends nothing.
      net.send = send;
      net.poll = poll;
      net.walletUsdc.set(w, toUnits("250"));
      const sent = net.sent.length;
      const again = await ask();
      assert.equal(again.ok ? "ALLOWED" : again.reason, "FAUCET_ALREADY_GIVEN");
      assert.equal(net.sent.length, sent);

      // Had it not landed, the same request fills the empty wallet once.
      net.walletUsdc.set(w, 0n);
      const top = await ask();
      assert.equal(top.ok ? top.amount : top.reason, "250");
      const third = await ask();
      assert.equal(third.ok ? "ALLOWED" : third.reason, "FAUCET_TOPUP_TOO_SOON");
    }
  });

  it("a lost top-up answer uses the top-up up", async () => {
    const w = await sw();
    assert.ok((await drip(w)).ok);
    net.walletUsdc.set(w, toUnits("110"));
    const send = net.send.bind(net);
    net.send = () => Promise.reject(new Error("timeout"));
    assert.equal((await drip(w)).ok, false);
    net.send = send;
    const r = await drip(w);
    assert.equal(r.ok ? "ALLOWED" : r.reason, "FAUCET_TOPUP_TOO_SOON");
  });

  it("balance high enough: 200 or more gets no top-up, and nothing is counted", async () => {
    const w = await sw();
    assert.ok((await drip(w)).ok);
    net.walletUsdc.set(w, toUnits("200"));
    const r = await drip(w);
    assert.equal(r.ok ? "ALLOWED" : r.reason, "FAUCET_ALREADY_GIVEN");
    assert.equal(await deps.limits.count(`faucet:topup:${w}`, t), 0);
  });

  it("budget exhausted: no XLM left for a refill means no top-up, and the allowance is given back", async () => {
    const w = await sw();
    assert.ok((await drip(w)).ok);
    net.usdcBalance = "0";
    const all = Number(toUnits("1000"));
    await deps.limits.hit(XLM_BUDGET_KEY, all, 24 * HOUR, t, all);
    net.walletUsdc.set(w, toUnits("110"));
    const r = await drip(w);
    assert.equal(r.ok ? "ALLOWED" : r.reason, "FAUCET_XLM_BUDGET");
    assert.equal(await deps.limits.count(`faucet:topup:${w}`, t), 0);
  });

  it("fails closed: a balance that cannot be read sends nothing", async () => {
    const w = await sw();
    assert.ok((await drip(w)).ok);
    const sent = net.sent.length;
    net.balanceFails = true;
    const r = await drip(w);
    net.balanceFails = false;
    assert.equal(r.ok ? "ALLOWED" : r.reason, "NETWORK_UNAVAILABLE");
    assert.equal(net.sent.length, sent);
  });

  it("never fills a wallet above the drip amount, and keeps the IP and daily limits", () => {
    assert.equal(topUpAmount(live, toUnits("110")), toUnits("140"));
    assert.equal(topUpAmount(live, toUnits("199.9999999")), toUnits("50.0000001"));
    assert.equal(topUpAmount(live, toUnits("200")), null);
    assert.equal(topUpAmount(live, toUnits("0")), toUnits("250"));
    assert.deepEqual(
      topUpRules(live, "C", "ip").map((r) => r.reason),
      ["FAUCET_LIMIT_IP", "FAUCET_LIMIT_TOTAL", "FAUCET_TOPUP_TOO_SOON"],
    );
  });
});

describe("rate limit store", () => {
  it("counts in a fixed window and resets", async () => {
    const s = new MemoryRateLimitStore();
    assert.ok((await s.hit("k", 2, 1000, 0)).allowed);
    assert.ok((await s.hit("k", 2, 1000, 10)).allowed);
    const blocked = await s.hit("k", 2, 1000, 20);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.retryAfterMs, 980);
    assert.ok((await s.hit("k", 2, 1000, 1000)).allowed);
  });

  it("hitAll counts all limits or none", async () => {
    const s = new MemoryRateLimitStore();
    await s.hit("b", 1, 1000, 0);
    const r = await hitAll(
      s,
      [
        { key: "a", limit: 1, windowMs: 1000 },
        { key: "b", limit: 1, windowMs: 1000 },
      ],
      0,
    );
    assert.ok(!r.ok);
    assert.equal(r.rule.key, "b");
    assert.ok((await s.hit("a", 1, 1000, 0)).allowed, "a was rolled back");
  });

  it("fails closed when the key table is full of live buckets", async () => {
    const s = new MemoryRateLimitStore(2);
    await s.hit("a", 5, 1000, 0);
    await s.hit("b", 5, 1000, 0);
    assert.equal((await s.hit("c", 5, 1000, 0)).allowed, false);
    assert.ok((await s.hit("c", 5, 1000, 1000)).allowed, "expired buckets are swept");
  });

  it("keeps serving existing keys when the table is full", async () => {
    const s = new MemoryRateLimitStore(2);
    await s.hit("global", 100, 1000, 0);
    await s.hit("x", 5, 1000, 0);
    assert.equal((await s.hit("fresh", 5, 1000, 0)).allowed, false);
    assert.ok((await s.hit("global", 100, 1000, 0)).allowed);
  });

  it("weighs hits by cost and can give cost back", async () => {
    const s = new MemoryRateLimitStore();
    const first = await s.hit("fees", 1000, 1000, 0, 600);
    assert.ok(first.allowed);
    assert.equal((await s.hit("fees", 1000, 1000, 0, 600)).allowed, false, "1200 > 1000");
    assert.equal(await s.count("fees", 0), 600, "a refused hit records nothing");
    await s.undo(first.receipt);
    assert.equal(await s.count("fees", 0), 0);
    assert.equal(await s.count("never-seen", 0), 0);
    assert.equal(s.size, 0, "a key given back to zero is removed; count creates none");
  });

  it("undo takes from the window the hit was recorded in, not a later one", async () => {
    const s = new MemoryRateLimitStore();
    const old = await s.hit("k", 5, 1000, 990);
    assert.ok(old.allowed);
    await s.hit("k", 5, 1000, 2000); // new window
    await s.undo(old.receipt);
    assert.equal(await s.count("k", 2000), 1, "the new window keeps its hit");
  });

  it("does not grow with distinct keys that are given back", async () => {
    const s = new MemoryRateLimitStore();
    for (let i = 0; i < 2000; i++) {
      const r = await hitAll(
        s,
        [
          { key: "global", limit: 10_000, windowMs: 1000 },
          { key: `ip:${String(i)}`, limit: 5, windowMs: 1000 },
        ],
        0,
      );
      assert.ok(r.ok);
      await undoAll(s, r.receipts);
    }
    assert.equal(s.size, 0);
  });
});

const SuccessBody = z.object({
  success: z.literal(true),
  data: z.object({ hash: z.string().regex(/^[0-9a-f]{64}$/) }),
});
const ErrorBody = z.object({
  success: z.literal(false),
  error: z.string(),
  code: z.string(),
  reason: z.string(),
});

describe("handlers", () => {
  const post = (body: unknown, headers: Record<string, string> = {}): Request =>
    new Request("http://localhost/api/relay", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "1.2.3.4, 10.0.0.1",
        ...headers,
      },
      body: JSON.stringify(body),
    });

  it("relay answers in smart-account-kit's RelayerClient shape", async () => {
    const res = await createRelayHandler(deps)(post(toBody(net.removal())));
    assert.equal(res.status, 200);
    SuccessBody.parse(await res.json());
    assert.equal(res.headers.get("cache-control"), "no-store");
  });

  it("errors carry a user message, a category code and a stable reason", async () => {
    const res = await createRelayHandler(deps)(post(toBody(removeRule(contract()))));
    assert.equal(res.status, 403);
    const body = ErrorBody.parse(await res.json());
    assert.deepEqual([body.code, body.reason], ["UNAUTHORIZED", "NOT_ARRHA_WALLET"]);
    assert.equal(body.error, "This is not an Arrha wallet (one the Arrha factory deployed).");
  });

  it("maps categories to HTTP statuses", () => {
    assert.equal(deniedResponse(deny("BODY_INVALID")).status, 400);
    assert.equal(deniedResponse(deny("WALLET_SIGNER")).status, 403);
    assert.equal(deniedResponse(deny("FEE_OVER_CEILING")).status, 422);
    assert.equal(deniedResponse(deny("RATE_LIMIT_IP")).status, 429);
    assert.equal(deniedResponse(deny("TX_FAILED")).status, 502);
    assert.equal(deniedResponse(deny("NOT_CONFIGURED")).status, 503);
  });

  it("an allowed origin passes", async () => {
    const h = createRelayHandler(deps, { allowedOrigins: ["https://arrha.app"] });
    const res = await h(post(toBody(net.removal()), { origin: "https://arrha.app" }));
    assert.equal(res.status, 200);
  });

  describe("origin check (audit F8): a browser signal, not access control", () => {
    const allowed = { allowedOrigins: ["https://arrha.app"] };

    it("a cross-origin browser call is refused for the relay and the faucet", async () => {
      for (const h of [createRelayHandler(deps, allowed), createFaucetHandler(deps, allowed)]) {
        const res = await h(post({}, { origin: "https://evil.example" }));
        assert.equal(ErrorBody.parse(await res.json()).reason, "ORIGIN_NOT_ALLOWED");
      }
    });

    it("an opaque origin (`Origin: null`, e.g. a sandboxed iframe) is refused", async () => {
      const res = await createRelayHandler(deps, allowed)(post({}, { origin: "null" }));
      assert.equal(ErrorBody.parse(await res.json()).reason, "ORIGIN_NOT_ALLOWED");
    });

    it("a request with no Origin header reaches the allowlist (scripts, server calls, e2e)", async () => {
      // Any non-browser client can set Origin to anything, so refusing a missing one would
      // stop no attacker; the allowlist, chain checks, fee ceiling and rate limits still apply.
      const h = createRelayHandler(deps, allowed);
      const refused = await h(post(toBody(removeRule(contract()))));
      assert.equal(ErrorBody.parse(await refused.json()).reason, "NOT_ARRHA_WALLET");
      assert.equal((await h(post(toBody(net.removal())))).status, 200);
    });
  });

  it("trusts only the X-Forwarded-For entries our own proxies appended", () => {
    const req = new Request("http://x", {
      headers: { "x-forwarded-for": "6.6.6.6, 7.7.7.7, 1.2.3.4" },
    });
    assert.equal(clientIp(req, 0), SHARED_IP);
    assert.equal(clientIp(req, 1), "1.2.3.4");
    assert.equal(clientIp(req, 2), "7.7.7.7");
    assert.equal(clientIp(req, 4), "unknown");
    assert.equal(clientIp(new Request("http://x"), 1), "unknown");
  });

  it("buckets IPv6 clients by /64; IPv4 and IPv4-mapped IPv6 per address", () => {
    assert.equal(ipBucket("1.2.3.4"), "1.2.3.4", "IPv4 unchanged");
    assert.equal(ipBucket("::ffff:1.2.3.4"), "1.2.3.4", "IPv4-mapped is the IPv4 address");
    assert.equal(ipBucket("::FFFF:0102:0304"), "1.2.3.4", "hex form too");
    assert.equal(ipBucket("2001:db8:1:2::1"), "2001:db8:1:2::/64");
    assert.equal(
      ipBucket("2001:0db8:0001:0002:ffff:eeee:dddd:cccc"),
      ipBucket("2001:db8:1:2:aaaa::7"),
      "one /64, one bucket",
    );
    assert.notEqual(ipBucket("2001:db8:1:2::1"), ipBucket("2001:db8:1:3::1"), "next /64 differs");
    assert.equal(ipBucket("::1"), "0:0:0:0::/64");
    assert.equal(ipBucket("fe80::1%eth0"), "fe80:0:0:0::/64");
    assert.equal(ipBucket("64:ff9b::1.2.3.4"), "64:ff9b:0:0::/64");
    assert.equal(ipBucket("not-an-ip"), "not-an-ip");
    const two = (ip: string): Request =>
      new Request("http://x", { headers: { "x-forwarded-for": `6.6.6.6, ${ip}` } });
    assert.equal(clientIp(two("2001:db8:1:2::a"), 1), clientIp(two("2001:db8:1:2::b"), 1));
    assert.equal(clientIp(two("::ffff:9.9.9.9"), 1), "9.9.9.9");
  });

  it("a spoofed X-Forwarded-For does not dodge the per-IP limit (no trusted proxy)", async () => {
    const open = { ...cfg, trustedProxyHops: 0 };
    const h = createRelayHandler({ ...deps, config: testConfig(open) });
    const statuses: number[] = [];
    for (let i = 0; i < 20; i++) {
      const res = await h(
        post(toBody(net.removal()), { "x-forwarded-for": `198.51.100.${String(i)}` }),
      );
      statuses.push(res.status);
    }
    assert.equal(statuses.filter((s) => s === 200).length, open.relayLimits.perIpPerHour);
  });

  it("a spoofed X-Forwarded-For does not dodge the per-IP limit (behind one proxy)", async () => {
    const h = createRelayHandler(deps); // trustedProxyHops: 1
    const statuses: number[] = [];
    for (let i = 0; i < 20; i++) {
      // The client forges the left part; our proxy appends the real address last.
      const xff = `198.51.100.${String(i)}, 203.0.113.50`;
      statuses.push((await h(post(toBody(net.removal()), { "x-forwarded-for": xff }))).status);
    }
    assert.equal(statuses.filter((s) => s === 200).length, cfg.relayLimits.perIpPerHour);
  });

  it("stops reading a body without Content-Length as soon as it passes the cap", async () => {
    let pulled = 0;
    const chunk = new Uint8Array(64 * 1024);
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        pulled += 1;
        c.enqueue(chunk);
      },
    });
    // Node needs `duplex` for a streamed body; the DOM typings do not list it yet.
    const init: RequestInit & { duplex: "half" } = { method: "POST", body, duplex: "half" };
    const res = await createRelayHandler(deps)(new Request("http://x", init));
    assert.equal(res.status, 400);
    assert.equal(ErrorBody.parse(await res.json()).reason, "BODY_TOO_LARGE");
    assert.ok(pulled <= MAX_BODY_BYTES / chunk.byteLength + 2, `pulled ${String(pulled)} chunks`);
  });

  it("logs refusal details on the server and never sends them to the client", async () => {
    const logged: RelayLog[] = [];
    net.simError = "HostError: Error(Contract, #16)\nsecret-ish backtrace";
    const h = createRelayHandler(deps, { log: (e) => logged.push(e) });
    const res = await h(post(toBody(net.removal())));
    const text = await res.text();
    assert.equal(ErrorBody.parse(JSON.parse(text)).reason, "SIMULATION_ERROR");
    assert.ok(!text.includes("HostError") && !text.includes("backtrace"));
    assert.deepEqual(logged, [
      {
        reason: "SIMULATION_ERROR",
        code: "SIMULATION_FAILED",
        detail: "HostError: Error(Contract, #16)",
      },
    ]);
  });

  it("faucet handler: 200 once, then 429", async () => {
    net.usdcBalance = "1000";
    const h = createFaucetHandler(deps);
    const w = await sw();
    assert.equal((await h(post({ address: w }))).status, 200);
    const res = await h(post({ address: w }));
    assert.equal(res.status, 429);
    assert.equal(ErrorBody.parse(await res.json()).reason, "FAUCET_ALREADY_GIVEN");
  });
});

describe("config", () => {
  it("parses env files, skipping comments", () => {
    assert.deepEqual(parseEnvFile('# c\nA=1\nB="two"\n  # D=3\nlower=x\n'), { A: "1", B: "two" });
  });

  it("defaults to the deployed testnet policy, factory and USDC", () => {
    const cfg = loadConfig(readEnv({}, "/nonexistent/testnet.env"));
    assert.equal(cfg.policyId, TESTNET_POLICY_ID);
    assert.equal(cfg.factoryId, TESTNET_FACTORY_ID);
    assert.equal(cfg.usdcSacId, "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA");
  });

  it("is fail-closed: a malformed policy id, a mainnet passphrase or a bad number all throw RelayConfigError", () => {
    const none = "/nonexistent/testnet.env";
    assert.throws(
      () => loadConfig(readEnv({ ARRHA_POLICY_ID: "not-a-contract" }, none)),
      RelayConfigError,
    );
    assert.throws(
      () =>
        loadConfig(
          readEnv(
            {
              ARRHA_POLICY_ID: contract(),
              STELLAR_NETWORK_PASSPHRASE: "Public Global Stellar Network ; September 2015",
            },
            none,
          ),
        ),
      RelayConfigError,
    );
    assert.throws(() => readEnv({ ARRHA_FEE_CEILING_STROOPS: "0.1 XLM" }, none), RelayConfigError);
    assert.throws(() =>
      loadConfig(readEnv({ ARRHA_POLICY_ID: contract(), ARRHA_FEE_CEILING_STROOPS: "0" }, none)),
    );
  });

  it("contract signers are sponsored only when the operator says exactly `on` (S1, 25 Dec)", () => {
    const none = "/nonexistent/testnet.env";
    const signers = (v: string) =>
      loadConfig(readEnv({ ARRHA_RELAY_CONTRACT_SIGNERS: v }, none)).contractSigners;
    assert.deepEqual(["", "off", "on"].map(signers), [false, false, true]);
    assert.throws(() => signers("true"), RelayConfigError);
  });

  it("applies defaults and treats blank values as unset", () => {
    const c = loadConfig(
      readEnv({ ARRHA_POLICY_ID: contract(), ARRHA_FEE_CEILING_STROOPS: "" }, "/nonexistent"),
    );
    assert.equal(c.feeCeilings.capture, DEFAULT_FEE_CEILING_STROOPS);
    assert.equal(DEFAULT_FEE_CEILING_STROOPS, 6_000_000);
    assert.equal(c.feeCeilings.addHold, 15_000_000);
    assert.equal(c.feeCeilings.createWallet, 20_000_000);
    assert.equal(c.maxAuthLedgers, 1_000);
    assert.equal(c.usdcSacId, "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA");
  });

  it("refuses a daily fee budget smaller than one call at the largest ceiling", () => {
    assert.throws(
      () =>
        loadConfig(
          readEnv(
            { ARRHA_POLICY_ID: contract(), ARRHA_SPONSOR_FEE_BUDGET_STROOPS_PER_DAY: "4999999" },
            "/nonexistent",
          ),
        ),
      RelayConfigError,
    );
  });

  it("never echoes a bad sponsor secret", () => {
    const secret = "SBADSECRETVALUE";
    assert.throws(
      () => loadSponsor({ ARRHA_SPONSOR_SECRET: secret }),
      (e: unknown) => e instanceof RelayConfigError && !e.message.includes(secret),
    );
    assert.equal(
      loadSponsor({ ARRHA_SPONSOR_SECRET: sponsor.secret() }).publicKey(),
      sponsor.publicKey(),
    );
  });

  it("reads allowed origins", () => {
    assert.deepEqual(
      allowedOrigins({ ARRHA_ALLOWED_ORIGINS: "https://a.app, http://localhost:3100" }),
      ["https://a.app", "http://localhost:3100"],
    );
    assert.equal(allowedOrigins({}), undefined);
  });
});
