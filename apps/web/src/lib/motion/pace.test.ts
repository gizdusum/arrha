import assert from "node:assert/strict";
import { test } from "node:test";
import { PACE, paced } from "./pace.ts";

test("a gentle wheel tick passes whole, a hard one is held to the pace", () => {
  assert.equal(paced(100, 0, 900), 100);
  assert.equal(paced(-100, 0, 900), -100);
  assert.equal(paced(2400, 0, 900), PACE * 900);
  assert.equal(paced(-2400, 0, 900), -PACE * 900);
});

test("ticks in a row never run further ahead than the pace, and turning back answers at once", () => {
  let lead = 0;
  for (let i = 0; i < 30; i++) lead += paced(120, lead, 900);
  assert.ok(Math.abs(lead - PACE * 900) < 1e-6);
  assert.equal(paced(120, lead, 900), 0);
  assert.equal(paced(-120, lead, 900), -120);
});
