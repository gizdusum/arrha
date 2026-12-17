import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { existsSync } from "node:fs";
import { UsageError, run } from "../src/cli.ts";
import { MissingDatabase, WaitlistStore, toCsv } from "../src/store.ts";

function seeded() {
  const dir = mkdtempSync(join(tmpdir(), "arrha-waitlist-cli-"));
  const db = join(dir, "waitlist.db");
  const s = new WaitlistStore(db);
  s.add("b@example.com", "v1", new Date("2026-12-18T10:00:01Z"));
  s.add("a@example.com", "v1", new Date("2026-12-18T10:00:00Z"));
  s.close();
  let out = "";
  return {
    dir,
    db,
    run: (...args: string[]) => {
      out = "";
      run(args, db, (t) => (out += t));
      return out;
    },
    done: () => rmSync(dir, { recursive: true, force: true }),
  };
}

test("export writes every sign-up as CSV, oldest first", () => {
  const c = seeded();
  try {
    assert.equal(
      c.run("export"),
      "email,created_at,consent_version\r\na@example.com,2026-12-18T10:00:00.000Z,v1\r\nb@example.com,2026-12-18T10:00:01.000Z,v1\r\n",
    );
    const file = join(c.dir, "out.csv");
    c.run("export", "--out", file);
    assert.match(readFileSync(file, "utf8"), /^email,created_at/);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.throws(() => c.run("export", "--out", file), /EEXIST/); // never overwrites
  } finally {
    c.done();
  }
});

test("delete removes one address, in any case or spacing", () => {
  const c = seeded();
  try {
    assert.equal(c.run("delete", "  A@Example.com "), "deleted\n");
    assert.equal(c.run("delete", "a@example.com"), "not on the list\n");
    assert.equal(c.run("count"), "1\n");
    assert.doesNotMatch(c.run("export"), /a@example\.com/);
  } finally {
    c.done();
  }
});

test("a mistyped database path fails loudly and creates nothing", () => {
  const c = seeded();
  try {
    const wrong = join(c.dir, "typo.db");
    for (const args of [["delete", "a@example.com"], ["export"], ["count"]]) {
      assert.throws(() => run(args, wrong, () => undefined), MissingDatabase);
    }
    assert.equal(existsSync(wrong), false);
  } finally {
    c.done();
  }
});

test("a deleted address leaves no trace in the database file or its log", () => {
  const c = seeded();
  try {
    // The service keeps its own connection open, as on the server.
    const service = new WaitlistStore(c.db);
    service.add("forget-me@example.com", "v1", new Date("2026-12-18T11:00:00Z"));
    const files = () =>
      [c.db, `${c.db}-wal`]
        .filter((f) => existsSync(f))
        .map((f) => readFileSync(f).toString("latin1"))
        .join("");
    assert.match(files(), /forget-me@example\.com/);
    assert.equal(c.run("delete", "forget-me@example.com"), "deleted\n");
    assert.doesNotMatch(files(), /forget-me/);
    service.close();
  } finally {
    c.done();
  }
});

test("unknown commands and missing arguments are usage errors", () => {
  const c = seeded();
  try {
    assert.throws(() => c.run("drop"), UsageError);
    assert.throws(() => c.run("delete"), UsageError);
    assert.throws(() => c.run("export", "--out"), UsageError);
  } finally {
    c.done();
  }
});

test("CSV quoting follows RFC 4180", () => {
  assert.equal(
    toCsv([{ email: 'x,"y"@example.com', created_at: "t", consent_version: "v" }]),
    'email,created_at,consent_version\r\n"x,""y""@example.com",t,v\r\n',
  );
});
