import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultRequestAmount } from "./request-defaults.ts";

test("testnet requests start at the demo story's 200 deposit", () => {
  assert.equal(defaultRequestAmount("smart-account"), "200");
});

test("the offline demo starts at the same 200 deposit", () => {
  assert.equal(defaultRequestAmount("mock"), "200");
});
