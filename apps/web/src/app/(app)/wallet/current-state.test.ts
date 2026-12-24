import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DISMISSED_MAX,
  RESULT_WINDOW_MS,
  addDismissed,
  parseDismissed,
  pickCurrent,
  requestOver,
} from "./current-state.ts";

const now = Date.parse("2026-12-22T02:00:00Z");
const at = (minAgo: number) => new Date(now - minAgo * 60_000).toISOString();
const charged = { id: "h140", closedAt: at(10) };
const released = { id: "h50", closedAt: at(2) };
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

test("a result older than the window is history only", () => {
  const old = { id: "old", closedAt: new Date(now - RESULT_WINDOW_MS - 1).toISOString() };
  assert.equal(pickCurrent({ ...base, results: [old] }).kind, "none");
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
