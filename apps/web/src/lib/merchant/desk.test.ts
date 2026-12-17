import assert from "node:assert/strict";
import { test } from "node:test";
import type { HoldRecord } from "../arrha/types.ts";
import { isOpen, mergeDeskHolds, remainingOf } from "./desk.ts";

const M = "GMERCHANT";

function first(list: HoldRecord[]): HoldRecord {
  const h = list.at(0);
  assert.ok(h, "expected at least one hold");
  return h;
}

function hold(over: Partial<HoldRecord> & { id: string }): HoldRecord {
  return {
    merchant: M,
    merchantName: "Hotel",
    reference: "Room 204",
    token: "CUSDC",
    payer: null,
    ruleId: null,
    authorized: 200_0000000n,
    captured: 0n,
    expiresAt: "2026-12-20T10:00:00.000Z",
    validUntilLedger: null,
    createdAt: "2026-12-18T10:00:00.000Z",
    updatedAt: "2026-12-18T10:00:00.000Z",
    status: "requested",
    verification: { state: "unchecked" },
    events: [],
    ...over,
  };
}

test("a request made here shows before the chain scan knows it (M-01)", () => {
  const local = [hold({ id: "r1" })];
  const out = mergeDeskHolds([], local, M);
  assert.deepEqual(
    out.map((h) => [h.id, h.status]),
    [["r1", "requested"]],
  );
});

test("requests for another merchant are left out", () => {
  const out = mergeDeskHolds([], [hold({ id: "r1", merchant: "GOTHER" })], M);
  assert.equal(out.length, 0);
});

test("on a tie the chain record wins, so its verification is kept", () => {
  const chain = [
    hold({ id: "r1", status: "active", verification: { state: "verified", at: "x" } }),
  ];
  const out = mergeDeskHolds(chain, [hold({ id: "r1" })], M);
  assert.equal(first(out).status, "active");
  assert.equal(first(out).verification.state, "verified");
});

test("a newer local cancel beats a stale chain list", () => {
  const chain = [hold({ id: "r1" })];
  const local = [hold({ id: "r1", status: "cancelled", updatedAt: "2026-12-18T10:05:00.000Z" })];
  assert.equal(first(mergeDeskHolds(chain, local, M)).status, "cancelled");
});

test("newest first", () => {
  const out = mergeDeskHolds(
    [hold({ id: "old", createdAt: "2026-12-18T09:00:00.000Z" })],
    [hold({ id: "new", createdAt: "2026-12-18T11:00:00.000Z" })],
    M,
  );
  assert.deepEqual(
    out.map((h) => h.id),
    ["new", "old"],
  );
});

test("open means waiting for the guest or held", () => {
  assert.equal(isOpen(hold({ id: "a", status: "requested" })), true);
  assert.equal(isOpen(hold({ id: "b", status: "active" })), true);
  assert.equal(isOpen(hold({ id: "c", status: "captured" })), false);
});

test("what is left to capture after a partial capture", () => {
  assert.equal(remainingOf(hold({ id: "a", captured: 50_0000000n })), 150_0000000n);
  assert.equal(remainingOf(hold({ id: "b", captured: 250_0000000n })), 0n);
});
