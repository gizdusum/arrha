import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MAX_HOLD_LEDGERS,
  holdWindow,
  ledgerEndsBy,
  plannedSecondsPerLedger,
} from "./ledger-time.ts";

const now = new Date("2026-12-20T10:00:00Z");
const DAY = 86_400_000;

/** Wall-clock time at which ledger `validUntil` closes if every ledger takes `seconds`. */
const closesAt = (validUntil: number, latest: number, seconds: number) =>
  now.getTime() + (validUntil - latest) * seconds * 1000;

test("plans with slow ledgers: never below 5 s, plus 25 %", () => {
  assert.equal(plannedSecondsPerLedger({ latest: 1, secondsPerLedger: 5 }), 6.25);
  assert.equal(plannedSecondsPerLedger({ latest: 1, secondsPerLedger: 4.2 }), 6.25);
  assert.equal(plannedSecondsPerLedger({ latest: 1, secondsPerLedger: 5.8 }), 7.25);
  assert.equal(plannedSecondsPerLedger({ latest: 1, secondsPerLedger: Number.NaN }), 6.25);
});

test("a 24 h hold ends before the shown time even when ledgers close at 5.8 s", () => {
  const expiresAt = new Date(now.getTime() + DAY);
  // Measured 5 s, real pace turns out to be 5.8 s after approval.
  const w = holdWindow(expiresAt, now, { latest: 1000, secondsPerLedger: 5 });
  assert.ok(closesAt(w.validUntil, 1000, 5.8) <= expiresAt.getTime());
  assert.ok(closesAt(w.validUntil, 1000, 6.25) <= expiresAt.getTime());
  assert.ok(w.endsBy.getTime() <= expiresAt.getTime());
  // Measured slow ledgers are planned slower still.
  const slow = holdWindow(expiresAt, now, { latest: 1000, secondsPerLedger: 5.8 });
  assert.ok(closesAt(slow.validUntil, 1000, 7.2) <= expiresAt.getTime());
  assert.ok(slow.validUntil < w.validUntil);
});

test("the old 5 s sizing would have outlived the shown time at 5.8 s", () => {
  const ledgers5s = DAY / 1000 / 5;
  assert.ok(closesAt(1000 + ledgers5s, 1000, 5.8) > now.getTime() + DAY);
});

test("rounds down, refuses past and over-31-day expiries", () => {
  const clock = { latest: 1000, secondsPerLedger: 5 };
  assert.equal(holdWindow(new Date(now.getTime() + 3600_000), now, clock).validUntil, 1000 + 576);
  assert.equal(holdWindow(new Date(now.getTime() + 12_999), now, clock).validUntil, 1002);
  assert.throws(() => holdWindow(new Date(now.getTime() + 6_000), now, clock), {
    code: "EXPIRED",
  });
  assert.throws(() => holdWindow(now, now, clock), { code: "EXPIRED" });
  assert.throws(() => holdWindow(new Date(now.getTime() + 32 * DAY), now, clock), {
    code: "BAD_STATE",
  });
  const max = holdWindow(new Date(now.getTime() + 31 * DAY), now, clock);
  assert.ok(max.validUntil - 1000 <= MAX_HOLD_LEDGERS);
  assert.ok(max.endsBy.getTime() <= now.getTime() + 31 * DAY);
});

test("the shown end is recomputed from the current ledger, never before the planned close", () => {
  const clock = { latest: 2000, secondsPerLedger: 5 };
  assert.equal(ledgerEndsBy(2100, clock, now).getTime(), now.getTime() + 100 * 6.25 * 1000);
  assert.equal(ledgerEndsBy(1900, clock, now).getTime(), now.getTime());
});
