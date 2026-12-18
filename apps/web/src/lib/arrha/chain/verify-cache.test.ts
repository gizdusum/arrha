import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChainHold } from "./reader.ts";
import { holdStateKey, VERIFY_MAX_AGE_MS, VerificationCache } from "./verify-cache.ts";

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
  cache.put("h1", key, VERIFIED);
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
    cache.put("h1", base, VERIFIED);
    assert.notEqual(key, base);
    assert.equal(cache.get("h1", key), null);
    // The stale entry is gone, not just skipped.
    assert.equal(cache.get("h1", base), null);
  }
});

test("a failed check is never kept and drops an earlier pass", () => {
  const { cache } = setup();
  const key = holdStateKey(HOLD, "active", null);
  cache.put("h1", key, { state: "failed", reason: "guard off" });
  assert.equal(cache.get("h1", key), null);
  cache.put("h1", key, VERIFIED);
  cache.put("h1", key, { state: "failed", reason: "guard off" });
  assert.equal(cache.get("h1", key), null);
  cache.put("h1", key, { state: "unchecked" });
  assert.equal(cache.get("h1", key), null);
});

test("a pass is checked again after the longest reuse time, and can be forgotten", () => {
  const { cache, advance } = setup();
  const key = holdStateKey(HOLD, "active", null);
  cache.put("h1", key, VERIFIED);
  advance(VERIFY_MAX_AGE_MS - 1);
  assert.deepEqual(cache.get("h1", key), VERIFIED);
  advance(1);
  assert.equal(cache.get("h1", key), null);
  cache.put("h1", key, VERIFIED);
  cache.forget("h1");
  assert.equal(cache.get("h1", key), null);
});
