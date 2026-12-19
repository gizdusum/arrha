import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultRequestAmount } from "./request-defaults.ts";

test("testnet requests start within the faucet's 50 USDC", () => {
  assert.equal(defaultRequestAmount("smart-account"), "20");
});

test("the offline demo starts at a hotel-sized deposit", () => {
  assert.equal(defaultRequestAmount("mock"), "200");
});
