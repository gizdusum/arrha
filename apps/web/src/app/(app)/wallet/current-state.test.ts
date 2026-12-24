import assert from "node:assert/strict";
import { test } from "node:test";
import { SETTLE_MS } from "../../../lib/arrha/sent.ts";
import {
  DISMISSED_MAX,
  RESULT_MAX_AGE_MS,
  RESULT_WINDOW_MS,
  addClosedSeen,
  addDismissed,
  approvingAfter,
  parseClosedSeen,
  parseDismissed,
  pickCurrent,
  requestLeaves,
  requestOver,
} from "./current-state.ts";

const now = Date.parse("2026-12-22T02:00:00Z");
const at = (minAgo: number) => new Date(now - minAgo * 60_000).toISOString();
const charged = { id: "h140", closedAt: at(10), seenAt: null };
const released = { id: "h50", closedAt: at(2), seenAt: null };
const base = {
  receipt: false,
  request: false,
  closedLink: false,
  results: [charged],
  dismissed: new Set<string>(),
  now,
};

test("Android QA, 22 Dec: a new request replaces the past '$140 charged' result", () => {
  assert.deepEqual(pickCurrent({ ...base, request: true }), {
    kind: "request",
    result: null,
    request: true,
  });
});

test("after a decline the receipt shows, never the old result with it", () => {
  // The next open request stays on screen under the receipt: it is to answer, not a past state.
  assert.deepEqual(pickCurrent({ ...base, receipt: true, request: true }), {
    kind: "receipt",
    result: null,
    request: true,
  });
  assert.deepEqual(pickCurrent({ ...base, receipt: true }), {
    kind: "receipt",
    result: null,
    request: false,
  });
});

test("one result at a time: the latest, and a dismissed one stays gone", () => {
  const both = { ...base, results: [charged, released] };
  assert.deepEqual(pickCurrent(both), { kind: "result", result: "h50", request: false });
  assert.deepEqual(pickCurrent({ ...both, dismissed: new Set(["h50", "h140"]) }), {
    kind: "none",
    result: null,
    request: false,
  });
  // The old one does not come back when the newer one is dismissed after a new request.
  assert.deepEqual(pickCurrent({ ...both, dismissed: new Set(["h140"]) }).result, "h50");
});

test("Android test, 24 Dec: a guest who opens the phone 20 h after the charge still sees the result", () => {
  // Approved two nights ago; the charge is dated by itself, and the window runs from the first look.
  const h = { id: "stay", closedAt: at(20 * 60), seenAt: null };
  assert.equal(pickCurrent({ ...base, results: [h] }).result, "stay");
  assert.equal(pickCurrent({ ...base, results: [{ ...h, seenAt: now - 60_000 }] }).result, "stay");
  // Nobody knows when it closed: still news, but never before one that has a time.
  const undated = { id: "undated", closedAt: null, seenAt: now };
  assert.equal(pickCurrent({ ...base, results: [undated] }).result, "undated");
  assert.equal(pickCurrent({ ...base, results: [undated, h] }).result, "stay");
});

test("a result seen longer ago than the window, or a week old, is history only", () => {
  const seen = { id: "old", closedAt: null, seenAt: now - RESULT_WINDOW_MS };
  assert.equal(pickCurrent({ ...base, results: [seen] }).kind, "none");
  const week = { id: "old", closedAt: at(RESULT_MAX_AGE_MS / 60_000), seenAt: null };
  assert.equal(pickCurrent({ ...base, results: [week] }).kind, "none");
});

test("first seen closed is kept once per hold; a broken value is dropped", () => {
  const one = addClosedSeen({}, ["a"], 5);
  assert.deepEqual(addClosedSeen(one, ["a", "b"], 9), { a: 5, b: 9 });
  assert.equal(addClosedSeen(one, ["a"], 9), one);
  assert.deepEqual(parseClosedSeen('{"a":5,"b":"x"}'), { a: 5 });
  assert.deepEqual(parseClosedSeen("[1]"), {});
  assert.deepEqual(parseClosedSeen("{bad"), {});
});

test("a closed link's card comes before a result", () => {
  assert.equal(pickCurrent({ ...base, closedLink: true }).kind, "closed-link");
});

test("saved dismissals: tolerant parse, no duplicates, bounded", () => {
  assert.deepEqual(parseDismissed(null), []);
  assert.deepEqual(parseDismissed("{bad"), []);
  assert.deepEqual(parseDismissed('["a",1,"b"]'), ["a", "b"]);
  assert.deepEqual(addDismissed(["a", "b"], ["a", "c"]), ["b", "a", "c"]);
  const many = Array.from({ length: DISMISSED_MAX + 5 }, (_, i) => `h${String(i)}`);
  const kept = addDismissed([], many);
  assert.equal(kept.length, DISMISSED_MAX);
  assert.equal(kept.at(-1), many.at(-1));
});

test("live, 22 Dec: while a link is opening, no past result stands in as the current state", () => {
  assert.deepEqual(pickCurrent({ ...base, opening: true }), {
    kind: "none",
    result: null,
    request: false,
  });
  // Once the request is there it shows; a receipt or a closed link still win as before.
  assert.equal(pickCurrent({ ...base, opening: true, request: true }).kind, "request");
  assert.equal(pickCurrent({ ...base, opening: true, receipt: true }).kind, "receipt");
  assert.equal(pickCurrent({ ...base, opening: false }).kind, "result");
});

test("a request nobody answered is over at its end, though it still says requested", () => {
  const h = { status: "requested", expiresAt: "2026-12-24T09:37:00.000Z" };
  const end = Date.parse(h.expiresAt);
  assert.equal(requestOver(h, end - 1), false);
  assert.equal(requestOver(h, end), true);
  // An approved hold ends by its own rules, not by this.
  assert.equal(requestOver({ ...h, status: "active" }, end + 1), false);
});

test("a request that ran out leaves after a cancelled prompt, never from under an open one", () => {
  const h = { id: "r", status: "requested", expiresAt: "2026-12-24T09:37:00.000Z" };
  const late = Date.parse(h.expiresAt) + 1;
  assert.equal(requestLeaves(h, late, { id: "r", lostAt: null }), false);
  // Cancelled or refused: nothing is under way any more.
  assert.equal(requestLeaves(h, late, approvingAfter("r", null, late)), true);
  // Maybe sent: it waits for the chain, and no longer.
  assert.equal(requestLeaves(h, late, approvingAfter("r", late, late + 1)), false);
  assert.equal(requestLeaves(h, late, approvingAfter("r", late, late + SETTLE_MS)), true);
});
