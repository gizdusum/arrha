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
} from "../src/config.ts";
import { RelayConfigError, deny } from "../src/errors.ts";
import { dripUsdc, faucetRules, fromUnits, toUnits, type FaucetDeps } from "../src/faucet.ts";
import {
  createFaucetHandler,
  createRelayHandler,
  clientIp,
  SHARED_IP,
  MAX_BODY_BYTES,
  type DenialLog,
  deniedResponse,
} from "../src/handlers.ts";
import { MemoryRateLimitStore, hitAll } from "../src/rate-limit.ts";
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
const sw = (): Promise<string> => markCreated(deps.limits, net.wallet());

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
    net.dexQuote = "400.0000000"; // exactly 2 XLM per USDC: at the cap
    assert.ok((await dripUsdc(await sw(), { ip: "1.1.1.1" }, deps)).ok);
    const pp = isTx(net.sent[0]) ? net.sent[0].operations[1] : undefined;
    assert.ok(pp?.type === "pathPaymentStrictReceive");
    assert.equal(pp.sendMax, "400.0000000");
  });

  it("refuses to buy above the price cap and sends nothing", async () => {
    net.dexQuote = "400.0000001";
    const r = await dripUsdc(await sw(), { ip: "1.1.1.1" }, deps);
    assert.equal(r.ok ? "ALLOWED" : r.reason, "FAUCET_PRICE_TOO_HIGH");
    assert.equal(net.sent.length, 0);
  });

  it("refills count against the daily XLM budget", async () => {
    const budget = { ...cfg.faucet, xlmBudgetPerDay: "100" };
    const d = { ...deps, config: testConfig({ ...cfg, faucet: budget }) };
    net.usdcBalance = "0";
    assert.ok((await dripUsdc(await sw(), { ip: "1.1.1.1" }, d)).ok, "88.88 XLM fits in 100");
    net.usdcBalance = "0"; // pretend it is gone again
    const r = await dripUsdc(await sw(), { ip: "1.1.1.2" }, d);
    assert.equal(r.ok ? "ALLOWED" : r.reason, "FAUCET_XLM_BUDGET");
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

  it("refuses unverified wallets without sending, but counts the IP attempt", async () => {
    for (let i = 0; i < cfg.faucet.perIpPerDay; i++) {
      const r = await dripUsdc(contract(), { ip: "1.1.1.1" }, deps);
      assert.equal(r.ok ? "ALLOWED" : r.reason, "NOT_ARRHA_WALLET");
    }
    const r = await dripUsdc(await sw(), { ip: "1.1.1.1" }, deps);
    assert.equal(r.ok ? "ALLOWED" : r.reason, "FAUCET_LIMIT_IP", "chain lookups are rate limited");
    assert.equal(net.sent.length, 0);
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
    assert.equal(r?.rule.key, "b");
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
    assert.ok((await s.hit("fees", 1000, 1000, 0, 600)).allowed);
    assert.equal((await s.hit("fees", 1000, 1000, 0, 600)).allowed, false, "1200 > 1000");
    assert.equal(await s.count("fees", 0), 600, "a refused hit records nothing");
    await s.undo("fees", 0, 600);
    assert.equal(await s.count("fees", 0), 0);
    assert.equal(await s.count("never-seen", 0), 0);
    assert.equal(s.size, 1, "count does not create keys");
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
    const res = await createRelayHandler(deps)(post(toBody(removeRule(net.wallet()))));
    assert.equal(res.status, 200);
    SuccessBody.parse(await res.json());
    assert.equal(res.headers.get("cache-control"), "no-store");
  });

  it("errors carry a user message, a category code and a stable reason", async () => {
    const res = await createRelayHandler(deps)(post(toBody(removeRule(contract()))));
    assert.equal(res.status, 403);
    const body = ErrorBody.parse(await res.json());
    assert.deepEqual([body.code, body.reason], ["UNAUTHORIZED", "NOT_ARRHA_WALLET"]);
    assert.equal(body.error, "This is not an Arrha wallet.");
  });

  it("maps categories to HTTP statuses", () => {
    assert.equal(deniedResponse(deny("BODY_INVALID")).status, 400);
    assert.equal(deniedResponse(deny("WALLET_WASM")).status, 403);
    assert.equal(deniedResponse(deny("FEE_OVER_CEILING")).status, 422);
    assert.equal(deniedResponse(deny("RATE_LIMIT_IP")).status, 429);
    assert.equal(deniedResponse(deny("TX_FAILED")).status, 502);
    assert.equal(deniedResponse(deny("NOT_CONFIGURED")).status, 503);
  });

  it("an allowed origin passes", async () => {
    const h = createRelayHandler(deps, { allowedOrigins: ["https://arrha.app"] });
    const res = await h(post(toBody(removeRule(net.wallet())), { origin: "https://arrha.app" }));
    assert.equal(res.status, 200);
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

  it("a spoofed X-Forwarded-For does not dodge the per-IP limit (no trusted proxy)", async () => {
    const open = { ...cfg, trustedProxyHops: 0 };
    const h = createRelayHandler({ ...deps, config: testConfig(open) });
    const statuses: number[] = [];
    for (let i = 0; i < 20; i++) {
      const res = await h(
        post(toBody(removeRule(net.wallet())), { "x-forwarded-for": `198.51.100.${String(i)}` }),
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
      statuses.push(
        (await h(post(toBody(removeRule(net.wallet())), { "x-forwarded-for": xff }))).status,
      );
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
    const logged: DenialLog[] = [];
    net.simError = "HostError: Error(Contract, #16)\nsecret-ish backtrace";
    const h = createRelayHandler(deps, { log: (e) => logged.push(e) });
    const res = await h(post(toBody(removeRule(net.wallet()))));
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

  it("is fail-closed: no policy id, a mainnet passphrase or a bad number all throw RelayConfigError", () => {
    const none = "/nonexistent/testnet.env";
    assert.throws(() => loadConfig(readEnv({}, none)), RelayConfigError);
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

  it("applies defaults and treats blank values as unset", () => {
    const c = loadConfig(
      readEnv({ ARRHA_POLICY_ID: contract(), ARRHA_FEE_CEILING_STROOPS: "" }, "/nonexistent"),
    );
    assert.equal(c.feeCeilingStroops, DEFAULT_FEE_CEILING_STROOPS);
    assert.equal(DEFAULT_FEE_CEILING_STROOPS, 2_500_000);
    assert.equal(c.maxAuthLedgers, 1_000);
    assert.equal(c.usdcSacId, "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA");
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
