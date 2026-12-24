#!/usr/bin/env node
/**
 * Writes the public status file /ops/status.json on arrha.app: one true or false per coarse
 * check and the time it was written. No numbers, names, paths or addresses go into it. A check
 * that cannot be made counts as false. Run by arrha-status.timer; no dependencies.
 */
import { execFileSync } from "node:child_process";
import { readdirSync, renameSync, statfsSync, statSync, writeFileSync } from "node:fs";
import process from "node:process";
import { pathToFileURL } from "node:url";

const HOUR = 3_600_000;
const OUT = "/var/www/arrha.app/ops/status.json";
const BACKUPS = "/srv/arrha/backups";
const ACTIVE = [
  "arrha-app.service",
  "arrha-waitlist.service",
  "arrha-refill.timer",
  "arrha-ttl-extend.timer",
  "arrha-backup.timer",
];
// The refill is judged by its last success only: it runs every 10 minutes, so one slow answer
// from Horizon is no problem.
const NOT_FAILED = ["arrha-ttl-extend.service", "arrha-backup.service"];

/** The state of each unit, in order. systemctl exits non-zero for some states: not an error. */
function states(units) {
  try {
    return execFileSync("/usr/bin/systemctl", ["is-active", ...units], { encoding: "utf8" });
  } catch (e) {
    return String(e.stdout ?? "");
  }
}

/** True when every unit answered and `good` accepts each state. */
export function allStates(output, count, good) {
  const lines = output.trim().split("\n").filter(Boolean);
  return lines.length === count && lines.every(good);
}

/** Time of the newest complete backup folder (named by UTC time), or 0. */
export function newestBackup(names) {
  const times = names.flatMap((n) => {
    const m = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(n);
    return m ? [Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5], m[6])] : [];
  });
  return Math.max(0, ...times);
}

const fresh = (time, hours, now) => now - time < hours * HOUR;

const checks = {
  units: () =>
    allStates(states(ACTIVE), ACTIVE.length, (s) => s === "active") &&
    allStates(states(NOT_FAILED), NOT_FAILED.length, (s) => s !== "failed" && s !== "unknown"),
  // Daily within a 4-hour window, so up to 28 hours between two runs.
  ttl: (now) => fresh(statSync("/srv/arrha/ops/ttl.ok").mtimeMs, 36, now),
  refill: (now) => fresh(statSync("/srv/arrha/ops/refill.ok").mtimeMs, 3, now),
  disk: () => {
    const { blocks, bfree, bavail } = statfsSync("/srv/arrha");
    const used = blocks - bfree;
    return used / (used + bavail) <= 0.9;
  },
  backup: (now) => fresh(newestBackup(readdirSync(BACKUPS)), 48, now),
};

function main() {
  const now = Date.now();
  const result = {};
  for (const [name, check] of Object.entries(checks)) {
    try {
      result[name] = check(now);
    } catch (e) {
      console.error(`status: ${name}: ${e.message}`);
      result[name] = false;
    }
  }
  const ok = Object.values(result).every(Boolean);
  const text = `${JSON.stringify({ time: new Date(now).toISOString(), ok, checks: result })}\n`;
  writeFileSync(`${OUT}.new`, text, { mode: 0o644 });
  renameSync(`${OUT}.new`, OUT);
  console.log(text.trim());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
