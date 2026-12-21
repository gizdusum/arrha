import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DESK_KEY,
  clearDeskKey,
  migrateDeskKey,
  readDeskKey,
  saveDeskKey,
} from "./desk-key-store.ts";

/** A Storage stand-in; `broken` makes every access throw (private mode, blocked storage). */
function store(init: Record<string, string> = {}, broken = false) {
  const m = new Map(Object.entries(init));
  const guard = () => {
    if (broken) throw new Error("SecurityError");
  };
  return {
    map: m,
    getItem: (k: string) => (guard(), m.get(k) ?? null),
    setItem: (k: string, v: string) => (guard(), void m.set(k, v)),
    removeItem: (k: string) => (guard(), void m.delete(k)),
  };
}

test("a new tab with no key reads null; a saved key stays in sessionStorage only", () => {
  const session = store();
  const local = store();
  assert.equal(readDeskKey(session, local), null);
  assert.equal(saveDeskKey(session, "SECRET-A"), true);
  assert.equal(readDeskKey(session, local), "SECRET-A");
  assert.equal(local.map.has(DESK_KEY), false);
});

test("an old localStorage key moves into a tab that has none, and leaves localStorage", () => {
  const session = store();
  const local = store({ [DESK_KEY]: "OLD" });
  assert.equal(readDeskKey(session, local), "OLD");
  assert.equal(local.map.has(DESK_KEY), false);
  assert.equal(session.map.get(DESK_KEY), "OLD");
});

test("a tab that already has a key keeps it; the old localStorage copy is still removed", () => {
  const session = store({ [DESK_KEY]: "MINE" });
  const local = store({ [DESK_KEY]: "OLD" });
  migrateDeskKey(session, local);
  assert.equal(session.map.get(DESK_KEY), "MINE");
  assert.equal(local.map.has(DESK_KEY), false);
});

test("the old copy leaves localStorage even when sessionStorage is unavailable", () => {
  const local = store({ [DESK_KEY]: "OLD" });
  assert.equal(readDeskKey(null, local), null);
  assert.equal(local.map.has(DESK_KEY), false);
  const broken = store({}, true);
  const local2 = store({ [DESK_KEY]: "OLD" });
  assert.equal(readDeskKey(broken, local2), null);
  assert.equal(local2.map.has(DESK_KEY), false);
});

test("migration with nothing to move changes nothing", () => {
  const session = store({ [DESK_KEY]: "MINE" });
  const local = store({ other: "x" });
  migrateDeskKey(session, local);
  assert.deepEqual([...session.map], [[DESK_KEY, "MINE"]]);
  assert.deepEqual([...local.map], [["other", "x"]]);
});

test("storage that throws never throws out of the helpers", () => {
  const broken = store({}, true);
  assert.doesNotThrow(() => migrateDeskKey(broken, broken));
  assert.equal(readDeskKey(broken, broken), null);
  assert.equal(saveDeskKey(broken, "S"), false);
  assert.equal(saveDeskKey(null, "S"), false);
  assert.doesNotThrow(() => clearDeskKey(broken, broken));
});

test("clearing forgets the key in both stores and leaves other entries", () => {
  const session = store({ [DESK_KEY]: "MINE", other: "s" });
  const local = store({ [DESK_KEY]: "OLD", other: "l" });
  clearDeskKey(session, local);
  assert.deepEqual([...session.map], [["other", "s"]]);
  assert.deepEqual([...local.map], [["other", "l"]]);
});
