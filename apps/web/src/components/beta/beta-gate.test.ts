import assert from "node:assert/strict";
import { test } from "node:test";
import { gateFromStatus, guestOnlyFromStatus } from "./beta-gate.ts";

test("a guest pass only: locked, and the nav may hide Home and Desk", () => {
  const body = { gate: true, unlocked: false, guest: true };
  assert.equal(gateFromStatus(200, body), "locked");
  assert.equal(guestOnlyFromStatus(200, body), true);
});

test("a full pass, no pass, no gate or an error never count as guest only", () => {
  assert.equal(guestOnlyFromStatus(200, { gate: true, unlocked: true, guest: false }), false);
  assert.equal(guestOnlyFromStatus(200, { gate: true, unlocked: false, guest: false }), false);
  assert.equal(guestOnlyFromStatus(200, { gate: true, unlocked: false }), false);
  assert.equal(guestOnlyFromStatus(200, { gate: false, unlocked: true }), false);
  assert.equal(guestOnlyFromStatus(404, null), false);
  assert.equal(guestOnlyFromStatus(500, { guest: true }), false);
});
