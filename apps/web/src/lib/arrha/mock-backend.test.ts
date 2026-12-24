import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  MOCK_STARTING_BALANCE,
  MockHoldBackend,
  mockMerchantSigner,
  type KeyValueStore,
} from "./mock-backend.ts";
import type { CreateHoldRequestInput, PayerSigner } from "./types.ts";

const USDC = 10_000_000n;
const TOKEN = "mock:USDC";
const MERCHANT = "GMERCHANT";
const merchant = mockMerchantSigner(MERCHANT);
const otherMerchant = mockMerchantSigner("GOTHER");
const unused = () => Promise.reject(new Error("mock must not call the signer"));
const payer: PayerSigner = {
  address: "CPAYER",
  signHoldRule: unused,
  signSpend: unused,
  signRemoveRule: unused,
};

function setup(start = new Date("2026-12-20T10:00:00Z")) {
  let now = start;
  const mem = new Map<string, string>();
  const store: KeyValueStore = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => void mem.set(k, v),
  };
  const backend = new MockHoldBackend(store, () => now);
  return { backend, store, advance: (ms: number) => (now = new Date(now.getTime() + ms)) };
}

function request(amount = 200n * USDC): CreateHoldRequestInput {
  return {
    merchant: MERCHANT,
    merchantName: "Hotel",
    reference: "room 12",
    token: TOKEN,
    amount,
    expiresAt: new Date("2026-12-23T10:00:00Z"),
  };
}

async function activeHold(b: MockHoldBackend, amount = 200n * USDC) {
  const req = await b.createHoldRequest(request(amount));
  return b.approveHold(req.id, payer);
}

test("approve moves funds from available to held and assigns a rule id", async () => {
  const { backend } = setup();
  const h1 = await activeHold(backend);
  const h2 = await activeHold(backend, 50n * USDC);
  assert.equal(h1.ruleId, 1); // rule 0 is the account's default (guarded) rule
  assert.equal(h2.ruleId, 2);
  const bal = await backend.getBalances(payer.address, TOKEN);
  assert.equal(bal.held, 250n * USDC);
  assert.equal(bal.available, MOCK_STARTING_BALANCE - 250n * USDC);
});

test("final partial capture releases the remainder", async () => {
  const { backend } = setup();
  const h = await activeHold(backend);
  const after = await backend.capture(
    { holdId: h.id, amount: 150n * USDC, capturedSeen: 0n },
    merchant,
  );
  assert.equal(after.status, "captured");
  const bal = await backend.getBalances(payer.address, TOKEN);
  assert.equal(bal.held, 0n);
  assert.equal(bal.total, MOCK_STARTING_BALANCE - 150n * USDC);
});

test("over-capture is rejected, also across partial captures", async () => {
  const { backend } = setup();
  const h = await activeHold(backend);
  await assert.rejects(
    backend.capture({ holdId: h.id, amount: 201n * USDC, capturedSeen: 0n }, merchant),
    {
      code: "OVER_CAPTURE",
    },
  );
  await backend.capture(
    { holdId: h.id, amount: 140n * USDC, final: false, capturedSeen: 0n },
    merchant,
  );
  await assert.rejects(
    backend.capture({ holdId: h.id, amount: 61n * USDC, capturedSeen: 140n * USDC }, merchant),
    {
      code: "OVER_CAPTURE",
    },
  );
});

test("only the hold's merchant can capture or release", async () => {
  const { backend } = setup();
  const h = await activeHold(backend);
  await assert.rejects(
    backend.capture({ holdId: h.id, amount: 1n, capturedSeen: 0n }, otherMerchant),
    {
      code: "WRONG_SIGNER",
    },
  );
  await assert.rejects(backend.release(h.id, otherMerchant, 0n), { code: "WRONG_SIGNER" });
});

test("capture after expiry is rejected", async () => {
  const { backend, advance } = setup();
  const h = await activeHold(backend);
  advance(4 * 24 * 3600 * 1000);
  await assert.rejects(backend.capture({ holdId: h.id, amount: 1n, capturedSeen: 0n }, merchant), {
    code: "BAD_STATE",
  });
  assert.equal((await backend.getHold(h.id))?.status, "expired");
  assert.equal((await backend.getBalances(payer.address, TOKEN)).held, 0n);
});

test("approval beyond available balance is rejected", async () => {
  const { backend } = setup();
  await activeHold(backend, 150n * USDC);
  const req = await backend.createHoldRequest(request());
  await assert.rejects(backend.approveHold(req.id, payer), { code: "INSUFFICIENT_FUNDS" });
});

test("payer cannot spend held funds, can spend the rest", async () => {
  const { backend } = setup();
  await activeHold(backend);
  await assert.rejects(backend.payerTransfer(payer, TOKEN, "GFRIEND", 51n * USDC), {
    code: "INSUFFICIENT_FUNDS",
  });
  await backend.payerTransfer(payer, TOKEN, "GFRIEND", 50n * USDC);
  const bal = await backend.getBalances(payer.address, TOKEN);
  assert.equal(bal.available, 0n);
  assert.equal(bal.held, 200n * USDC);
});

test("release frees the hold for the payer", async () => {
  const { backend } = setup();
  const h = await activeHold(backend);
  await backend.capture(
    { holdId: h.id, amount: 140n * USDC, final: false, capturedSeen: 0n },
    merchant,
  );
  const after = await backend.release(h.id, merchant, 140n * USDC);
  assert.equal(after.status, "released");
  assert.equal((await backend.getBalances(payer.address, TOKEN)).held, 0n);
});

test("merchant can cancel a request but not an active hold that way", async () => {
  const { backend } = setup();
  const req = await backend.createHoldRequest(request());
  assert.equal((await backend.cancelRequest(req.id)).status, "cancelled");
  await assert.rejects(backend.approveHold(req.id, payer), { code: "BAD_STATE" });
  const h = await activeHold(backend);
  await assert.rejects(backend.cancelRequest(h.id), { code: "BAD_STATE" });
});

test("zero amount is rejected", async () => {
  const { backend } = setup();
  await assert.rejects(backend.createHoldRequest(request(0n)), { code: "INVALID_AMOUNT" });
});

test("state survives a reload from storage (bigint round-trip)", async () => {
  const { backend, store } = setup();
  const h = await activeHold(backend);
  const again = new MockHoldBackend(store, () => new Date("2026-12-20T11:00:00Z"));
  const got = await again.getHold(h.id);
  assert.ok(got);
  assert.equal(got.authorized, 200n * USDC);
  assert.equal(got.status, "active");
  assert.equal(got.ruleId, 1);
});

test("the payer removes closed holds only; the merchant keeps its record", async () => {
  const { backend } = setup();
  const open = await activeHold(backend);
  const done = await activeHold(backend, 50n * USDC);
  await backend.release(done.id, merchant, 0n);
  await assert.rejects(backend.removeClosedHold(open.id, payer), { code: "BAD_STATE" });
  await backend.removeClosedHold(done.id, payer);
  await assert.rejects(backend.removeClosedHold(done.id, payer), { code: "NOT_FOUND" });
  const mine = await backend.listHolds({ payer: payer.address });
  assert.deepEqual(
    mine.map((h) => h.id),
    [open.id],
  );
  const theirs = await backend.listHolds({ merchant: MERCHANT });
  assert.equal(theirs.length, 2);
  const req = await backend.createHoldRequest(request());
  await assert.rejects(backend.removeClosedHold(req.id, payer), { code: "NOT_FOUND" });
});

test("a charge or release from a stale screen is refused before anything moves", async () => {
  const { backend } = setup();
  const h = await activeHold(backend);
  const charge = { holdId: h.id, amount: 20n * USDC, final: false, capturedSeen: 0n };
  await backend.capture(charge, merchant);
  await assert.rejects(backend.capture(charge, merchant), { code: "CHANGED" });
  await assert.rejects(backend.release(h.id, merchant, 0n), { code: "CHANGED" });
  assert.equal((await backend.getHold(h.id))?.captured, 20n * USDC);
});
