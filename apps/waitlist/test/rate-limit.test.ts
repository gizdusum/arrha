import assert from "node:assert/strict";
import { test } from "node:test";
import { RateLimiter } from "../src/rate-limit.ts";

test("the per-IP window slides", () => {
  const r = new RateLimiter({ ipLimit: 2, ipWindowMs: 1000, globalHourly: 100 });
  assert.equal(r.take("a", 0), "ok");
  assert.equal(r.take("a", 10), "ok");
  assert.equal(r.take("a", 20), "ip");
  assert.equal(r.take("a", 1001), "ok");
});

test("the global cap resets after an hour", () => {
  const r = new RateLimiter({ ipLimit: 10, ipWindowMs: 1000, globalHourly: 1 });
  assert.equal(r.take("a", 0), "ok");
  assert.equal(r.take("b", 1), "global");
  assert.equal(r.take("b", 3_600_000), "ok");
});

test("memory stays bounded however many clients appear", () => {
  const r = new RateLimiter({ ipLimit: 1, ipWindowMs: 60_000, globalHourly: 1e9, maxKeys: 100 });
  for (let i = 0; i < 1000; i++) r.take(`10.0.${i >> 8}.${i & 255}`, i);
  assert.equal(r.trackedIps, 100);
});
