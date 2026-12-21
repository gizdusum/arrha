import assert from "node:assert/strict";
import { test } from "node:test";
import { formatMoney, formatUsdc, parseUsdc } from "./amount.ts";

test("formatMoney: whole amounts drop the cents", () => {
  assert.equal(formatMoney(parseUsdc("200")), "$200");
  assert.equal(formatMoney(parseUsdc("1200")), "$1,200");
  assert.equal(formatMoney(0n), "$0");
});

test("formatMoney: cents stay, as formatUsdc shows them", () => {
  assert.equal(formatMoney(parseUsdc("12.5")), "$12.50");
  assert.equal(formatMoney(parseUsdc("0.1234567")), "$0.1234567");
  assert.equal(formatUsdc(parseUsdc("12.5")), "12.50");
});

test("formatMoney: a negative amount puts the sign before the dollar", () => {
  assert.equal(formatMoney(-parseUsdc("140")), "-$140");
});
