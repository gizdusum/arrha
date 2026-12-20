import assert from "node:assert/strict";
import { test } from "node:test";
import { formatUsdc } from "../../lib/arrha/amount.ts";
import { EVENTS, LIFE_HOURS, STOPS, clockAt, momentAt } from "./hold-slider-model.ts";

const f = formatUsdc;

test("the slider's clock runs from Friday 15:00 to Monday 12:00", () => {
  assert.equal(clockAt(0), "Fri 15:00");
  assert.equal(clockAt(9), "Sat 00:00");
  assert.equal(clockAt(44), "Sun 11:00");
  assert.equal(clockAt(LIFE_HOURS), "Mon 12:00");
});

test("money is conserved at every hour: free + held + captured is the start balance", () => {
  for (let h = 0; h <= LIFE_HOURS; h++) {
    const m = momentAt(h);
    assert.equal(f(m.free + m.held + m.merchant), "500.00", `hour ${String(h)}`);
    assert.ok(m.held >= 0n && m.free >= 0n);
  }
});

test("each moment tells the hold's story", () => {
  assert.equal(f(momentAt(0).held), "0.00");
  assert.equal(f(momentAt(1).held), "200.00");
  assert.equal(f(momentAt(43).merchant), "140.00");
  assert.match(momentAt(44).summary, /201 of the 200, was refused/);
  assert.equal(f(momentAt(44).merchant), "140.00");
  assert.equal(f(momentAt(44).held), "60.00");
  assert.equal(f(momentAt(45).free), "360.00");
  assert.equal(f(momentAt(45).held), "0.00");
  assert.match(momentAt(LIFE_HOURS).summary, /the hold is over/);
  // Out of range is clamped, never an error.
  assert.equal(momentAt(-5).clock, "Fri 15:00");
  assert.equal(momentAt(500).events.length, EVENTS.length);
});

test("every stop is an event, and the log never claims more than happened", () => {
  for (const s of STOPS)
    assert.ok(
      EVENTS.some((e) => e.at === s.at),
      s.label,
    );
  assert.deepEqual(
    momentAt(44).events.map((e) => e.kind),
    ["request", "approve", "capture", "refused"],
  );
});
