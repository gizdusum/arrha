import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  MAX_REQUESTS_PER_LABEL,
  UsageStore,
  applyEvent,
  emptyUsage,
  parseUsage,
  relayActionEvent,
  usagePath,
  usageReport,
} from "./usage.ts";

const T0 = Date.parse("2026-12-20T10:00:00Z");

/** One label's usage, which the test expects to be there. */
function at<T>(rows: Readonly<Record<string, T>> | readonly T[], key: string | number): T {
  const v = (rows as Record<string | number, T | undefined>)[key];
  assert.ok(v !== undefined, `missing ${String(key)}`);
  return v;
}

function tmpFile(): string {
  return join(mkdtempSync(join(tmpdir(), "arrha-usage-")), "beta-usage.json");
}

test("events count per label; the first unlock is kept, last seen moves", () => {
  const d = emptyUsage();
  applyEvent(d, "byb", "unlocks", "2026-12-20T10:00:00.000Z");
  applyEvent(d, "byb", "unlocks", "2026-12-21T10:00:00.000Z");
  applyEvent(d, "byb", "approvals", "2026-12-21T11:00:00.000Z");
  applyEvent(d, "friend-1", "desks", "2026-12-21T12:00:00.000Z");
  const report = usageReport(d);
  const byb = at(report, 0);
  const friend = at(report, 1);
  assert.equal(byb.label, "byb");
  assert.equal(byb.unlocks, 2);
  assert.equal(byb.approvals, 1);
  assert.equal(byb.firstUnlock, "2026-12-20T10:00:00.000Z");
  assert.equal(byb.lastSeen, "2026-12-21T11:00:00.000Z");
  assert.equal(friend.desks, 1);
  assert.equal(friend.firstUnlock, null);
  assert.ok(!("requests" in d.labels) && !JSON.stringify(usageReport(d)).includes("[]"));
});

test("a request is counted once however often its link is made; only its hash is kept", () => {
  const d = emptyUsage();
  for (let i = 0; i < 3; i++) applyEvent(d, "byb", "requests", "t", "REQ1234567");
  applyEvent(d, "byb", "requests", "t", "REQ7654321");
  applyEvent(d, "full-orbit", "requests", "t", "REQ1234567");
  assert.equal(at(d.labels, "byb").counts.requests, 2);
  assert.equal(at(d.labels, "full-orbit").counts.requests, 1);
  assert.ok(!JSON.stringify(d).includes("REQ1234567"));
  for (let i = 0; i < MAX_REQUESTS_PER_LABEL + 10; i++)
    applyEvent(d, "x", "requests", "t", `r${String(i)}`);
  assert.equal(at(d.labels, "x").requests.length, MAX_REQUESTS_PER_LABEL);
});

test("the store survives a restart (a new store on the same file) and writes mode 600", () => {
  const path = tmpFile();
  new UsageStore(path).record("byb", "unlocks", T0);
  new UsageStore(path).record("byb", "captures", T0 + 1000);
  new UsageStore(path).touch("byb", T0 + 5000);
  const d = new UsageStore(path).read();
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.equal(at(d.labels, "byb").counts.unlocks, 1);
  assert.equal(at(d.labels, "byb").counts.captures, 1);
  assert.equal(at(d.labels, "byb").lastSeen, new Date(T0 + 5000).toISOString());
  assert.equal(at(d.labels, "byb").firstUnlock, new Date(T0).toISOString());
});

test("a missing file is empty; a file that is not ours is never overwritten", () => {
  const path = tmpFile();
  assert.deepEqual(new UsageStore(path).read(), emptyUsage());
  writeFileSync(path, "not json");
  assert.throws(() => new UsageStore(path).record("byb", "unlocks", T0));
  assert.equal(readFileSync(path, "utf8"), "not json");
  assert.equal(parseUsage(JSON.stringify({ version: 2, labels: {} })), null);
});

test("parsing drops junk and fills gaps", () => {
  const parsed = parseUsage(
    JSON.stringify({
      version: 1,
      labels: {
        byb: { counts: { unlocks: 3, captures: -1, bogus: 9 }, requests: [1, "ab"] },
        bad: 5,
      },
    }),
  );
  assert.ok(parsed !== null);
  const byb = at(parsed.labels, "byb");
  assert.equal(byb.counts.unlocks, 3);
  assert.equal(byb.counts.captures, 0);
  assert.deepEqual(byb.requests, ["ab"]);
  assert.ok(!("bad" in parsed.labels));
});

test("where usage is kept: the explicit file, else next to the relay database, else nowhere", () => {
  assert.equal(
    usagePath({ ARRHA_BETA_USAGE_FILE: "/x/u.json", ARRHA_RELAY_DB: "/y/relay.db" }),
    "/x/u.json",
  );
  assert.equal(
    usagePath({ ARRHA_RELAY_DB: "/srv/arrha/app-data/relay.db" }),
    "/srv/arrha/app-data/beta-usage.json",
  );
  assert.equal(usagePath({}), null);
});

test("relay actions map to usage events; others are not counted", () => {
  assert.equal(relayActionEvent("createWallet"), "wallets");
  assert.equal(relayActionEvent("addHold"), "approvals");
  assert.equal(relayActionEvent("capture"), "captures");
  assert.equal(relayActionEvent("release"), "releases");
  assert.equal(relayActionEvent("execute"), null);
  assert.equal(relayActionEvent(undefined), null);
});
