import assert from "node:assert/strict";
import { test } from "node:test";
import { holdWindow } from "../../../lib/arrha/chain/ledger-time.ts";
import { DEFAULT_EXPIRY, EXPIRY_OPTIONS, expiresAtFor } from "./request-expiry.ts";

const now = new Date("2026-12-20T13:18:00Z");
// The pace the guest's approval plans with: 5 s nominal plus the 25 % margin.
const clock = { latest: 6_349_808, secondsPerLedger: 5 };

test("each option sets its own end, and 1 hour stays 1 hour", () => {
  const ms = EXPIRY_OPTIONS.map((o) => expiresAtFor(o.id, now).getTime() - now.getTime());
  assert.deepEqual(ms, [3_600_000, 86_400_000, 259_200_000, 604_800_000]);
});

test("regression: 1 hour (demo) becomes 576 ledgers on chain, not the 13805 of 1 night", () => {
  const oneHour = holdWindow(expiresAtFor("1h", now), now, clock);
  assert.equal(oneHour.validUntil - clock.latest, 576);
  assert.ok(oneHour.endsBy.getTime() <= now.getTime() + 3_600_000);
  const oneNight = holdWindow(expiresAtFor("1n", now), now, clock);
  assert.equal(oneNight.validUntil - clock.latest, 13_824);
});

test("an unknown or missing choice is refused, never replaced by a default", () => {
  for (const bad of [null, "", "3600000", "1 night", "12h"]) {
    assert.throws(() => expiresAtFor(bad, now), /Choose how long/);
  }
});

test("the default is one of the offered options", () => {
  assert.ok(EXPIRY_OPTIONS.some((o) => o.id === DEFAULT_EXPIRY));
});
