import assert from "node:assert/strict";
import { test } from "node:test";
import { MemoryRateLimitStore } from "@arrha/relay";
import { readPass, sha256Hex } from "./gate.ts";
import { UNLOCK_TRIES, UNLOCK_WINDOW_MS, tryUnlock } from "./unlock.ts";

const SECRET = "test-secret-test-secret-test-secret-0123";
const NOW = 1_800_000_000_000;

test("a right code gets a 30-day pass and gives its try back; wrong codes are limited per IP", async () => {
  const config = { hashes: [await sha256Hex("ARRHA-K7M2QX")], secret: SECRET };
  const store = new MemoryRateLimitStore();
  const deps = { store, ip: "1.2.3.4", config, nowMs: NOW };

  const ok = await tryUnlock("arrha k7m2qx", deps);
  assert.ok(ok.ok);
  assert.equal(ok.expS, NOW / 1000 + 30 * 86400);
  assert.equal((await readPass(ok.token, config, NOW / 1000))?.scope, "full");
  assert.equal(await store.count("beta:unlock:ip:1.2.3.4", NOW), 0, "a right code is not counted");

  for (let i = 0; i < UNLOCK_TRIES; i++) {
    assert.deepEqual(await tryUnlock("wrong", deps), { ok: false, status: 401 });
  }
  const limited = await tryUnlock("ARRHA-K7M2QX", deps);
  assert.ok(!limited.ok && limited.status === 429, "even the right code waits");
  assert.equal(limited.retryAfterS, UNLOCK_WINDOW_MS / 1000);
  // Another address is not affected; the window ends.
  assert.ok((await tryUnlock("ARRHA-K7M2QX", { ...deps, ip: "5.6.7.8" })).ok);
  assert.ok((await tryUnlock("ARRHA-K7M2QX", { ...deps, nowMs: NOW + UNLOCK_WINDOW_MS })).ok);
});
