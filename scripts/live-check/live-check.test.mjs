import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { restore, run, verify } from "../../deploy/ops/backup.mjs";
import { allStates, newestBackup, readHealth, TTL_HOURS } from "../../deploy/ops/status.mjs";
import {
  Alarm,
  attempt,
  CONTRACTS,
  codeKey,
  instanceKey,
  judgeChain,
  judgeReset,
  judgeStatus,
  judgeTtl,
  LEDGER_FLOOR,
  readResets,
  report,
  SECTIONS,
  WALLET_WASM,
} from "./live-check.mjs";

const repo = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const section = (name) => (e) => e instanceof Alarm && e.section === name;

test("the check watches the contracts the app is built with", () => {
  const env = repo("deploy/app/build.env");
  assert.ok(env.includes(`ARRHA_POLICY_ID=${CONTRACTS.policy}\n`));
  assert.ok(env.includes(`ARRHA_FACTORY_ID=${CONTRACTS.factory}\n`));
  assert.ok(env.includes(`WEBAUTHN_VERIFIER=${CONTRACTS.verifier}\n`));
  assert.ok(env.includes(`USDC_SAC_ID=${CONTRACTS.USDC}\n`));
  assert.ok(env.includes(`WASM_HASH=${WALLET_WASM}\n`));
});

test("every alarm names a section that OPERATIONS.md has", () => {
  const doc = repo("docs/OPERATIONS.md");
  for (const title of Object.values(SECTIONS)) assert.match(doc, new RegExp(`^#+ ${title}$`, "m"));
});

test("ledger keys have the shape the RPC expects", () => {
  // instanceKey: checked against the live RPC on 25 Dec 2026, which found all four contracts.
  const key = Buffer.from(instanceKey(CONTRACTS.policy), "base64");
  assert.equal(key.length, 4 + 4 + 32 + 4 + 4);
  assert.equal(
    Buffer.from(codeKey(WALLET_WASM), "base64").toString("hex"),
    `00000007${WALLET_WASM}`,
  );
});

test("a reset, a short TTL and an archived entry raise their alarms", () => {
  const at = LEDGER_FLOOR;
  assert.match(judgeReset(at, []), /at ledger/);
  assert.throws(() => judgeReset(1200, ["policy"]), section("reset"));
  assert.match(judgeTtl([{ name: "policy", liveUntil: at + 15 * 17_280 }], at), /15\.0 days/);
  assert.throws(
    () => judgeTtl([{ name: "policy", liveUntil: at + 13 * 17_280 }], at),
    section("ttl"),
  );
  assert.throws(() => judgeTtl([{ name: "code", liveUntil: null }], at), /archived or missing/);
});

test("the server's status: well, one bad check, too old, not readable", () => {
  const now = Date.parse("2027-01-10T12:00:00Z");
  const body = { time: "2027-01-10T11:50:00Z", ok: true, checks: { units: true, ttl: true } };
  assert.match(judgeStatus(body, now), /^WARNING: all well.*fee sponsor/, "an app without health");
  const full = { ...body, checks: { ...body.checks, relay: true } };
  assert.equal(judgeStatus(full, now), "the server reports all well (units, ttl, relay)");
  const stuck = { ...full, ok: false, checks: { ...full.checks, relay: false } };
  assert.throws(() => judgeStatus(stuck, now), /reports: relay$/);
  const bad = { ...body, ok: false, checks: { units: true, ttl: false } };
  assert.throws(() => judgeStatus(bad, now), /reports: ttl$/);
  assert.throws(
    () => judgeStatus({ ...body, time: "2027-01-10T09:00:00Z" }, now),
    /180 minutes old/,
  );
  for (const junk of [null, {}, { time: "x" }, { time: body.time }]) {
    assert.throws(() => judgeStatus(junk, now), section("status"));
  }
});

test("the app's testnet reads must move", () => {
  assert.match(judgeChain({ ok: true, latestLedger: 100 }, 160), /60 ledgers behind/);
  assert.throws(() => judgeChain({ ok: true, latestLedger: 100 }, 1000), section("chain"));
  assert.throws(() => judgeChain({ ok: true }, 1000), section("chain"));
  assert.throws(() => judgeChain({ ok: false }, 1000), section("chain"));
});

test("one slow answer is no alarm, a lasting one is", async () => {
  let calls = 0;
  const once = () => {
    if (++calls === 1) throw new Error("timeout");
    return "fine";
  };
  assert.equal((await attempt("site", once, [1, 1])).ok, true);
  const down = () => Promise.reject(new TypeError("fetch failed"));
  assert.equal((await attempt("status", down, [1])).section, "site");
});

test("after the recovery the low ledger is no alarm any more", () => {
  assert.match(judgeReset(1200, []), /Arrha is back/);
  // Circle's contract may need days more; everything else missing is still an alarm.
  const entries = (name) => [
    { name: "policy", liveUntil: 1200 + 180 * 17_280 },
    { name, liveUntil: null },
  ];
  assert.match(judgeTtl(entries("USDC"), 1200), /^WARNING/);
  assert.throws(() => judgeTtl(entries("factory"), 1200), section("ttl"));
  assert.throws(() => judgeTtl(entries("USDC"), LEDGER_FLOOR), section("ttl"));
});

test("a reset hides only what it explains, and one cause is said once", () => {
  const r = (s) => ({ name: s, ok: false, text: s, section: s });
  const said = (...names) => report(names.map(r)).map((a) => a.reason);
  assert.deepEqual(said("ttl", "reset", "sponsor", "chain"), ["reset"]);
  assert.deepEqual(said("site", "reset", "cert", "status", "rpc", "ttl"), [
    "site",
    "reset",
    "cert",
    "status",
    "rpc",
  ]);
  assert.deepEqual(said("ttl", "sponsor"), ["ttl", "sponsor"]);
  assert.equal(report([r("rpc"), r("rpc"), r("site")]).length, 2);
  assert.match(report([r("ttl")])[0].link, /#a-contract-is-close-to-archival$/);
});

test("the networks page: none planned, a date, a changed page", () => {
  const now = Date.parse("2026-12-25T00:00:00Z");
  const none =
    "<p>There are no more resets scheduled for 2026. Scheduled reset dates have not yet been announced for 2027.</p>";
  assert.deepEqual(readResets(none, now), { dates: [], none: true });
  const dated =
    "<p>Testnet resets are scheduled for:</p><p>The next Testnet reset is on <b>March 17th, 2027</b>. The last reset was on June 1, 2026.</p>";
  assert.deepEqual(readResets(dated, now), { dates: ["2027-03-17"], none: false });
  assert.deepEqual(readResets("<p>Something else on March 3, 2027</p>", now), {
    dates: [],
    none: false,
  });
});

test("the relay's health answer: well, refused, silent, or a release without one", () => {
  assert.equal(readHealth(200, { ok: true }), "ok");
  assert.equal(readHealth(503, { ok: false, reason: "LANE_STUCK" }), "bad");
  assert.equal(readHealth(200, null), "bad");
  assert.equal(readHealth(502, null), "bad");
  assert.equal(readHealth(405, null), "absent");
});

test("one bad night of the TTL job is no alarm: a week without success is", () => {
  assert.equal(TTL_HOURS, 168);
  const status = repo("deploy/ops/status.mjs");
  assert.match(status, /^const NOT_FAILED = \["arrha-backup\.service"\];$/m);
  assert.match(repo("deploy/app/arrha-ttl-extend.service"), /^RestartPreventExitStatus=3$/m);
});

test("the status file's helpers", () => {
  assert.ok(allStates("active\nactive\n", 2, (s) => s === "active"));
  assert.ok(!allStates("active\n", 2, (s) => s === "active"));
  assert.ok(!allStates("", 1, () => true));
  assert.equal(newestBackup([".partial-20270101T000000Z", "x"]), 0);
  assert.equal(
    newestBackup(["20270101T043000Z", "20270103T043000Z"]),
    Date.parse("2027-01-03T04:30:00Z"),
  );
});

test("backup: reads the WAL, verifies, keeps the newest, restores into a new folder only", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "arrha-backup-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const live = {
    database: join(dir, "relay.db"),
    usage: join(dir, "beta-usage.json"),
    settings: join(dir, "app.env"),
    root: join(dir, "backups"),
    keep: 2,
  };
  mkdirSync(live.root);
  writeFileSync(live.usage, "{}");
  writeFileSync(live.settings, "ARRHA_POLICY_ID=CTEST\n");
  const db = new DatabaseSync(live.database);
  db.exec(
    "PRAGMA journal_mode=WAL; CREATE TABLE wallets (id TEXT); INSERT INTO wallets VALUES ('a')",
  );
  assert.ok(statSync(`${live.database}-wal`).size > 0, "the row is still in the WAL");

  const day = (n) => new Date(Date.UTC(2027, 0, n, 4, 30));
  let last = "";
  for (const n of [1, 2, 3]) last = await run(live, day(n));
  db.close();
  assert.deepEqual(readdirSync(live.root).sort(), ["20270102T043000Z", "20270103T043000Z"]);
  assert.equal(statSync(last).mode & 0o777, 0o700);
  for (const f of readdirSync(last)) assert.equal(statSync(join(last, f)).mode & 0o777, 0o600);

  const to = join(dir, "restored");
  assert.equal(restore(last, to), 1);
  const copy = new DatabaseSync(join(to, "relay.db"), { readOnly: true });
  assert.equal(copy.prepare("SELECT id FROM wallets").get().id, "a");
  copy.close();
  assert.throws(() => restore(last, to), /EEXIST/);

  writeFileSync(join(last, "app.env"), "ARRHA_POLICY_ID=CTAMPERED\n");
  assert.throws(() => verify(last), /app\.env does not match its checksum/);
  assert.throws(() => restore(last, join(dir, "second")), /checksum/);
});

test("both app sites give the API the same burst (docs/sealed-fixes.md, 25 Dec 2026)", () => {
  const api = (f) => repo(f).match(/zone=arrha_app_api burst=\d+ nodelay/g);
  const live = api("deploy/app/nginx-arrha.app.conf");
  assert.deepEqual(live, api("deploy/app/nginx-arrha-app.conf"));
  assert.deepEqual([...new Set(live)], ["zone=arrha_app_api burst=40 nodelay"]);
});

test("the TTL job keeps a long margin, tries again and leaves its mark (25 Dec 2026)", () => {
  const unit = repo("deploy/app/arrha-ttl-extend.service");
  assert.match(unit, /--policy-days 180 --max-xlm 100$/m);
  assert.match(unit, /^Restart=on-failure$/m);
  assert.match(unit, /^ExecStartPost=\/usr\/bin\/touch \/srv\/arrha\/ops\/ttl\.ok$/m);
});
