import assert from "node:assert/strict";
import { test } from "node:test";
import { MemoryRateLimitStore } from "@arrha/relay";
import type { Pass } from "./gate.ts";
import { GUEST_BUDGET, spendGuestBudget } from "./guest-budget.ts";

const NOW = 1_800_000_000_000;
const guest = (requestId: string): Pass => ({
  scope: "guest",
  kid: "0123456789abcdef",
  expS: NOW / 1000 + 3600,
  requestId,
});

test("a request link's guests share a small relay and faucet budget; full passes do not", async () => {
  const store = new MemoryRateLimitStore();
  const a = guest("abc123def0");
  for (let i = 0; i < GUEST_BUDGET.faucet; i++) {
    assert.deepEqual(await spendGuestBudget(store, a, "faucet", NOW), { ok: true });
  }
  const over = await spendGuestBudget(store, a, "faucet", NOW);
  assert.ok(!over.ok && over.retryAfterS > 0);
  // Another guest with the same link shares it; the relay budget is separate.
  assert.equal(
    (await spendGuestBudget(store, { ...a, kid: a.kid }, "faucet", NOW + 1000)).ok,
    false,
  );
  assert.equal((await spendGuestBudget(store, a, "relay", NOW)).ok, true);
  // Another request has its own budget.
  assert.equal((await spendGuestBudget(store, guest("zzz123def0"), "faucet", NOW)).ok, true);
  // A full pass is not counted here.
  const full: Pass = { scope: "full", kid: a.kid, expS: a.expS, requestId: null };
  for (let i = 0; i < 10; i++) {
    assert.equal((await spendGuestBudget(store, full, "faucet", NOW)).ok, true);
  }
});
