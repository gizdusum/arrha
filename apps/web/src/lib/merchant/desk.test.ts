import assert from "node:assert/strict";
import { test } from "node:test";
import { EARLIER_TRY, LOST_ANSWER, RELEASE_AGAIN, SETTLE_MS } from "../arrha/sent.ts";
import type { HoldRecord } from "../arrha/types.ts";
import {
  AnnouncedOnce,
  barAmounts,
  confirmInput,
  endsSoon,
  SETTLED_NO,
  failureCopy,
  isOpen,
  mergeDeskHolds,
  afterOwnCharge,
  mayReleaseNow,
  movedPast,
  outcomeLine,
  overCaptureWarning,
  owedRelease,
  questionOver,
  receiptInput,
  remainingOf,
  timeLeft,
  tryFate,
  txEvents,
  verificationNotice,
} from "./desk.ts";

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

const U = 10_000_000n; // 1 USDC
const NOW = new Date("2026-12-18T10:00:00.000Z");
const at = (ms: number) => new Date(NOW.getTime() + ms).toISOString();

test("time left reads in front-desk terms, not ledgers", () => {
  assert.equal(timeLeft(at(2 * 86_400_000 + 23 * 3_600_000 + 5 * 60_000), NOW), "2 days 23 h left");
  assert.equal(timeLeft(at(3 * 86_400_000), NOW), "3 days left");
  assert.equal(timeLeft(at(5 * 3_600_000 + 30 * 60_000), NOW), "5 h 30 min left");
  assert.equal(timeLeft(at(58 * 60_000 + 10_000), NOW), "58 min left");
  assert.equal(timeLeft(at(30_000), NOW), "Less than a minute left");
  assert.equal(timeLeft(at(-1), NOW), "Expired");
  assert.equal(timeLeft(at(86_400_000 + 2 * 3_600_000), NOW), "1 day 2 h left");
  // A request waiting for the guest (A2-33): never "valid for 3 d left".
  assert.equal(timeLeft(at(3 * 86_400_000), NOW, "request"), "3 days left to approve");
  assert.equal(timeLeft(at(58 * 60_000 + 10_000), NOW, "request"), "58 min left to approve");
  assert.equal(timeLeft(at(-1), NOW, "request"), "Expired");
});

test("ends soon only in the last hour", () => {
  assert.equal(endsSoon(at(59 * 60_000), NOW), true);
  assert.equal(endsSoon(at(2 * 3_600_000), NOW), false);
  assert.equal(endsSoon(at(-1), NOW), false);
});

test("closed rows lead with the outcome (M-06)", () => {
  const base = { id: "a", authorized: 200n * U };
  assert.equal(
    outcomeLine(hold({ ...base, status: "captured", captured: 140n * U })),
    "Charged $140 · released $60",
  );
  assert.equal(
    outcomeLine(hold({ ...base, status: "captured", captured: 200n * U })),
    "Charged $200",
  );
  assert.equal(outcomeLine(hold({ ...base, status: "released" })), "Released $200 to the guest");
  assert.equal(
    outcomeLine(hold({ ...base, status: "released", captured: 5n * U })),
    "Charged $5 · released $195",
  );
  assert.equal(
    outcomeLine(hold({ ...base, status: "expired" })),
    "Expired · $200 back to the guest",
  );
  assert.match(outcomeLine(hold({ ...base, status: "declined" })), /nothing was held/);
  assert.match(outcomeLine(hold({ ...base, status: "cancelled" })), /nothing was held/);
});

test("the hold bar shows captured, held and released out of the authorized amount", () => {
  const base = { id: "a", authorized: 200n * U, captured: 140n * U };
  assert.deepEqual(barAmounts(hold({ ...base, status: "active" })), {
    held: 60n * U,
    captured: 140n * U,
    released: 0n,
  });
  assert.deepEqual(barAmounts(hold({ ...base, status: "captured" })), {
    held: 0n,
    captured: 140n * U,
    released: 60n * U,
  });
});

test("the confirmation is asked with the outcome of the capture (M-04)", () => {
  const h = hold({ id: "a", status: "active", authorized: 200n * U });
  assert.deepEqual(confirmInput(h, { kind: "capture", amount: 140n * U, final: true }), {
    kind: "capture",
    amount: 140n * U,
    releaseRest: 60n * U,
  });
  assert.deepEqual(confirmInput(h, { kind: "capture", amount: 140n * U, final: false }), {
    kind: "capture",
    amount: 140n * U,
    keepHeld: 60n * U,
  });
  const partly = hold({ ...h, captured: 5n * U });
  assert.deepEqual(confirmInput(partly, { kind: "release" }), {
    kind: "release",
    amount: 195n * U,
  });
});

test("over-capture stays possible but is called out: the chain refuses it", () => {
  const h = hold({ id: "a", status: "active", authorized: 20n * U, captured: 5n * U });
  assert.match(overCaptureWarning(h, 16n * U) ?? "", /more than the \$15 left/);
  assert.equal(overCaptureWarning(h, 15n * U), null);
});

test("receipts carry what moved and the action's own transaction", () => {
  const before = hold({ id: "a", status: "active", authorized: 200n * U });
  const since = NOW.toISOString();
  const closed = hold({
    ...before,
    status: "captured",
    captured: 140n * U,
    events: [
      { kind: "approved", at: at(-10_000), amount: 200n * U, txHash: "aa" },
      { kind: "captured", at: at(1_000), amount: 140n * U, txHash: "bb" },
      { kind: "released", at: at(2_000), amount: 60n * U, txHash: "cc" },
    ],
  });
  assert.deepEqual(
    receiptInput(before, closed, { kind: "capture", amount: 140n * U, final: true }, since),
    { kind: "capture", amount: 140n * U, released: 60n * U, txHash: "bb" },
  );
  const partial = hold({
    ...before,
    captured: 5n * U,
    events: [{ kind: "captured", at: at(1_000), amount: 5n * U, txHash: "dd" }],
  });
  assert.deepEqual(
    receiptInput(before, partial, { kind: "capture", amount: 5n * U, final: false }, since),
    { kind: "capture", amount: 5n * U, remaining: 195n * U, txHash: "dd" },
  );
  const released = hold({
    ...partial,
    status: "released",
    events: [{ kind: "released", at: at(3_000), amount: 195n * U, txHash: "ee" }],
  });
  assert.deepEqual(receiptInput(partial, released, { kind: "release" }, since), {
    kind: "release",
    amount: 195n * U,
    txHash: "ee",
  });
  assert.equal(txEvents(closed).length, 3);
  assert.equal(txEvents(hold({ ...closed, events: [{ kind: "captured", at: at(0) }] })).length, 0);
});

test("errors say what happened, whether money moved and what to do (C-04)", () => {
  const over = failureCopy(
    { kind: "capture", amount: 16n * U, final: false },
    "Capture is larger than what is left of the hold (15.00 USDC)",
    0n,
  );
  assert.match(over.title, /refused/);
  assert.equal(over.moved, "Nothing moved.");
  const net = failureCopy({ kind: "release" }, "fetch failed", 0n);
  assert.equal(net.title, "The test network did not answer.");
  const half = failureCopy(
    { kind: "capture", amount: 5n * U, final: true },
    "fetch failed",
    5n * U,
  );
  assert.equal(half.moved, "$5 was charged before it stopped.");
  assert.match(failureCopy({ kind: "release" }, "fetch failed", null).moved, /could not check/);
  const pending = failureCopy({ kind: "release" }, "Sent, but not confirmed yet", 0n);
  assert.match(pending.moved, /may still land/);
  const cancel = failureCopy(
    { kind: "cancel" },
    "The payer has already approved this hold; release it instead",
    0n,
  );
  assert.match(cancel.next, /release it/);
});

test("Android test, 24 Dec: a charge or release whose answer was lost never reads as nothing moved", () => {
  const charge = { kind: "capture", amount: 140n * U, final: true } as const;
  // The hold was read again and shows no charge yet: that proves nothing.
  const lost = failureCopy(charge, LOST_ANSWER, 0n);
  assert.match(lost.title, /may have been sent/);
  assert.doesNotMatch(lost.moved, /Nothing moved/);
  assert.match(lost.next, /Wait for this row/);
  // The charge landed and the release after it was lost: both are said.
  assert.match(
    failureCopy(charge, LOST_ANSWER, 140n * U).moved,
    /\$140 was charged.*may still land/,
  );
  // Read late enough, the chain rules it out.
  assert.equal(failureCopy(charge, SETTLED_NO, 0n).moved, "Nothing moved.");
});

test("a verified hold is announced once per state; failed and unchecked are not", () => {
  const verified = hold({
    id: "r1",
    status: "active",
    reference: "Room 204",
    validUntilLedger: 5000,
    verification: { state: "verified", at: "2026-12-20T10:00:00Z" },
  });
  const notice = verificationNotice(verified);
  assert.ok(notice);
  assert.equal(notice.text, "Room 204 is approved by the guest. You can charge it now.");
  const once = new AnnouncedOnce();
  assert.equal(once.first("r1", notice.key), true);
  // A poll that returns the same hold, or the row mounting again, stays quiet.
  assert.equal(once.first("r1", verificationNotice({ ...verified })?.key ?? ""), false);
  // After a partial capture the check runs again, and its result is said again.
  const after = verificationNotice({ ...verified, captured: 5n });
  assert.ok(after);
  assert.equal(once.first("r1", after.key), true);
  // Another end ledger or merchant is another state.
  assert.notEqual(verificationNotice({ ...verified, validUntilLedger: 6000 })?.key, notice.key);
  assert.notEqual(verificationNotice({ ...verified, merchant: "GOTHER" })?.key, notice.key);

  assert.equal(
    verificationNotice({ ...verified, verification: { state: "failed", reason: "x" } }),
    null,
  );
  assert.equal(verificationNotice({ ...verified, verification: { state: "unchecked" } }), null);
  assert.equal(verificationNotice({ ...verified, status: "captured" }), null);
});

test("verified, failed, verified again with the same amounts is announced again", () => {
  const once = new AnnouncedOnce();
  assert.equal(once.first("r1", "k"), true);
  assert.equal(once.first("r1", "k"), false);
  once.forget("r1");
  assert.equal(once.first("r1", "k"), true);
});

test("the announced set keeps one entry per hold and stays bounded", () => {
  const once = new AnnouncedOnce();
  for (let i = 0; i < AnnouncedOnce.LIMIT + 50; i++) once.first(`h${String(i)}`, "k");
  assert.equal(once.size, AnnouncedOnce.LIMIT);
  // The oldest holds were dropped first; the newest are still known.
  assert.equal(once.first("h0", "k"), true);
  assert.equal(once.first(`h${String(AnnouncedOnce.LIMIT + 49)}`, "k"), false);
});

test("what became of a try whose answer was lost, by the hold as read now", () => {
  const lostAt = 1_000;
  const late = lostAt + SETTLE_MS;
  const action = { kind: "capture", amount: 20_0000000n, final: true } as const;
  const tried = { action, seen: 0n, lostAt, error: LOST_ANSWER };
  const held = hold({ id: "h", status: "active" });
  assert.equal(tryFate(tried, held, lostAt + 1), "checking");
  assert.equal(tryFate(tried, held, null), "checking");
  assert.equal(tryFate(tried, held, late), "not-sent");
  // This browser still says that it may land (another tab tried again).
  const pending = { kind: "capture", at: late } as const;
  assert.equal(tryFate(tried, { ...held, pending }, late), "checking");
  assert.equal(tryFate(tried, { ...held, captured: 20_0000000n }, lostAt + 1), "landed");
  const release = { ...tried, action: { kind: "release" } as const };
  assert.equal(tryFate(release, { ...held, status: "released" }, lostAt + 1), "landed");
  // Never sent, because of an earlier one: nothing to say once that is settled.
  assert.equal(tryFate({ ...tried, error: EARLIER_TRY }, held, late), "gone");
  assert.equal(tryFate({ ...tried, lostAt: null }, held, late), "failed");
});

test("a withdrawal refused over an approval on its way never says that nothing was held", () => {
  const c = failureCopy(
    { kind: "cancel" },
    "An approval may have been sent and may still land",
    0n,
  );
  assert.equal(c.moved, "The request was not cancelled.");
});

test("an open question is over once the hold is not what it asks about", () => {
  const cancel = { kind: "cancel" } as const;
  const release = { kind: "release" } as const;
  const request = hold({ id: "h", status: "requested" });
  const held = hold({ id: "h", status: "active" });
  assert.equal(questionOver(cancel, 0n, request), false);
  assert.equal(questionOver(cancel, 0n, held), true);
  assert.equal(questionOver(release, 0n, held), false);
  assert.equal(questionOver(release, 0n, { ...held, captured: 1n }), true);
  assert.equal(questionOver(release, 0n, { ...held, status: "expired" }), true);
  // Pressed while the approval was on its way: nothing is left to withdraw either.
  const tried = { action: cancel, seen: 0n, lostAt: 1_000, error: "may still land" };
  assert.equal(tryFate(tried, request, 1_001), "checking");
  assert.equal(tryFate(tried, held, 1_001), "gone");
});

test("a row's receipt goes once the hold moved past it, never because of a late read", () => {
  const cancelled = { status: "cancelled", captured: 0n } as const;
  const partly = { status: "active", captured: 12n } as const;
  assert.equal(movedPast(cancelled, { status: "requested", captured: 0n }), false);
  assert.equal(movedPast(cancelled, { status: "active", captured: 0n }), true);
  assert.equal(movedPast(partly, { status: "active", captured: 0n }), false);
  assert.equal(movedPast(partly, partly), false);
  assert.equal(movedPast(partly, { status: "active", captured: 20n }), true);
  assert.equal(movedPast(partly, { status: "released", captured: 12n }), true);
  assert.equal(movedPast({ status: "released", captured: 12n }, partly), false);
});

test("sealed (filming, 25 Dec): a final charge without its release owes only that release", () => {
  const charge = { kind: "capture", amount: 140n, final: true } as const;
  const rest = { status: "active", captured: 140n } as const;
  assert.deepEqual(owedRelease(charge, 0n, rest), { kind: "release" });
  // Not charged, charged something else, ended, unreadable, or not a final charge: nothing owed.
  assert.equal(owedRelease(charge, 0n, { ...rest, captured: 0n }), null);
  assert.equal(owedRelease(charge, 0n, { ...rest, captured: 150n }), null);
  assert.equal(owedRelease(charge, 0n, { ...rest, status: "released" }), null);
  assert.equal(owedRelease(charge, 0n, null), null);
  assert.equal(owedRelease({ ...charge, final: false }, 0n, rest), null);
  assert.equal(owedRelease({ kind: "release" }, 0n, rest), null);
});

test("a release that was not confirmed says that it is safe to press again", () => {
  const c = failureCopy({ kind: "release" }, RELEASE_AGAIN, 0n);
  assert.match(c.next, /release it again now\. That is safe/);
  const tried = {
    action: { kind: "release" },
    seen: 1n,
    lostAt: null,
    error: RELEASE_AGAIN,
  } as const;
  assert.equal(tryFate(tried, hold({ id: "h", status: "active" }), 1), "failed");
  assert.equal(tryFate(tried, hold({ id: "h", status: "released" }), 1), "landed");
});

test("sealed (review, 25 Dec, M1): a try that was never sent did not land, whatever the hold shows", () => {
  const action = { kind: "capture", amount: 140n, final: true } as const;
  const tried = { action, seen: 0n, lostAt: 1_000, error: EARLIER_TRY };
  const charged = hold({ id: "h", status: "active", captured: 140n });
  assert.equal(tryFate(tried, charged, 1_001), "gone");
  assert.equal(tryFate({ ...tried, error: LOST_ANSWER }, charged, 1_001), "landed");
});

test("sealed (review, 25 Dec): our charge keeps its receipt whatever its release met", () => {
  const action = { kind: "capture", amount: 140n, final: true } as const;
  const captured = (amount: bigint, s: number, txHash: string) =>
    ({ kind: "captured", amount, at: `2026-12-25T10:00:0${String(s)}.000Z`, txHash }) as const;
  const before = hold({ id: "h", status: "active", authorized: 200n, captured: 0n });
  const ours = { ...before, captured: 140n, events: [captured(140n, 1, "ours")] };
  const receipt = (r: ReturnType<typeof afterOwnCharge>) =>
    receiptInput(r.before, r.after, action, r.since);
  const base = { kind: "capture", amount: 140n };

  // Another tab's charge is on its way: nothing to press yet.
  const waits = afterOwnCharge(action, 0n, before, ours, "ours", false);
  assert.equal(waits.rest, null);
  assert.deepEqual(receipt(waits), { ...base, remaining: 60n, txHash: "ours" });
  // It landed first: our amount and our transaction, not its.
  const both = [...ours.events, captured(20n, 2, "theirs")];
  const past = afterOwnCharge(
    action,
    0n,
    before,
    { ...ours, captured: 160n, events: both },
    "ours",
    true,
  );
  assert.equal(past.rest, null, "the merchant agreed to free $60, not $40");
  assert.deepEqual(receipt(past), { ...base, remaining: 40n, txHash: "ours" });
  // Read from a node that is behind, or not read at all: the charge is on chain all the same.
  for (const fresh of [before, null]) {
    const r = afterOwnCharge(action, 0n, before, fresh, "ours", true);
    assert.deepEqual(r.rest, { kind: "release" });
    assert.deepEqual(receipt(r), { ...base, remaining: 60n, txHash: null });
  }
});

test("sealed (third review, 25 Dec): the receipt links our own charge, whatever the clock says", () => {
  const action = { kind: "capture", amount: 20n, final: true } as const;
  const at = (s: number) => new Date(Date.UTC(2026, 11, 25, 10, 0, s)).toISOString();
  const charge = (amount: bigint, s: number, txHash: string) =>
    ({ kind: "captured", amount, at: at(s), txHash }) as const;
  const before = hold({ id: "h", status: "active", authorized: 200n, captured: 50n });
  // Another desk charged $50 just before ours, and $10 just after.
  const events = [charge(50n, -30, "earlier"), charge(20n, 0, "ours"), charge(10n, 5, "later")];
  const fresh = { ...before, captured: 80n, events };
  const link = (hash: string | null) => {
    const r = afterOwnCharge(action, 50n, before, fresh, hash, false);
    return receiptInput(r.before, r.after, action, r.since).txHash;
  };
  // A clock 60 s slow took "earlier", one 15 s fast took nothing (or a later charge).
  assert.equal(link("ours"), "ours");
  assert.equal(link("unread"), null, "no link rather than another desk's");
  assert.equal(link(null), null);
});

test("sealed (third review, 25 Dec): a hold charged in full offers no $0 release, unread or not", () => {
  const action = { kind: "capture", amount: 200n, final: true } as const;
  const before = hold({ id: "h", status: "active", authorized: 200n, captured: 0n });
  for (const fresh of [null, before]) {
    const r = afterOwnCharge(action, 0n, before, fresh, "ours", true);
    assert.equal(r.rest, null);
    assert.notEqual(r.after.status, "active");
    assert.equal(receiptInput(r.before, r.after, action, r.since).amount, 200n);
  }
});

test("sealed (review, 25 Dec): a proven charge frees the rest of its own hold only", async () => {
  const charged = { id: "h1", payer: "CA" };
  const may = (
    screen: { free: boolean; hold: { id: string; payer: string } } | null,
    ours = true,
  ) => mayReleaseNow(Promise.resolve(ours), charged, () => screen);
  assert.equal(await may({ free: true, hold: charged }), true);
  assert.equal(await may({ free: true, hold: { ...charged, id: "h2" } }), false);
  assert.equal(await may({ free: true, hold: { ...charged, payer: "CB" } }), false);
  assert.equal(await may({ free: false, hold: charged }), false);
  assert.equal(await may(null), false, "the screen is gone");
  assert.equal(await may({ free: true, hold: charged }, false), false, "not ours");
});
