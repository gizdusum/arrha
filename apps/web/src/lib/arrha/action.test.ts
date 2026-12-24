import assert from "node:assert/strict";
import { test } from "node:test";
import { errorText, runAction } from "./action.ts";
import { MockHoldBackend, mockMerchantSigner } from "./mock-backend.ts";
import { HoldError, type PayerSigner } from "./types.ts";

const MERCHANT = "GMERCHANTXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX";
const PAYER = "CPAYERXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX";
const TOKEN = "mock:USDC";
const USDC = 10_000_000n;

const payer: PayerSigner = {
  address: PAYER,
  signHoldRule: () => Promise.resolve({ func: "mock", auth: [] }),
  signSpend: () => Promise.resolve({ func: "mock", auth: [] }),
  signRemoveRule: () => Promise.resolve({ func: "mock", auth: [] }),
};

test("runAction returns the value on success", async () => {
  assert.deepEqual(await runAction(() => Promise.resolve(7)), { ok: true, value: 7 });
});

test("runAction turns a rejection into an error outcome", async () => {
  const out = await runAction(() => Promise.reject(new HoldError("OVER_CAPTURE", "Too much")));
  assert.deepEqual(out, { ok: false, error: "Too much" });
});

test("runAction turns a synchronous throw into an error outcome", async () => {
  const out = await runAction(() => {
    throw new Error("Open your wallet first");
  });
  assert.deepEqual(out, { ok: false, error: "Open your wallet first" });
});

test("errorText never shows an empty or object message", () => {
  assert.match(errorText({ code: 1 }), /Something went wrong/);
  assert.match(errorText(new Error("")), /Something went wrong/);
  assert.match(errorText(undefined), /Something went wrong/);
  assert.equal(errorText("Passkey prompt was dismissed"), "Passkey prompt was dismissed");
});

test("a failed approve surfaces a message and leaves the request open", async () => {
  const b = new MockHoldBackend(null);
  const h = await b.createHoldRequest({
    merchant: MERCHANT,
    merchantName: "Hotel",
    reference: "Room 1",
    token: TOKEN,
    amount: 600n * USDC, // more than the 500 USDC mock balance
    expiresAt: new Date(Date.now() + 3600_000),
  });
  const out = await runAction(() => b.approveHold(h.id, payer));
  assert.deepEqual(out, {
    ok: false,
    error: "Available balance is lower than the hold amount",
  });
  const after = await b.getHold(h.id);
  assert.ok(after);
  assert.equal(after.status, "requested");
});

test("a failed capture surfaces a message and moves no funds", async () => {
  const b = new MockHoldBackend(null);
  const h = await b.createHoldRequest({
    merchant: MERCHANT,
    merchantName: "Hotel",
    reference: "Room 1",
    token: TOKEN,
    amount: 200n * USDC,
    expiresAt: new Date(Date.now() + 3600_000),
  });
  await b.approveHold(h.id, payer);
  const out = await runAction(() =>
    b.capture(
      { holdId: h.id, amount: 201n * USDC, capturedSeen: 0n },
      mockMerchantSigner(MERCHANT),
    ),
  );
  assert.deepEqual(out, {
    ok: false,
    error: "Capture is larger than what the payer approved",
  });
  const after = await b.getHold(h.id);
  assert.ok(after);
  assert.equal(after.status, "active");
  assert.equal(after.captured, 0n);
});
