#!/usr/bin/env node
/**
 * Writes the public status file /ops/status.json on arrha.app: one true or false per coarse
 * check and the time it was written. No numbers, names, paths or addresses go into it. A check
 * that cannot be made counts as false; only `relay` is left out while the installed app release has
 * no health answer to ask (before 25 Dec 2026). Run by arrha-status.timer; no dependencies.
 */
import { execFileSync } from "node:child_process";
import { readdirSync, renameSync, rmSync, statfsSync, statSync, writeFileSync } from "node:fs";
import process from "node:process";
import { pathToFileURL } from "node:url";

const HOUR = 3_600_000;
const OUT = "/var/www/arrha.app/ops/status.json";
const BACKUPS = "/srv/arrha/backups";
const HEALTH = "http://127.0.0.1:8791/api/health";
const RELAY_OK = "/srv/arrha/ops/relay.ok";
const ACTIVE = [
  "arrha-app.service",
  "arrha-waitlist.service",
  "arrha-refill.timer",
  "arrha-ttl-extend.timer",
  "arrha-backup.timer",
];
// The refill and the TTL job are judged by their last success only: the refill runs every 10
// minutes, and the TTL is paid about 180 days ahead, so one bad night on testnet is no problem.
const NOT_FAILED = ["arrha-backup.service"];
export const TTL_HOURS = 7 * 24;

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

/**
 * What the app's health answer means: "ok", "bad", or "absent" for a release without one (Next
 * answers 404 or 405 there).
 */
export function readHealth(status, body) {
  if (status === 404 || status === 405) return "absent";
  return status === 200 && body?.ok === true ? "ok" : "bad";
}

/**
 * Can the fee sponsor serve? The app tries a wallet creation up to the point of sending and spends
 * nothing. Judged by the last success within an hour, so one slow answer from testnet is no problem.
 */
async function relay(now) {
  let body = null;
  let state = "bad";
  try {
    const r = await fetch(HEALTH, { signal: AbortSignal.timeout(50_000) });
    body = await r.json().catch(() => null);
    state = readHealth(r.status, body);
  } catch (e) {
    console.error(`status: relay: ${e.message}`);
  }
  if (state === "absent") {
    rmSync(RELAY_OK, { force: true });
    console.log("status: relay: this app release has no health answer; not checked");
    return undefined;
  }
  if (state === "ok") writeFileSync(RELAY_OK, "", { mode: 0o600 });
  else console.error(`status: relay: ${body?.reason ?? "no answer"}`);
  return fresh(statSync(RELAY_OK).mtimeMs, 1, now);
}

const checks = {
  units: () =>
    allStates(states(ACTIVE), ACTIVE.length, (s) => s === "active") &&
    allStates(states(NOT_FAILED), NOT_FAILED.length, (s) => s !== "failed" && s !== "unknown"),
  ttl: (now) => fresh(statSync("/srv/arrha/ops/ttl.ok").mtimeMs, TTL_HOURS, now),
  refill: (now) => fresh(statSync("/srv/arrha/ops/refill.ok").mtimeMs, 3, now),
  disk: () => {
    const { blocks, bfree, bavail } = statfsSync("/srv/arrha");
    const used = blocks - bfree;
    return used / (used + bavail) <= 0.9;
  },
  backup: (now) => fresh(newestBackup(readdirSync(BACKUPS)), 48, now),
  relay,
};

async function main() {
  const now = Date.now();
  const result = {};
  for (const [name, check] of Object.entries(checks)) {
    try {
      const value = await check(now);
      if (value !== undefined) result[name] = value;
    } catch (e) {
      console.error(`status: ${name}: ${e.message}`);
      result[name] = false;
    }
  }
  const ok = Object.values(result).every(Boolean);
  const text = `${JSON.stringify({ time: new Date().toISOString(), ok, checks: result })}\n`;
  writeFileSync(`${OUT}.new`, text, { mode: 0o644 });
  renameSync(`${OUT}.new`, OUT);
  console.log(text.trim());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
