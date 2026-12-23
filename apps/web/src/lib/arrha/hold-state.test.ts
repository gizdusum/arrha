import assert from "node:assert/strict";
import { test } from "node:test";
import { chargedAndClosed } from "./hold-state.ts";

test("a charged hold reads as charged however its rest went back, never as released", () => {
  for (const status of ["captured", "released", "expired"] as const) {
    assert.equal(chargedAndClosed({ status, captured: 1n }), true, status);
    assert.equal(chargedAndClosed({ status, captured: 0n }), false, status);
  }
  // Part charged, part still held: it is still a hold.
  assert.equal(chargedAndClosed({ status: "active", captured: 1n }), false);
});
