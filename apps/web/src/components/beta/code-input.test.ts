import assert from "node:assert/strict";
import { test } from "node:test";
import { codeProblem, completeCode, tidyCode } from "./code-input.ts";

test("typing and pasting end in the code's own form", () => {
  assert.equal(tidyCode("arrha-k7m2qx"), "ARRHA-K7M2QX");
  assert.equal(tidyCode(" ARRHA K7M2QX "), "ARRHA-K7M2QX");
  assert.equal(tidyCode("arrhak7m2qx"), "ARRHA-K7M2QX");
  assert.equal(tidyCode("ARRHA--K7M2QX"), "ARRHA-K7M2QX");
  assert.equal(tidyCode("Your code: arrha-k7m2qx."), "ARRHA-K7M2QX");
  assert.equal(tidyCode("ARRHA-K7M2QXYZ"), "ARRHA-K7M2QX");
});

test("a half-typed prefix is left alone", () => {
  assert.equal(tidyCode("ar"), "AR");
  assert.equal(tidyCode("arrha"), "ARRHA");
  assert.equal(tidyCode("arrha-"), "ARRHA-");
  assert.equal(tidyCode("arrhak"), "ARRHA-K");
});

test("the six characters alone get the prefix on submit", () => {
  assert.equal(completeCode("k7m2qx"), "ARRHA-K7M2QX");
  assert.equal(completeCode("ARRHA-K7M2QX"), "ARRHA-K7M2QX");
  assert.equal(completeCode("k7m2"), "K7M2");
});

test("a code of the wrong shape is caught before the server", () => {
  assert.equal(codeProblem(""), "Enter your beta code.");
  assert.match(codeProblem("ARRHA-K7M") ?? "", /^Codes look like ARRHA-XXXXXX/);
  assert.equal(codeProblem("ARRHA-K7M2QX"), null);
  assert.equal(codeProblem("k7m2qx"), null);
});

/** Types into the field a character at a time; "<" is the delete key at the end. */
const type = (keys: string, from = "") =>
  Array.from(keys).reduce(
    (shown, k) => tidyCode(k === "<" ? shown.slice(0, -1) : shown + k, shown),
    from,
  );

test("24 Dec: deleting past the six characters keeps the prefix, and a correct code then works", () => {
  const eaten = type("arrha-k7m2qz<<<<<<<<<");
  assert.equal(eaten, "ARRHA-");
  assert.equal(type("k7m2qx", eaten), "ARRHA-K7M2QX");
  assert.equal(type("arrha-k7m2qx", eaten), "ARRHA-K7M2QX");
  assert.equal(tidyCode(`${eaten}ARRHA-K7M2QX`, eaten), "ARRHA-K7M2QX");
  assert.equal(tidyCode(`${eaten}k7m2qx`, eaten), "ARRHA-K7M2QX");
  // The cursor inside the prefix, too.
  assert.equal(tidyCode("ARRH-K7M2QX", "ARRHA-K7M2QX"), "ARRHA-K7M2QX");
  // Select all: delete, or type over it.
  assert.equal(tidyCode("", "ARRHA-K7M2QX"), "");
  assert.equal(tidyCode("a", "ARRHA-K7M2QX"), "A");
  assert.equal(tidyCode("ARRHA-B8N3RY", "ARRHA-K7M2QX"), "ARRHA-B8N3RY");
});
