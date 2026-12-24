#!/usr/bin/env node
/**
 * Backs up and restores Arrha's own server data (docs/OPERATIONS.md). No dependencies: plain
 * Node 22.16 or later with its built-in SQLite. File contents are never printed.
 *
 *   node backup.mjs run                      new folder in /srv/arrha/backups, keep the newest 14
 *   node backup.mjs verify <backup folder>   checksums, database integrity, JSON
 *   node backup.mjs restore <backup folder> <new folder>
 *       verify, then copy into a folder that does not exist yet. It never touches live files:
 *       putting the copies in place is a manual step.
 *
 * relay.db is in WAL mode, so its newest rows are in relay.db-wal and a plain file copy would
 * lose them or be torn. SQLite's backup API reads both, while the app keeps writing.
 */
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";
import process from "node:process";
import { backup, DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

const NAME = /^\d{8}T\d{6}Z$/;
const SUMS = "SHA256SUMS";
const FILES = ["app.env", "beta-usage.json", "relay.db"];

export const LIVE = {
  database: "/srv/arrha/app-data/relay.db",
  usage: "/srv/arrha/app-data/beta-usage.json",
  settings: "/etc/arrha/app.env",
  root: "/srv/arrha/backups",
  keep: 14,
};

const sha256 = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

function checkDatabase(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const [row] = db.prepare("PRAGMA integrity_check").all();
    if (row?.integrity_check !== "ok") throw new Error("relay.db fails its integrity check");
    const { n } = db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE type='table'").get();
    if (n === 0) throw new Error("relay.db has no tables");
    return n;
  } finally {
    db.close();
  }
}

/** Throws unless the folder holds exactly the expected, intact files. */
export function verify(dir) {
  const sums = readFileSync(join(dir, SUMS), "utf8").trim().split("\n");
  const names = sums.map((l) => l.slice(66)).sort();
  if (names.join() !== FILES.join()) throw new Error(`${SUMS} does not list the expected files`);
  for (const l of sums) {
    if (sha256(join(dir, l.slice(66))) !== l.slice(0, 64)) {
      throw new Error(`${l.slice(66)} does not match its checksum`);
    }
  }
  JSON.parse(readFileSync(join(dir, "beta-usage.json"), "utf8"));
  if (!/^ARRHA_POLICY_ID=C/m.test(readFileSync(join(dir, "app.env"), "utf8"))) {
    throw new Error("app.env looks incomplete");
  }
  return checkDatabase(join(dir, "relay.db"));
}

export async function run(live = LIVE, now = new Date()) {
  process.umask(0o077);
  const name = now.toISOString().replace(/[-:]|\.\d+/g, "");
  const partial = join(live.root, `.partial-${name}`);
  // Only a run that was killed leaves one of these behind.
  for (const d of readdirSync(live.root)) {
    if (d.startsWith(".partial-")) rmSync(join(live.root, d), { recursive: true });
  }
  mkdirSync(partial, { mode: 0o700 });

  const source = new DatabaseSync(live.database, { readOnly: true });
  try {
    await backup(source, join(partial, "relay.db"));
  } finally {
    source.close();
  }
  // The copy inherits WAL mode; one plain file is easier to move and to open read-only.
  const copy = new DatabaseSync(join(partial, "relay.db"));
  copy.exec("PRAGMA journal_mode=DELETE");
  copy.close();
  copyFileSync(live.usage, join(partial, "beta-usage.json"));
  copyFileSync(live.settings, join(partial, "app.env"));

  const lines = FILES.map((f) => `${sha256(join(partial, f))}  ${f}\n`);
  writeFileSync(join(partial, SUMS), lines.join(""));
  for (const f of [...FILES, SUMS]) chmodSync(join(partial, f), 0o600);
  verify(partial);
  renameSync(partial, join(live.root, name));

  // Only after the new copy is verified and in place.
  const all = readdirSync(live.root).filter((d) => NAME.test(d));
  const old = all.sort().slice(0, -live.keep);
  for (const d of old) rmSync(join(live.root, d), { recursive: true });
  console.log(`backup ${name} verified; ${all.length - old.length} kept, ${old.length} removed`);
  return join(live.root, name);
}

export function restore(from, to) {
  verify(from);
  process.umask(0o077);
  mkdirSync(to, { mode: 0o700 }); // fails when it exists: nothing is ever overwritten
  for (const f of [...FILES, SUMS]) {
    copyFileSync(join(from, f), join(to, f));
    chmodSync(join(to, f), 0o600);
  }
  return verify(to);
}

async function main([command, from, to]) {
  if (command === "run") await run();
  else if (command === "verify" && from) {
    console.log(`${basename(resolve(from))}: intact, ${verify(from)} tables`);
  } else if (command === "restore" && from && to) {
    console.log(
      `restored ${basename(resolve(from))} into ${to}: intact, ${restore(from, to)} tables`,
    );
  } else throw new Error("usage: backup.mjs run | verify <folder> | restore <folder> <new folder>");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`backup: ${e.message}`);
    process.exitCode = 1;
  });
}
