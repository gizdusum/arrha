/** Persistent relay state: schema, restarts, several writers, and parity with the memory stores. */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { promisify } from "node:util";
import Database from "better-sqlite3";
import { Keypair } from "@stellar/stellar-sdk";
import { RelayConfigError } from "../src/errors.ts";
import { XLM_BUDGET_KEY, dripUsdc } from "../src/faucet.ts";
import { MemoryRateLimitStore, type RateLimitStore } from "../src/rate-limit.ts";
import { MemoryWalletRegistry, type WalletRegistry } from "../src/registry.ts";
import { SponsorLane, sponsorCall } from "../src/sponsor.ts";
import {
  SCHEMA_VERSION,
  SqliteRateLimitStore,
  SqliteWalletRegistry,
  openRelayDb,
} from "../src/sqlite.ts";
import { FakeNetwork, contract, createWallet, testConfig, toBody } from "./fixtures.ts";
import { decodeRelayBody } from "../src/allowlist.ts";

const dir = mkdtempSync(join(tmpdir(), "arrha-relay-db-"));
after(() => {
  rmSync(dir, { recursive: true, force: true });
});
let n = 0;
const freshPath = (): string => join(dir, `relay-${String(++n)}.db`);

const cfg = testConfig();
const sponsor = Keypair.random();

describe("openRelayDb", () => {
  it("creates the schema on first run, in WAL mode", () => {
    const path = freshPath();
    const db = openRelayDb(path);
    const tables = db
      .prepare<[], { name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
      )
      .all()
      .map((t) => t.name);
    assert.deepEqual(tables, ["pending_deploys", "rate_limits", "wallets"]);
    assert.equal(db.pragma("journal_mode", { simple: true }), "wal");
    assert.equal(db.pragma("user_version", { simple: true }), SCHEMA_VERSION);
    db.close();
    // Opening again keeps the data and does not fail on the existing schema.
    openRelayDb(path).close();
  });

  it("fails closed when the file cannot be opened or is not ours", () => {
    assert.throws(() => openRelayDb(join(dir, "missing", "relay.db")), RelayConfigError);
    const junk = join(dir, "junk.db");
    writeFileSync(junk, "not a database, just text ".repeat(100));
    assert.throws(() => openRelayDb(junk), RelayConfigError);
    const newer = freshPath();
    const db = new Database(newer);
    db.pragma(`user_version = ${String(SCHEMA_VERSION + 1)}`);
    db.close();
    assert.throws(() => openRelayDb(newer), RelayConfigError);
  });

  it("never echoes more than the path setting in its error", () => {
    try {
      openRelayDb(join(dir, "missing", "relay.db"));
      assert.fail("should throw");
    } catch (e) {
      assert.ok(e instanceof RelayConfigError);
      assert.match(e.message, /^ARRHA_RELAY_DB: cannot open the relay database/);
    }
  });
});

describe("a restart keeps the relay's state", () => {
  it("the faucet record, the daily XLM and fee budgets, and pending deployments", async () => {
    const path = freshPath();
    const net = new FakeNetwork(cfg);
    const open = (): {
      db: Database.Database;
      deps: Parameters<typeof dripUsdc>[2] & Parameters<typeof sponsorCall>[2];
    } => {
      const db = openRelayDb(path);
      return {
        db,
        deps: {
          config: cfg,
          sponsor,
          network: net,
          limits: new SqliteRateLimitStore(db),
          registry: new SqliteWalletRegistry(db),
          queue: new SponsorLane(),
          now: () => 1,
        },
      };
    };

    const first = open();
    // A deployment through the relay (recorded), then a drip that needs a DEX refill.
    const call = decodeRelayBody(toBody(createWallet(cfg)));
    assert.ok(call.ok);
    const made = await sponsorCall(call, { ip: "1.1.1.1" }, first.deps);
    assert.ok(made.ok && made.status === "SUCCESS" && made.registered);
    net.wallet(made.account);
    net.usdcBalance = "0";
    assert.ok((await dripUsdc(made.account, { ip: "1.1.1.1" }, first.deps)).ok);
    const spentXlm = await first.deps.limits.count(XLM_BUDGET_KEY, 1);
    assert.ok(spentXlm > 0);
    // A deployment whose confirmation is missed stays pending.
    net.pollStatus = "NOT_FOUND";
    const call2 = decodeRelayBody(toBody(createWallet(cfg)));
    assert.ok(call2.ok);
    const pending = await sponsorCall(call2, { ip: "1.1.1.1" }, first.deps);
    assert.ok(pending.ok && pending.status === "PENDING");
    first.db.close();

    // Restart: new process state, same file.
    const second = open();
    assert.ok(await second.deps.registry.has(made.account));
    assert.equal(await second.deps.limits.count(XLM_BUDGET_KEY, 1), spentXlm);
    assert.ok((await second.deps.limits.count("sponsor:fees:day", 1)) > 0);
    const again = await dripUsdc(made.account, { ip: "1.1.1.1" }, second.deps);
    assert.equal(again.ok ? "ALLOWED" : again.reason, "FAUCET_ALREADY_GIVEN");
    assert.ok(await second.deps.registry.sentByRelay(pending.account));
    second.db.close();
  });
});

describe("several writers on one file", () => {
  it("processes hitting one key never pass its limit together", async () => {
    const path = freshPath();
    openRelayDb(path).close();
    const run = promisify(execFile);
    const helper = join(import.meta.dirname, "helpers", "sqlite-writer.ts");
    const procs = Array.from({ length: 4 }, () =>
      run(process.execPath, [
        "--experimental-strip-types",
        "--no-warnings",
        helper,
        path,
        "60",
        "150",
      ]),
    );
    const allowed = (await Promise.all(procs)).map((p) => Number(p.stdout));
    assert.equal(
      allowed.reduce((a, b) => a + b, 0),
      150,
    );
    const db = openRelayDb(path);
    assert.equal(await new SqliteRateLimitStore(db).count("shared", 1), 150);
    db.close();
  });

  it("two connections in one process see each other's writes", async () => {
    const path = freshPath();
    const a = openRelayDb(path);
    const b = openRelayDb(path);
    const ra = new SqliteWalletRegistry(a);
    const rb = new SqliteWalletRegistry(b);
    const w = contract();
    assert.deepEqual(await ra.claim(w, 1, 100), { kind: "claimed" });
    assert.equal((await rb.claim(w, 2, 200)).kind, "inFlight");
    await rb.add(w);
    assert.ok(await ra.has(w));
    a.close();
    b.close();
  });
});

// The SQLite stores must behave exactly like the in-memory ones the rest of the suite tests.
const stores: [string, () => { limits: RateLimitStore; registry: WalletRegistry }][] = [
  [
    "memory",
    () => ({ limits: new MemoryRateLimitStore(3), registry: new MemoryWalletRegistry(2) }),
  ],
  [
    "sqlite",
    () => {
      const db = openRelayDb(freshPath());
      return { limits: new SqliteRateLimitStore(db, 3), registry: new SqliteWalletRegistry(db, 2) };
    },
  ],
];

for (const [name, make] of stores) {
  describe(`store parity: ${name}`, () => {
    it("counts within a window, all-or-nothing cost, and resets after it", async () => {
      const { limits } = make();
      assert.ok((await limits.hit("k", 5, 1_000, 0, 3)).allowed);
      const over = await limits.hit("k", 5, 1_000, 10, 3);
      assert.ok(!over.allowed && over.remaining === 2 && over.retryAfterMs === 990);
      assert.equal(await limits.count("k", 10), 3);
      assert.ok((await limits.hit("k", 5, 1_000, 1_000, 5)).allowed, "a new window");
      assert.equal(await limits.count("k", 1_000), 5);
    });

    it("undo takes from the window the hit was recorded in and deletes keys at zero", async () => {
      const { limits } = make();
      const r = await limits.hit("u", 5, 1_000, 0);
      assert.ok(r.allowed);
      await limits.undo(r.receipt);
      assert.equal(await limits.count("u", 1), 0);
      const old = await limits.hit("v", 5, 1_000, 0);
      assert.ok(old.allowed);
      assert.ok((await limits.hit("v", 5, 1_000, 1_500)).allowed);
      await limits.undo(old.receipt);
      assert.equal(await limits.count("v", 1_500), 1, "the new window is untouched");
    });

    it("refuses new keys when full of live ones, and sweeps expired ones", async () => {
      const { limits } = make();
      for (const k of ["a", "b", "c"]) assert.ok((await limits.hit(k, 9, 1_000, 0)).allowed);
      assert.ok(!(await limits.hit("d", 9, 1_000, 10)).allowed, "full: fail closed");
      assert.ok((await limits.hit("a", 9, 1_000, 10)).allowed, "existing keys still work");
      assert.ok((await limits.hit("d", 9, 1_000, 2_000)).allowed, "expired keys swept");
    });

    it("claims, dedupes in-flight deployments, and records wallets", async () => {
      const { registry } = make();
      const w = contract();
      assert.deepEqual(await registry.claim(w, 0, 100), { kind: "claimed" });
      await registry.submitted(w, "ab".repeat(32), 150);
      assert.deepEqual(await registry.claim(w, 120, 220), {
        kind: "inFlight",
        hash: "ab".repeat(32),
      });
      assert.ok(await registry.sentByRelay(w));
      assert.ok(!(await registry.has(w)));
      assert.deepEqual(await registry.claim(w, 151, 251), { kind: "claimed" }, "time bound passed");
      assert.ok(await registry.add(w));
      assert.ok(await registry.has(w));
      const seen = contract();
      await registry.claim(seen, 0, 100);
      await registry.settled(seen);
      assert.ok(await registry.sentByRelay(seen), "settled: kept");
      assert.deepEqual(await registry.claim(seen, 1, 100), { kind: "claimed" }, "at once");
      await registry.release(seen);
      await registry.settled(seen);
      assert.ok(!(await registry.sentByRelay(seen)), "settled never brings one back");
      const other = contract();
      await registry.claim(other, 0, 10);
      await registry.release(other);
      assert.ok(!(await registry.sentByRelay(other)));
    });

    it("bounds wallets and pending deployments", async () => {
      const { registry } = make();
      assert.ok(await registry.add(contract()));
      assert.ok(await registry.add(contract()));
      assert.ok(!(await registry.add(contract())), "full");
      await registry.claim(contract(), 0, 10);
      await registry.claim(contract(), 0, 10);
      assert.deepEqual(await registry.claim(contract(), 0, 10), { kind: "full" });
    });
  });
}
