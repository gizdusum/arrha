import assert from "node:assert/strict";
import { test } from "node:test";
import { localeCookie, parseLocale } from "./locale.ts";
import { en, makeT } from "./translate.ts";

const tr = makeT("tr", {
  "Charge {amount}": "{amount} tahsil et",
  "Nothing moved.": "Para hareket etmedi.",
  "This hold needs {amount} more.": "Bu ön provizyon için {amount} daha gerekiyor.",
  "Release##verb": "Serbest bırak",
});

test("English is the text itself, values filled in, notes never shown", () => {
  assert.equal(en("Charge {amount}", { amount: "$140" }), "Charge $140");
  assert.equal(en("Release##verb"), "Release");
  assert.equal(en.money("$1,200.50"), "$1,200.50");
});

test("Turkish puts the value where it belongs and writes money its own way", () => {
  assert.equal(tr("Charge {amount}", { amount: "$1,200.50" }), "1.200,50\u00a0$ tahsil et");
  assert.equal(tr("Release##verb"), "Serbest bırak");
  assert.equal(tr.money("-$140"), "-140\u00a0$");
  assert.equal(tr.number("1,200.50"), "1.200,50");
});

test("a missing entry shows English, not a key", () => {
  assert.equal(tr("Not there yet"), "Not there yet");
  assert.equal(tr("constructor"), "constructor");
});

test("a finished sentence finds the entry it was made from", () => {
  assert.equal(
    tr.message("This hold needs $20 more. Nothing moved."),
    "Bu ön provizyon için 20\u00a0$ daha gerekiyor. Para hareket etmedi.",
  );
  assert.equal(tr.message("HostError: xyz"), "HostError: xyz");
});

test("only the two languages are accepted", () => {
  assert.equal(parseLocale("tr"), "tr");
  assert.equal(parseLocale("TR; Path=/evil"), null);
  assert.match(localeCookie("tr", true), /^arrha-lang=tr; Path=\/; .*; Secure$/);
});
