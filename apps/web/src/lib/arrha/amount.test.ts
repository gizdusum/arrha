import assert from "node:assert/strict";
import { test } from "node:test";
import { formatMoney, formatUsdc, parseTyped, parseUsdc } from "./amount.ts";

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

test("parseTyped: a Turkish page reads the Turkish thousands dot", () => {
  assert.equal(parseTyped("1.200", "tr"), parseUsdc("1200"));
  assert.equal(parseTyped("12.345.678,5", "tr"), parseUsdc("12345678.5"));
  assert.equal(parseTyped("0,1234567", "tr"), parseUsdc("0.1234567"));
  assert.equal(parseTyped("12.50", "tr"), parseUsdc("12.50"));
  assert.equal(parseTyped("200", "tr"), parseUsdc("200"));
  for (const s of ["1.20,5", "1,200.50", "1.2.3", "12,", "-1,5"])
    assert.throws(() => parseTyped(s, "tr"), /Enter an amount like/, s);
});

test("parseTyped: an English page reads as before", () => {
  assert.equal(parseTyped("1.200", "en"), parseUsdc("1.2"));
  assert.throws(() => parseTyped("1,200", "en"), /Enter an amount like/);
});
