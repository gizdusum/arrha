import { strict as assert } from "node:assert";
import { test } from "node:test";
import { MOCK_STARTING_BALANCE, MockHoldBackend, type KeyValueStore } from "./mock-backend.ts";
import type { PayerSigner } from "./types.ts";

const USDC = 10_000_000n;
const MERCHANT = "GMERCHANT";
const payer: PayerSigner = { address: "CPAYER", signAuthEntry: async (b64) => b64 };

function setup(start = new Date("2026-12-20T10:00:00Z")) {
  let now = start;
  const mem = new Map<string, string>();
  const store: KeyValueStore = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) };
  const backend = new MockHoldBackend(store, () => now);
  return { backend, store, advance: (ms: number) => (now = new Date(now.getTime() + ms)) };
}

async function activeHold(b: MockHoldBackend, amount = 200n * USDC) {
  const req = await b.createHoldRequest({
    merchant: MERCHANT,
    merchantName: "Hotel",
    reference: "room 12",
    amount,
    expiresAt: new Date("2026-12-23T10:00:00Z"),
  });
  return b.approveHold(req.id, payer);
}

test("approve moves funds from available to held", async () => {
  const { backend } = setup();
  await activeHold(backend);
  const bal = await backend.getBalances(payer.address);
  assert.equal(bal.held, 200n * USDC);
  assert.equal(bal.available, MOCK_STARTING_BALANCE - 200n * USDC);
});

test("final partial capture releases the remainder", async () => {
  const { backend } = setup();
  const h = await activeHold(backend);
  const after = await backend.capture({ holdId: h.id, amount: 150n * USDC });
  assert.equal(after.status, "captured");
  const bal = await backend.getBalances(payer.address);
  assert.equal(bal.held, 0n);
  assert.equal(bal.total, MOCK_STARTING_BALANCE - 150n * USDC);
});

test("over-capture is rejected, also across partial captures", async () => {
  const { backend } = setup();
  const h = await activeHold(backend);
  await assert.rejects(backend.capture({ holdId: h.id, amount: 201n * USDC }), { code: "OVER_CAPTURE" });
  await backend.capture({ holdId: h.id, amount: 150n * USDC, final: false });
  await assert.rejects(backend.capture({ holdId: h.id, amount: 51n * USDC }), { code: "OVER_CAPTURE" });
});

test("capture after expiry is rejected", async () => {
  const { backend, advance } = setup();
  const h = await activeHold(backend);
  advance(4 * 24 * 3600 * 1000);
  await assert.rejects(backend.capture({ holdId: h.id, amount: 1n }), { code: "BAD_STATE" });
  assert.equal((await backend.getHold(h.id))?.status, "expired");
  assert.equal((await backend.getBalances(payer.address)).held, 0n);
});

test("approval beyond available balance is rejected", async () => {
  const { backend } = setup();
  await activeHold(backend, 400n * USDC);
  const req = await backend.createHoldRequest({
    merchant: MERCHANT,
    merchantName: "Hotel",
    reference: "",
    amount: 200n * USDC,
    expiresAt: new Date("2026-12-23T10:00:00Z"),
  });
  await assert.rejects(backend.approveHold(req.id, payer), { code: "INSUFFICIENT_FUNDS" });
});

test("zero amount is rejected", async () => {
  const { backend } = setup();
  await assert.rejects(
    backend.createHoldRequest({ merchant: MERCHANT, merchantName: "H", reference: "", amount: 0n, expiresAt: new Date("2027-01-01") }),
    { code: "INVALID_AMOUNT" },
  );
});

test("state survives a reload from storage (bigint round-trip)", async () => {
  const { backend, store } = setup();
  const h = await activeHold(backend);
  const again = new MockHoldBackend(store, () => new Date("2026-12-20T11:00:00Z"));
  const got = await again.getHold(h.id);
  assert.equal(got?.authorized, 200n * USDC);
  assert.equal(got?.status, "active");
});
