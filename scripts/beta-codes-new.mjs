#!/usr/bin/env node
/**
 * Makes labelled beta codes for the deployed app's beta gate (deploy/app/README.md, "Beta
 * access gate"). Run it on your own machine, never on the server:
 *
 *   node scripts/beta-codes-new.mjs full-orbit byb friend-1 friend-2
 *   node scripts/beta-codes-new.mjs --count 4 --prefix stellar        # stellar-1 .. stellar-4
 *   node scripts/beta-codes-new.mjs --file /path/outside/git.txt byb
 *
 * Each code (`ARRHA-XXXXXX`, an alphabet without 0, O, 1, I, L) is appended with its label and
 * date to the codes file (default ~/.arrha/beta-codes.txt, mode 600) as `label code date`; it
 * is never printed. The terminal shows only the server config: `label:sha256` entries for
 * `ARRHA_BETA_CODES`. A file inside a git checkout is refused unless git ignores it.
 */
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, chmodSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Must match apps/web/src/lib/beta/gate.ts (CODE_PREFIX, CODE_ALPHABET, CODE_LENGTH, LABEL). */
export const CODE_PREFIX = "ARRHA-";
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 6;
export const LABEL = /^[a-z0-9][a-z0-9-]{0,31}$/;

/** A random code, uniform over the alphabet (rejection sampling). */
export function newCode(random = (n) => randomBytes(n)) {
  const limit = 256 - (256 % CODE_ALPHABET.length);
  let out = "";
  while (out.length < CODE_LENGTH) {
    for (const b of random(16)) {
      if (b < limit && out.length < CODE_LENGTH) out += CODE_ALPHABET[b % CODE_ALPHABET.length];
    }
  }
  return `${CODE_PREFIX}${out}`;
}

/** The `ARRHA_BETA_CODES` entry for a code (SHA-256 of its canonical form). */
export function configEntry(label, code) {
  return `${label}:${createHash("sha256").update(code).digest("hex")}`;
}

/** Labels from the arguments: names as given, or `--count N --prefix p` for p-1 .. p-N. */
export function parseArgs(argv) {
  const labels = [];
  let file = `${homedir()}/.arrha/beta-codes.txt`;
  let count = null;
  let prefix = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === "--file") file = value();
    else if (a === "--count") count = Number(value());
    else if (a === "--prefix") prefix = value();
    else if (a.startsWith("--")) throw new Error(`unknown option ${a}`);
    else labels.push(a);
  }
  if (count !== null || prefix !== null) {
    if (!Number.isInteger(count) || count < 1 || count > 50 || prefix === null) {
      throw new Error("--count (1 to 50) and --prefix go together");
    }
    for (let n = 1; n <= count; n++) labels.push(`${prefix}-${String(n)}`);
  }
  if (labels.length === 0) throw new Error("name at least one label");
  for (const l of labels) {
    if (!LABEL.test(l))
      throw new Error(`label "${l}": use a-z, 0-9 and hyphens, 1 to 32 characters`);
  }
  if (new Set(labels).size !== labels.length) throw new Error("a label is given twice");
  return { labels, file: resolve(file.replace(/^~(?=\/)/, homedir())) };
}

/** Refuses a file git would track: codes never go into a repository. */
function refuseTracked(file) {
  let top;
  try {
    top = execFileSync("git", ["-C", dirname(file), "rev-parse", "--show-toplevel"], {
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  } catch {
    return; // Not inside a git checkout.
  }
  try {
    execFileSync("git", ["-C", top, "check-ignore", "-q", file], { stdio: "ignore" });
  } catch {
    throw new Error(`${file} is inside a git checkout and not ignored; pick a file outside it`);
  }
}

function labelsInFile(file) {
  try {
    return new Set(
      readFileSync(file, "utf8")
        .split("\n")
        .map((line) => line.split(/[\s,]+/)[0])
        .filter(Boolean),
    );
  } catch {
    return new Set();
  }
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
    mkdirSync(dirname(args.file), { recursive: true, mode: 0o700 });
    refuseTracked(args.file);
  } catch (e) {
    console.error(`beta-codes-new: ${e.message}`);
    console.error(
      "Usage: node scripts/beta-codes-new.mjs [--file path] label... | --count N --prefix name",
    );
    process.exit(2);
  }
  const existing = labelsInFile(args.file);
  const reused = args.labels.filter((l) => existing.has(l));
  if (reused.length > 0) {
    console.warn(
      `Note: ${reused.join(", ")} already in ${args.file}; the new code replaces the old one only once you swap its entry on the server.`,
    );
  }
  const date = new Date().toISOString().slice(0, 10);
  const entries = [];
  for (const label of args.labels) {
    const code = newCode();
    appendFileSync(args.file, `${label} ${code} ${date}\n`, { mode: 0o600 });
    entries.push(configEntry(label, code));
  }
  chmodSync(args.file, 0o600);
  console.log(
    `${String(args.labels.length)} codes appended to ${args.file} (mode 600). Never commit it.`,
  );
  console.log("");
  console.log("Server config: add these entries to ARRHA_BETA_CODES in /etc/arrha/app.env");
  console.log("(comma-separated, with any entries already there), then restart arrha-app:");
  console.log("");
  for (const e of entries) console.log(e);
  console.log("");
  console.log("All on one line:");
  console.log(entries.join(","));
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
