import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { RelayClient, RelayRefusal } from "./relay-client.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function answer(body: unknown, status = 200) {
  globalThis.fetch = () => Promise.resolve(Response.json(body, { status }));
}

const client = new RelayClient("http://x/api/relay", "http://x/api/faucet");

test("the relay's PENDING status reaches the caller", async () => {
  answer({ success: true, data: { hash: "h1", status: "PENDING", action: "capture" } });
  assert.deepEqual(await client.submit("f", []), { hash: "h1", status: "PENDING" });
  answer({ success: true, data: { hash: "h2", status: "SUCCESS", registered: true } });
  assert.deepEqual(await client.submit("f", []), {
    hash: "h2",
    status: "SUCCESS",
    registered: true,
  });
});

test("an answer without a known status is refused, not taken as success", async () => {
  answer({ success: true, data: { hash: "h1" } });
  await assert.rejects(client.submit("f", []), (e: unknown) => {
    return e instanceof RelayRefusal && e.reason === "BAD_RESPONSE";
  });
  answer({ success: true, data: { hash: "h1", status: "MAYBE" } });
  await assert.rejects(client.submit("f", []), RelayRefusal);
});

test("a refusal keeps its reason", async () => {
  answer({ success: false, error: "Fee too high", reason: "FEE_OVER_CEILING", code: "X" }, 400);
  await assert.rejects(
    client.submit("f", []),
    (e: unknown) => e instanceof RelayRefusal && e.reason === "FEE_OVER_CEILING",
  );
});

test("wallet creation: EXISTS is success without a hash; other calls never accept it", async () => {
  answer({
    success: true,
    data: { status: "EXISTS", action: "createWallet", account: "CW", registered: false },
  });
  assert.deepEqual(await client.deployWallet("f"), {
    status: "EXISTS",
    account: "CW",
    registered: false,
  });
  await assert.rejects(
    client.submit("f", []),
    (e: unknown) => e instanceof RelayRefusal && e.reason === "BAD_RESPONSE",
  );
  answer({
    success: true,
    data: { hash: "h", status: "SUCCESS", action: "createWallet", account: "CW", registered: true },
  });
  assert.deepEqual(await client.deployWallet("f"), {
    status: "SUCCESS",
    hash: "h",
    account: "CW",
    registered: true,
  });
  answer({ success: true, data: { hash: "h", status: "SUCCESS" } });
  await assert.rejects(client.deployWallet("f"), RelayRefusal);
});

test("wallet creation: IN_FLIGHT (hash or null) is a wait, never accepted by other calls", async () => {
  for (const hash of [null, "h"]) {
    answer({
      success: true,
      data: { status: "IN_FLIGHT", action: "createWallet", account: "CW", hash },
    });
    assert.deepEqual(await client.deployWallet("f"), { status: "IN_FLIGHT", account: "CW" });
    await assert.rejects(
      client.submit("f", []),
      (e: unknown) => e instanceof RelayRefusal && e.reason === "BAD_RESPONSE",
    );
  }
});
