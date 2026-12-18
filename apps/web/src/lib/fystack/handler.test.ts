import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { depositEvent, signWebhook } from "../../../e2e/helpers/fystack.ts";
import { classicAmount } from "../arrha/chain/merchant.ts";
import { FystackClient, accessSign } from "./client.ts";
import {
  MOCK_DEPOSIT_ADDRESS,
  MOCK_USDC_ASSET_ID,
  MOCK_WALLET_ID,
  fystackSettings,
  readFystackConfig,
} from "./config.ts";
import {
  type ActiveConfig,
  type FystackAdapter,
  type Counters,
  type HandlerDeps,
  LIMITS,
  type Limits,
  MAX_WEBHOOK_BYTES,
  createLimits,
  readCapped,
  SettlementStore,
  handleFystack,
  mockAdapter,
  sandboxAdapter,
} from "./handler.ts";
import {
  addSettlement,
  loadSettlements,
  markReceived,
  saveSettlements,
  toFollowUp,
} from "./settlements.ts";
import { canonicalJson, verifyEd25519 } from "./webhook.ts";

const TX = "a".repeat(64);

function must<T>(v: T | undefined): T {
  assert.ok(v !== undefined);
  return v;
}
const BASE = "https://desk.test/api/fystack";

const mockCfg = readFystackConfig({ ARRHA_FYSTACK_MODE: "mock" }) as Extract<
  ActiveConfig,
  { mode: "mock" }
>;

const yes = () => Promise.resolve(true);
const OPEN: Limits = {
  read: yes,
  webhookAttempt: yes,
  webhookFailed: () => Promise.resolve(),
  webhookVerified: yes,
};
const no = () => Promise.resolve(false);
const CLOSED: Limits = {
  read: no,
  webhookAttempt: no,
  webhookFailed: () => Promise.resolve(),
  webhookVerified: no,
};

/** Fixed-window counters in memory, shaped like the relay's store. */
function counters(): Counters {
  const m = new Map<string, { n: number; end: number }>();
  return {
    hit(key, limit, windowMs, now) {
      let b = m.get(key);
      if (!b || b.end <= now) b = { n: 0, end: now + windowMs };
      if (b.n + 1 > limit) return Promise.resolve({ allowed: false });
      b.n++;
      m.set(key, b);
      return Promise.resolve({ allowed: true });
    },
    count(key, now) {
      const b = m.get(key);
      return Promise.resolve(b && b.end > now ? b.n : 0);
    },
  };
}

function deps(over: Partial<HandlerDeps> = {}): HandlerDeps {
  return {
    config: mockCfg,
    adapter: mockAdapter(mockCfg),
    store: new SettlementStore(),
    limits: OPEN,
    now: () => new Date("2026-12-19T10:00:00Z"),
    ...over,
  };
}

const event = (o: Partial<Parameters<typeof depositEvent>[0]> = {}) =>
  depositEvent({
    txHash: TX,
    toAddress: MOCK_DEPOSIT_ADDRESS,
    walletId: MOCK_WALLET_ID,
    assetId: MOCK_USDC_ASSET_ID,
    ...o,
  });

function post(body: unknown, sig: string | null, raw?: string): Request {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (sig !== null) headers["x-webhook-signature"] = sig;
  return new Request(`${BASE}/webhook`, {
    method: "POST",
    headers,
    body: raw ?? JSON.stringify(body),
  });
}

async function status(d: HandlerDeps, tx = TX) {
  const r = await handleFystack("settlement", new Request(`${BASE}/settlement?tx=${tx}`), d);
  return (await r.json()) as { received: boolean; amount?: string; at?: string };
}

// --- flag off -----------------------------------------------------------------------------

test("off by default: config is off and every action is a 404", async () => {
  assert.deepEqual(readFystackConfig({}), { mode: "off" });
  assert.deepEqual(readFystackConfig({ ARRHA_FYSTACK_MODE: "" }), { mode: "off" });
  for (const [action, method] of [
    ["wallet", "GET"],
    ["settlement", "GET"],
    ["webhook", "POST"],
  ] as const) {
    const ev = event();
    const req =
      method === "POST"
        ? post(ev, signWebhook(ev))
        : new Request(`${BASE}/${action}?tx=${TX}`, { method });
    const r = await handleFystack(action, req, null);
    assert.equal(r.status, 404, action);
  }
});

// --- config -------------------------------------------------------------------------------

test("sandbox config names missing variables and never echoes values", () => {
  assert.throws(
    () =>
      readFystackConfig({
        ARRHA_FYSTACK_MODE: "sandbox",
        ARRHA_FYSTACK_API_KEY: "key-value-that-must-not-leak",
      }),
    (e: Error) =>
      e.message.includes("ARRHA_FYSTACK_API_SECRET") &&
      e.message.includes("ARRHA_FYSTACK_WALLET_ID") &&
      !e.message.includes("key-value-that-must-not-leak"),
  );
  assert.throws(
    () =>
      readFystackConfig({
        ARRHA_FYSTACK_MODE: "sandbox",
        ARRHA_FYSTACK_API_KEY: "k",
        ARRHA_FYSTACK_API_SECRET: "s3cr3t-value",
        ARRHA_FYSTACK_WORKSPACE_ID: "not-a-uuid",
        ARRHA_FYSTACK_WALLET_ID: MOCK_WALLET_ID,
        ARRHA_FYSTACK_USDC_ASSET_ID: MOCK_USDC_ASSET_ID,
      }),
    (e: Error) =>
      e.message.includes("ARRHA_FYSTACK_WORKSPACE_ID") && !e.message.includes("s3cr3t-value"),
  );
  assert.throws(() => readFystackConfig({ ARRHA_FYSTACK_MODE: "production" }));
});

test("mock mode is refused in production", () => {
  assert.throws(
    () => readFystackConfig({ ARRHA_FYSTACK_MODE: "mock", NODE_ENV: "production" }),
    /refused in production/,
  );
});

// --- API client ---------------------------------------------------------------------------

test("requests are signed as Fystack documents: base64 of the hex HMAC, path without query", async () => {
  const seen: { url: string; init: RequestInit }[] = [];
  const fakeFetch = ((url: URL, init: RequestInit) => {
    seen.push({ url: String(url), init });
    return Promise.resolve(
      Response.json({ success: true, data: { address: MOCK_DEPOSIT_ADDRESS, qr_code: "" } }),
    );
  }) as unknown as typeof fetch;
  const c = new FystackClient(
    { apiKey: "api-key", apiSecret: "api-secret" },
    { fetch: fakeFetch, now: () => 1_766_000_000_000 },
  );
  const a = await c.depositAddress(MOCK_WALLET_ID, MOCK_USDC_ASSET_ID);
  assert.deepEqual(a, { address: MOCK_DEPOSIT_ADDRESS, memo: null });

  const first = must(seen[0]);
  const h = first.init.headers as Record<string, string>;
  const path = `/api/v1/wallets/${MOCK_WALLET_ID}/deposit-address`;
  const canonical = `method=GET&path=${path}&timestamp=1766000000&body=`;
  const hex = createHmac("sha256", "api-secret").update(canonical).digest("hex");
  assert.equal(h["ACCESS-API-KEY"], "api-key");
  assert.equal(h["ACCESS-TIMESTAMP"], "1766000000");
  assert.equal(h["ACCESS-SIGN"], Buffer.from(hex).toString("base64"));
  assert.equal(h["ACCESS-SIGN"], accessSign("api-secret", "GET", path, "1766000000", ""));
  assert.ok(first.url.startsWith("https://api.enterprise-sandbox.fystack.io/api/v1/"));
});

test("a POST signs exactly the body it sends", async () => {
  let init: RequestInit | undefined;
  const fakeFetch = ((_u: URL, i: RequestInit) => {
    init = i;
    return Promise.resolve(Response.json({ data: { wallet_id: "w1", status: "success" } }));
  }) as unknown as typeof fetch;
  const c = new FystackClient({ apiKey: "k", apiSecret: "s" }, { fetch: fakeFetch, now: () => 0 });
  await c.createWallet("Arrha settlement (testnet)");
  const sent = must(init);
  const h = sent.headers as Record<string, string>;
  assert.equal(
    h["ACCESS-SIGN"],
    accessSign("s", "POST", "/api/v1/wallets", "0", sent.body as string),
  );
});

test("API errors carry status and message, not credentials", async () => {
  const fakeFetch = (() =>
    Promise.resolve(
      Response.json({ success: false, message: "unauthorized", code: 2415 }, { status: 401 }),
    )) as unknown as typeof fetch;
  const c = new FystackClient(
    { apiKey: "visible-key", apiSecret: "hidden-secret" },
    { fetch: fakeFetch },
  );
  await assert.rejects(c.webhookPublicKey(MOCK_WALLET_ID), (e: Error) => {
    assert.match(e.message, /401: unauthorized/);
    assert.ok(!e.message.includes("hidden-secret") && !e.message.includes("visible-key"));
    return true;
  });
});

// --- webhook ------------------------------------------------------------------------------

test("a valid signed deposit marks the settlement as received", async () => {
  const d = deps();
  assert.equal((await status(d)).received, false);
  const ev = event();
  const r = await handleFystack("webhook", post(ev, signWebhook(ev)), d);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
  assert.deepEqual(await status(d), {
    received: true,
    amount: "12.5",
    at: "2026-12-19T10:00:00.000Z",
  });
});

test("signature is checked over the canonical form, whatever the key order", async () => {
  const d = deps();
  const ev = event();
  const sig = signWebhook(ev);
  // Same event, keys in another order and extra whitespace: still valid.
  const reordered = `{ "payload": ${JSON.stringify(ev.payload)}, "event": "${ev.event}", "url": "${ev.url}", "resource_id": "${ev.resource_id}", "webhook_id": "${ev.webhook_id}" }`;
  const r = await handleFystack("webhook", post(null, sig, reordered), d);
  assert.equal(r.status, 200);
  assert.equal(canonicalJson(JSON.parse(reordered)), canonicalJson(ev));
});

test("invalid, missing or tampered signatures are refused and change nothing", async () => {
  const d = deps();
  const ev = event();
  const good = signWebhook(ev);
  const other = signWebhook(ev, "11".repeat(32));
  const tampered = event({ amount: "9999" });
  for (const [req, code] of [
    [post(ev, null), 401],
    [post(ev, ""), 401],
    [post(ev, "zz"), 401],
    [post(ev, other), 401],
    [post(tampered, good), 401],
    [post(null, good, "{not json"), 400],
  ] as const) {
    const r = await handleFystack("webhook", req, d);
    assert.equal(r.status, code);
  }
  assert.equal((await status(d)).received, false);
});

test("a replayed delivery counts once (idempotent)", async () => {
  let t = Date.parse("2026-12-19T10:00:00Z");
  const d = deps({ now: () => new Date(t) });
  const ev = event();
  const sig = signWebhook(ev);
  const first = await handleFystack("webhook", post(ev, sig), d);
  assert.deepEqual(await first.json(), { ok: true });
  t += 3_600_000;
  const again = await handleFystack("webhook", post(ev, sig), d);
  assert.equal(again.status, 200);
  assert.deepEqual(await again.json(), { ok: true, duplicate: true });
  // The receipt keeps the first arrival.
  assert.equal((await status(d)).at, "2026-12-19T10:00:00.000Z");

  // A second delivery for the same transaction under another key keeps the first receipt too.
  const ev2 = event({ id: "dep-other", amount: "1" });
  await handleFystack("webhook", post(ev2, signWebhook(ev2)), d);
  assert.equal((await status(d)).amount, "12.5");
});

test("signed events for another wallet, asset or address, or other events, change nothing", async () => {
  const d = deps();
  for (const ev of [
    event({ walletId: "11111111-1111-4111-8111-111111111111" }),
    event({ assetId: "22222222-2222-4222-8222-222222222222", id: "d2" }),
    event({ toAddress: "GD7777777777777777777777777777777777777777777777777773DB", id: "d3" }),
    { ...event({ id: "d4" }), event: "withdrawal.executed" },
  ]) {
    const r = await handleFystack("webhook", post(ev, signWebhook(ev)), d);
    assert.equal(r.status, 200);
    assert.ok(((await r.json()) as { ignored?: string }).ignored);
  }
  assert.equal((await status(d)).received, false);
});

test("a malformed deposit is refused", async () => {
  const d = deps();
  const ev = event();
  const bad = { ...ev, payload: { ...ev.payload, tx_hash: "not-a-hash" } };
  const r = await handleFystack("webhook", post(bad, signWebhook(bad)), d);
  assert.equal(r.status, 400);
});

test("rate limited and oversized requests are refused before any check", async () => {
  let verified = 0;
  const adapter: FystackAdapter = {
    walletInfo: () => Promise.resolve({ mode: "mock", address: MOCK_DEPOSIT_ADDRESS, memo: null }),
    verifySignature: () => {
      verified++;
      return Promise.resolve(true);
    },
  };
  const limited = deps({ adapter, limits: CLOSED });
  const ev = event();
  assert.equal((await handleFystack("webhook", post(ev, "ab"), limited)).status, 429);
  assert.equal((await handleFystack("wallet", new Request(`${BASE}/wallet`), limited)).status, 429);
  const big = "x".repeat(MAX_WEBHOOK_BYTES + 1);
  assert.equal(
    (await handleFystack("webhook", post(null, "ab", JSON.stringify({ big })), deps({ adapter })))
      .status,
    413,
  );
  assert.equal(verified, 0);
});

test("when the verification key cannot be read, the webhook fails closed", async () => {
  const sandbox = readFystackConfig({
    ARRHA_FYSTACK_MODE: "sandbox",
    ARRHA_FYSTACK_API_KEY: "k",
    ARRHA_FYSTACK_API_SECRET: "s",
    ARRHA_FYSTACK_WORKSPACE_ID: "33333333-3333-4333-8333-333333333333",
    ARRHA_FYSTACK_WALLET_ID: MOCK_WALLET_ID,
    ARRHA_FYSTACK_USDC_ASSET_ID: MOCK_USDC_ASSET_ID,
  }) as Extract<ActiveConfig, { mode: "sandbox" }>;
  const adapter = sandboxAdapter(sandbox, {
    depositAddress: () => Promise.resolve({ address: MOCK_DEPOSIT_ADDRESS, memo: null }),
    webhookPublicKey: () => Promise.reject(new Error("down")),
  });
  const d = deps({ config: sandbox, adapter });
  const ev = event();
  const r = await handleFystack("webhook", post(ev, signWebhook(ev)), d);
  assert.equal(r.status, 503);
  assert.equal((await status(d)).received, false);
});

test("sandbox adapter: fetched key verifies, and a rotated key is read again", async () => {
  const sandbox = readFystackConfig({
    ARRHA_FYSTACK_MODE: "sandbox",
    ARRHA_FYSTACK_API_KEY: "k",
    ARRHA_FYSTACK_API_SECRET: "s",
    ARRHA_FYSTACK_WORKSPACE_ID: "33333333-3333-4333-8333-333333333333",
    ARRHA_FYSTACK_WALLET_ID: MOCK_WALLET_ID,
    ARRHA_FYSTACK_USDC_ASSET_ID: MOCK_USDC_ASSET_ID,
  }) as Extract<ActiveConfig, { mode: "sandbox" }>;
  const keys = [
    mockCfg.webhookPublicKey,
    "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a",
  ];
  let reads = 0;
  let t = 0;
  const adapter = sandboxAdapter(
    sandbox,
    {
      depositAddress: () => Promise.resolve({ address: MOCK_DEPOSIT_ADDRESS, memo: null }),
      webhookPublicKey: () => Promise.resolve(keys[Math.min(reads++, 1)] ?? ""),
    },
    () => t,
  );
  const ev = event();
  assert.equal(await adapter.verifySignature(ev, signWebhook(ev)), true);
  assert.equal(reads, 1);
  // A signature by another key: within a minute, no new read and refused.
  const foreign = signWebhook(ev, "22".repeat(32));
  assert.equal(await adapter.verifySignature(ev, foreign), false);
  assert.equal(reads, 1);
  t += 120_000;
  assert.equal(await adapter.verifySignature(ev, foreign), false);
  assert.equal(reads, 2);
});

test("hmac scheme (SDK 0.2.0 variant) verifies with the API secret only", async () => {
  const sandbox = readFystackConfig({
    ARRHA_FYSTACK_MODE: "sandbox",
    ARRHA_FYSTACK_API_KEY: "k",
    ARRHA_FYSTACK_API_SECRET: "the-secret",
    ARRHA_FYSTACK_WORKSPACE_ID: "33333333-3333-4333-8333-333333333333",
    ARRHA_FYSTACK_WALLET_ID: MOCK_WALLET_ID,
    ARRHA_FYSTACK_USDC_ASSET_ID: MOCK_USDC_ASSET_ID,
    ARRHA_FYSTACK_WEBHOOK_SCHEME: "hmac",
  }) as Extract<ActiveConfig, { mode: "sandbox" }>;
  const adapter = sandboxAdapter(sandbox, {
    depositAddress: () => Promise.reject(new Error("unused")),
    webhookPublicKey: () => Promise.reject(new Error("unused")),
  });
  const ev = event();
  const mac = (k: string) => createHmac("sha256", k).update(canonicalJson(ev)).digest("hex");
  assert.equal(await adapter.verifySignature(ev, mac("the-secret")), true);
  assert.equal(await adapter.verifySignature(ev, mac("other")), false);
  assert.equal(await adapter.verifySignature(ev, signWebhook(ev)), false);
});

test("Ed25519 check rejects malformed keys and signatures without throwing", () => {
  const ev = event();
  assert.equal(verifyEd25519("00", ev, signWebhook(ev)), false);
  assert.equal(verifyEd25519(mockCfg.webhookPublicKey, ev, "00".repeat(64)), false);
});

test("unknown actions are 404 and wrong methods 405", async () => {
  const d = deps();
  assert.equal((await handleFystack("nope", new Request(`${BASE}/nope`), d)).status, 404);
  assert.equal((await handleFystack("webhook", new Request(`${BASE}/webhook`), d)).status, 405);
  assert.equal(
    (await handleFystack("settlement", new Request(`${BASE}/settlement?tx=xyz`), d)).status,
    400,
  );
});

test("wallet: the mock answers its placeholder address", async () => {
  const r = await handleFystack("wallet", new Request(`${BASE}/wallet`), deps());
  assert.deepEqual(await r.json(), { mode: "mock", address: MOCK_DEPOSIT_ADDRESS, memo: null });
});

// --- desk helpers -------------------------------------------------------------------------

test("settlement list: add, persist, mark received, follow-up window", () => {
  const mem = new Map<string, string>();
  const store = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
  };
  const s = {
    txHash: TX,
    amount: "125000000",
    to: MOCK_DEPOSIT_ADDRESS,
    sentAt: "2026-12-19T10:00:00Z",
    mock: false,
    chain: "confirmed" as const,
    submittedLedger: 100,
    maxLedger: 112,
    received: null,
  };
  let list = addSettlement([], s);
  list = addSettlement(list, s);
  assert.equal(list.length, 1);
  saveSettlements(store, list);
  assert.deepEqual(loadSettlements(store), list);
  assert.equal(toFollowUp(list, new Date("2026-12-19T10:10:00Z")).length, 1);
  assert.equal(toFollowUp(list, new Date("2026-12-19T11:00:00Z")).length, 0);
  list = markReceived(list, TX, { received: true, amount: "12.5", at: "x" });
  assert.deepEqual(must(list[0]).received, { amount: "12.5", at: "x" });
  assert.equal(toFollowUp(list, new Date("2026-12-19T10:10:00Z")).length, 0);
  mem.set("arrha.fystack-settlements.v2", '[{"txHash":"bad"}]');
  assert.deepEqual(loadSettlements(store), []);
});

test("classic payment amounts keep 7 decimals", () => {
  assert.equal(classicAmount(125_000_000n), "12.5000000");
  assert.equal(classicAmount(1n), "0.0000001");
  assert.equal(classicAmount(10_000_000n), "1.0000000");
});

test("junk deliveries use their sender's budget, not the one real deliveries need", async () => {
  const t = 1_000;
  const from = (ip: string, r: Request) => {
    r.headers.set("x-test-ip", ip);
    return r;
  };
  const limits = createLimits(
    counters(),
    (r) => r.headers.get("x-test-ip") ?? "?",
    () => t,
  );
  const d = deps({ limits });
  const ev = event();
  const bad = signWebhook(ev, "44".repeat(32));
  // Many forged deliveries from a few addresses.
  const statuses: number[] = [];
  for (let i = 0; i < 3 * (LIMITS.webhookFailuresPerClient + 5); i++) {
    const r = await handleFystack("webhook", from(`10.0.0.${String(i % 3)}`, post(ev, bad)), d);
    statuses.push(r.status);
  }
  assert.ok(statuses.includes(401));
  assert.equal(statuses.filter((s) => s === 429).length, 15);
  // A junk sender over its failure budget is refused before any check.
  const again = await handleFystack("webhook", from("10.0.0.1", post(ev, bad)), d);
  assert.equal(again.status, 429);
  // Fystack's real delivery from its own address still goes through.
  const ok = await handleFystack("webhook", from("203.0.113.9", post(ev, signWebhook(ev))), d);
  assert.equal(ok.status, 200);
  assert.equal((await status(d)).received, true);
});

test("the global webhook budget counts verified deliveries only", async () => {
  let verified = 0;
  const limits: Limits = {
    ...OPEN,
    webhookVerified: () => {
      verified++;
      return Promise.resolve(true);
    },
  };
  const d = deps({ limits });
  const ev = event();
  await handleFystack("webhook", post(ev, signWebhook(ev, "55".repeat(32))), d);
  await handleFystack("webhook", post(ev, null), d);
  assert.equal(verified, 0);
  await handleFystack("webhook", post(ev, signWebhook(ev)), d);
  assert.equal(verified, 1);
});

test("the body is cut at the cap while streaming, whatever content-length says", async () => {
  let pulled = 0;
  const chunk = new Uint8Array(16 * 1024).fill(0x61);
  const endless = new ReadableStream<Uint8Array>({
    pull(c) {
      pulled++;
      c.enqueue(chunk);
    },
  });
  const req = new Request(`${BASE}/webhook`, {
    method: "POST",
    body: endless,
    headers: { "x-webhook-signature": "ab" },
    duplex: "half",
  } as RequestInit);
  assert.equal(await readCapped(req, MAX_WEBHOOK_BYTES), null);
  assert.ok(pulled <= MAX_WEBHOOK_BYTES / chunk.byteLength + 2);

  const small = new Request(`${BASE}/webhook`, { method: "POST", body: '{"a":1}' });
  assert.equal(await readCapped(small, MAX_WEBHOOK_BYTES), '{"a":1}');
  const lying = new Request(`${BASE}/webhook`, {
    method: "POST",
    body: "{}",
    headers: { "content-length": String(MAX_WEBHOOK_BYTES + 1) },
  });
  assert.equal(await readCapped(lying, MAX_WEBHOOK_BYTES), null);
});

test("off or unset is off even when the settings file cannot be read", () => {
  assert.deepEqual(fystackSettings(null, {}), { kind: "off" });
  assert.deepEqual(fystackSettings(null, { ARRHA_FYSTACK_MODE: "off" }), { kind: "off" });
  assert.deepEqual(fystackSettings({ ARRHA_FYSTACK_MODE: "off" }, {}), { kind: "off" });
  // Asked for Fystack, but the file with its keys is unreadable: an error, never a guess.
  assert.equal(fystackSettings(null, { ARRHA_FYSTACK_MODE: "sandbox" }).kind, "error");
  // The process env wins over the file.
  assert.deepEqual(fystackSettings({ ARRHA_FYSTACK_MODE: "mock" }, { ARRHA_FYSTACK_MODE: "off" }), {
    kind: "off",
  });
  assert.equal(fystackSettings({ ARRHA_FYSTACK_MODE: "mock" }, {}).kind, "on");
});

test("the same request is never signed twice in one second (Fystack refuses reused signatures)", async () => {
  let t = 1_766_000_000_200;
  const sleeps: number[] = [];
  const signs: string[] = [];
  const stamps: string[] = [];
  const fakeFetch = ((_u: URL, init: RequestInit) => {
    const h = init.headers as Record<string, string>;
    signs.push(h["ACCESS-SIGN"] ?? "");
    stamps.push(h["ACCESS-TIMESTAMP"] ?? "");
    return Promise.resolve(Response.json({ data: { address: MOCK_DEPOSIT_ADDRESS } }));
  }) as unknown as typeof fetch;
  const c = new FystackClient(
    { apiKey: "k", apiSecret: "s" },
    {
      fetch: fakeFetch,
      now: () => t,
      sleep: (ms) => {
        sleeps.push(ms);
        t += ms;
        return Promise.resolve();
      },
    },
  );
  // Three at once, same path (the query is not signed): three different seconds.
  await Promise.all([
    c.depositAddress(MOCK_WALLET_ID, MOCK_USDC_ASSET_ID),
    c.depositAddress(MOCK_WALLET_ID, MOCK_USDC_ASSET_ID),
    c.depositAddress(MOCK_WALLET_ID, "another-asset"),
  ]);
  assert.equal(new Set(signs).size, 3);
  assert.deepEqual([...stamps].sort(), ["1766000000", "1766000001", "1766000002"]);
  assert.ok(sleeps.length >= 1);
  // A different path in the same second needs no wait.
  const before = sleeps.length;
  t = 1_766_000_010_000;
  await c.webhookPublicKey("33333333-3333-4333-8333-333333333333").catch(() => undefined);
  await c.depositAddress(MOCK_WALLET_ID, MOCK_USDC_ASSET_ID);
  assert.equal(sleeps.length, before);
});

test("concurrent wallet reads share one Fystack request", async () => {
  const sandbox = readFystackConfig({
    ARRHA_FYSTACK_MODE: "sandbox",
    ARRHA_FYSTACK_API_KEY: "k",
    ARRHA_FYSTACK_API_SECRET: "s",
    ARRHA_FYSTACK_WORKSPACE_ID: "33333333-3333-4333-8333-333333333333",
    ARRHA_FYSTACK_WALLET_ID: MOCK_WALLET_ID,
    ARRHA_FYSTACK_USDC_ASSET_ID: MOCK_USDC_ASSET_ID,
  }) as Extract<ActiveConfig, { mode: "sandbox" }>;
  let calls = 0;
  const adapter = sandboxAdapter(sandbox, {
    depositAddress: () => {
      calls++;
      return Promise.resolve({ address: MOCK_DEPOSIT_ADDRESS, memo: null });
    },
    webhookPublicKey: () => Promise.reject(new Error("unused")),
  });
  await Promise.all([adapter.walletInfo(), adapter.walletInfo(), adapter.walletInfo()]);
  await adapter.walletInfo();
  assert.equal(calls, 1);
});

test("concurrent webhook deliveries share one verification key read", async () => {
  const sandbox = readFystackConfig({
    ARRHA_FYSTACK_MODE: "sandbox",
    ARRHA_FYSTACK_API_KEY: "k",
    ARRHA_FYSTACK_API_SECRET: "s",
    ARRHA_FYSTACK_WORKSPACE_ID: "33333333-3333-4333-8333-333333333333",
    ARRHA_FYSTACK_WALLET_ID: MOCK_WALLET_ID,
    ARRHA_FYSTACK_USDC_ASSET_ID: MOCK_USDC_ASSET_ID,
  }) as Extract<ActiveConfig, { mode: "sandbox" }>;
  let reads = 0;
  const adapter = sandboxAdapter(sandbox, {
    depositAddress: () => Promise.reject(new Error("unused")),
    webhookPublicKey: () => {
      reads++;
      return new Promise((r) => setTimeout(() => r(mockCfg.webhookPublicKey), 10));
    },
  });
  const ev = event();
  const sig = signWebhook(ev);
  const all = await Promise.all([1, 2, 3, 4].map(() => adapter.verifySignature(ev, sig)));
  assert.deepEqual(all, [true, true, true, true]);
  assert.equal(reads, 1);
});
