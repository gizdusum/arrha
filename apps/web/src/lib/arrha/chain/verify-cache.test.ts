import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChainHold } from "./reader.ts";
import {
  holdStateKey,
  mayReuseCheck,
  RECHECK_NEAR_END_LEDGERS,
  VERIFY_MAX_AGE_MS,
  VerificationCache,
} from "./verify-cache.ts";

const HOLD: ChainHold = {
  rule_id: 3,
  token: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  merchant: "GD4BVKSEUKL2AINU6ENPUJZ3Q5DCMPABUF2WTSBZVC33CBWJZBWYCA2L",
  authorized: 200_000_000n,
  captured: 0n,
  valid_until: 5000,
  released: false,
};
const VERIFIED = { state: "verified", at: "2026-12-20T10:00:00.000Z" } as const;

function setup() {
  let t = 1_000_000;
  const cache = new VerificationCache(() => t);
  return { cache, advance: (ms: number) => (t += ms) };
}

test("a passed check is reused for the same hold state", () => {
  const { cache } = setup();
  const key = holdStateKey(HOLD, "active", 200_000_000n);
  assert.equal(cache.get("h1", key), null);
  cache.put("h1", key, VERIFIED, cache.begin("h1"));
  assert.deepEqual(cache.get("h1", key), VERIFIED);
  assert.deepEqual(cache.get("h1", holdStateKey({ ...HOLD }, "active", 200_000_000n)), VERIFIED);
  assert.equal(cache.get("h2", key), null);
});

test("a capture, a release, the expiry or another amount needs a new check", () => {
  const base = holdStateKey(HOLD, "active", 200_000_000n);
  const changed = [
    holdStateKey({ ...HOLD, captured: 50_000_000n }, "active", 200_000_000n),
    holdStateKey({ ...HOLD, released: true }, "released", 200_000_000n),
    holdStateKey(HOLD, "expired", 200_000_000n),
    holdStateKey({ ...HOLD, valid_until: 6000 }, "active", 200_000_000n),
    holdStateKey(
      { ...HOLD, merchant: "GCBSONFTNYL32FU5OZBU4SAAPWKRD2IUV7ZPTPZWK3BUE3DXKIS3ZCWN" },
      "active",
      200_000_000n,
    ),
    holdStateKey(HOLD, "active", 100_000_000n),
    holdStateKey(HOLD, "active", null),
  ];
  for (const key of changed) {
    const { cache } = setup();
    cache.put("h1", base, VERIFIED, cache.begin("h1"));
    assert.notEqual(key, base);
    assert.equal(cache.get("h1", key), null);
    // The stale entry is gone, not just skipped.
    assert.equal(cache.get("h1", base), null);
  }
});

test("a failed check is never kept and drops an earlier pass", () => {
  const { cache } = setup();
  const key = holdStateKey(HOLD, "active", null);
  cache.put("h1", key, { state: "failed", reason: "guard off" }, cache.begin("h1"));
  assert.equal(cache.get("h1", key), null);
  cache.put("h1", key, VERIFIED, cache.begin("h1"));
  cache.put("h1", key, { state: "failed", reason: "guard off" }, cache.begin("h1"));
  assert.equal(cache.get("h1", key), null);
  cache.put("h1", key, { state: "unchecked" }, cache.begin("h1"));
  assert.equal(cache.get("h1", key), null);
});

test("a pass is checked again after the longest reuse time, and can be forgotten", () => {
  const { cache, advance } = setup();
  const key = holdStateKey(HOLD, "active", null);
  cache.put("h1", key, VERIFIED, cache.begin("h1"));
  advance(VERIFY_MAX_AGE_MS - 1);
  assert.deepEqual(cache.get("h1", key), VERIFIED);
  advance(1);
  assert.equal(cache.get("h1", key), null);
  cache.put("h1", key, VERIFIED, cache.begin("h1"));
  cache.forget("h1");
  assert.equal(cache.get("h1", key), null);
});

test("a slow pass that started before a newer check is not kept", () => {
  const { cache } = setup();
  const key = holdStateKey(HOLD, "active", null);
  const slow = cache.begin("h1");
  const newer = cache.begin("h1");
  // The newer check fails first (the payer changed a rule), then the older pass lands.
  cache.put("h1", key, { state: "failed", reason: "rule changed" }, newer);
  cache.put("h1", key, VERIFIED, slow);
  assert.equal(cache.get("h1", key), null);
  // Only the latest check's pass counts.
  const latest = cache.begin("h1");
  cache.put("h1", key, VERIFIED, latest);
  assert.deepEqual(cache.get("h1", key), VERIFIED);
});

test("forget also drops a pass still on its way", () => {
  const { cache } = setup();
  const key = holdStateKey(HOLD, "active", null);
  const inFlight = cache.begin("h1");
  cache.forget("h1");
  cache.put("h1", key, VERIFIED, inFlight);
  assert.equal(cache.get("h1", key), null);
});

test("a hold near its end is never reused, before the SDK's margin refuses it", () => {
  assert.ok(RECHECK_NEAR_END_LEDGERS > 120);
  const end = HOLD.valid_until;
  assert.equal(mayReuseCheck(HOLD, end - RECHECK_NEAR_END_LEDGERS - 1), true);
  assert.equal(mayReuseCheck(HOLD, end - RECHECK_NEAR_END_LEDGERS), false);
  // Within the SDK's own 120-ledger margin, where verifyHold says HOLD_EXPIRES_TOO_SOON.
  assert.equal(mayReuseCheck(HOLD, end - 120), false);
  assert.equal(mayReuseCheck(HOLD, end + 1), false);
});
