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

test("parseUsdc: a comma is the decimal mark on phones that only offer a comma", () => {
  assert.equal(parseUsdc("12,5"), parseUsdc("12.5"));
  assert.equal(parseUsdc("120,50"), parseUsdc("120.50"));
  assert.equal(parseUsdc(" 0,05 "), parseUsdc("0.05"));
});

test("parseUsdc: a comma that could be a thousands mark is refused, never guessed", () => {
  for (const s of ["1,200", "1,200.50", "1.200,50", "1,2,3", "12,", ",5", "12,345", "-1,5"]) {
    assert.throws(() => parseUsdc(s), /Enter an amount like/, s);
  }
});
