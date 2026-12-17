import assert from "node:assert/strict";
import { test } from "node:test";
import { EmailSchema, readForm } from "../src/validate.ts";

test("emails are trimmed, normalized and lowercased", () => {
  assert.equal(EmailSchema.parse("  Ada.Lovelace@Example.COM "), "ada.lovelace@example.com");
});

test("bad, overlong or formula-like addresses are refused", () => {
  for (const bad of [
    "",
    "not-an-email",
    "a@b",
    "two@@example.com",
    "=cmd@example.com",
    "+1@example.com",
    "-x@example.com",
    `${"a".repeat(64)}@${"b".repeat(186)}.com`, // 255 characters
    "a b@example.com",
    "x@example.com\nBcc: y@example.com",
  ]) {
    assert.equal(EmailSchema.safeParse(bad).success, false, bad);
  }
  assert.equal(EmailSchema.safeParse(`${"a".repeat(60)}@${"b".repeat(189)}.com`).success, true);
});

test("the form needs a valid email and the consent box", () => {
  assert.deepEqual(readForm("email=a%40example.com&consent=yes"), {
    kind: "ok",
    email: "a@example.com",
  });
  assert.deepEqual(readForm("email=a%40example.com"), { kind: "no-consent" });
  assert.deepEqual(readForm("email=a%40example.com&consent=on"), { kind: "no-consent" });
  assert.deepEqual(readForm("email=nope&consent=yes"), { kind: "invalid-email" });
  assert.deepEqual(readForm(""), { kind: "invalid-email" });
});

test("a filled honeypot wins over everything else", () => {
  assert.deepEqual(readForm("email=a%40example.com&consent=yes&website=x"), { kind: "honeypot" });
});
