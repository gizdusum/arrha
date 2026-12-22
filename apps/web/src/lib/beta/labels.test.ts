import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  CODE_PREFIX,
  gateFromEnv,
  isUnlimited,
  keyId,
  labelOf,
  makeGuestLinkPass,
  makePass,
  matchCode,
  readGuestLinkPass,
  readPass,
  sha256Hex,
  type GateConfig,
} from "./gate.ts";

const SECRET = "test-secret-test-secret-test-secret-0123";
const NOW = 1_800_000_000;
const BASE = { ARRHA_BETA_GATE: "on", ARRHA_BETA_SECRET: SECRET, ARRHA_TRUSTED_PROXY_HOPS: "1" };

async function entry(label: string, code: string): Promise<string> {
  return `${label}:${await sha256Hex(code)}`;
}

function configOf(codes: string): GateConfig {
  const g = gateFromEnv({ ...BASE, ARRHA_BETA_CODES: codes });
  assert.ok(g.on && g.config !== null, "config should be sound");
  return g.config;
}

test("labelled codes: each code matches under its own label", async () => {
  const c = configOf(
    [await entry("full-orbit", "ARRHA-AAAAAA"), await entry("byb", "ARRHA-BBBBBB")].join(" , "),
  );
  const a = await matchCode("arrha aaaaaa", c.hashes);
  const b = await matchCode("ARRHA-BBBBBB", c.hashes);
  assert.ok(a !== null && b !== null && a !== b);
  assert.equal(labelOf(c, a), "full-orbit");
  assert.equal(labelOf(c, b), "byb");
  assert.equal(await matchCode("ARRHA-CCCCCC", c.hashes), null);
});

test("a bare hash (listed before labels) still works and counts as code-<kid>", async () => {
  const h = await sha256Hex("ARRHA-AAAAAA");
  const c = configOf(`${h},${await entry("friend-1", "ARRHA-BBBBBB")}`);
  const kid = await matchCode("ARRHA-AAAAAA", c.hashes);
  assert.equal(kid, keyId(h));
  assert.equal(labelOf(c, keyId(h)), `code-${h.slice(0, 8)}`);
  assert.equal(labelOf(c, (await matchCode("ARRHA-BBBBBB", c.hashes)) ?? ""), "friend-1");
});

test("labels are case-folded; bad labels, a repeated label or code fail closed", async () => {
  const ok = configOf(await entry("Stellar-1", "ARRHA-AAAAAA"));
  assert.equal(labelOf(ok, keyId(ok.hashes[0] ?? "")), "stellar-1");
  const cases: [string, RegExp][] = [
    [await entry("has space", "ARRHA-AAAAAA"), /label/],
    [await entry("-lead", "ARRHA-AAAAAA"), /label/],
    [await entry("x".repeat(33), "ARRHA-AAAAAA"), /label/],
    [`${await entry("a", "ARRHA-AAAAAA")},${await entry("a", "ARRHA-BBBBBB")}`, /same label/],
    [`${await entry("a", "ARRHA-AAAAAA")},${await entry("b", "ARRHA-AAAAAA")}`, /same code/],
    ["byb:not-hex", /not SHA-256 hex/],
  ];
  for (const [codes, problem] of cases) {
    const g = gateFromEnv({ ...BASE, ARRHA_BETA_CODES: codes });
    assert.ok(g.on && g.config === null, codes);
    assert.match(g.problem, problem);
  }
});

test("revoking one code ends its passes and guest links; the others keep working", async () => {
  const a = await entry("full-orbit", "ARRHA-AAAAAA");
  const b = await entry("byb", "ARRHA-BBBBBB");
  const both = configOf(`${a},${b}`);
  const kidA = (await matchCode("ARRHA-AAAAAA", both.hashes)) ?? "";
  const kidB = (await matchCode("ARRHA-BBBBBB", both.hashes)) ?? "";
  const passA = await makePass(SECRET, "full", kidA, NOW + 100);
  const passB = await makePass(SECRET, "full", kidB, NOW + 100);
  const guestB = await makePass(SECRET, "guest", kidB, NOW + 100, "req1");
  const linkA = (await makeGuestLinkPass(SECRET, kidA, "req1", NOW + 100, NOW)) ?? "";
  const linkB = (await makeGuestLinkPass(SECRET, kidB, "req1", NOW + 100, NOW)) ?? "";

  const onlyB = configOf(b);
  assert.equal(await readPass(passA, onlyB, NOW), null);
  assert.equal(await readGuestLinkPass(linkA, "req1", onlyB, NOW), null);
  assert.equal((await readPass(passB, onlyB, NOW))?.kid, kidB);
  assert.equal((await readPass(guestB, onlyB, NOW))?.scope, "guest");
  assert.equal((await readGuestLinkPass(linkB, "req1", onlyB, NOW))?.kid, kidB);
  assert.equal(await matchCode("ARRHA-AAAAAA", onlyB.hashes), null);
  // A guest's pass carries the desk's key id, so its events count under the desk's label.
  assert.equal(labelOf(onlyB, (await readPass(guestB, onlyB, NOW))?.kid ?? ""), "byb");
});

const GENERATOR = fileURLToPath(
  new URL("../../../../../scripts/beta-codes-new.mjs", import.meta.url),
);

test("the generator's alphabet and label rule are the gate's", () => {
  const src = readFileSync(GENERATOR, "utf8");
  assert.ok(src.includes(`CODE_ALPHABET = "${CODE_ALPHABET}"`));
  assert.ok(src.includes(`CODE_PREFIX = "${CODE_PREFIX}"`));
  assert.ok(src.includes(`CODE_LENGTH = ${String(CODE_LENGTH)}`));
  assert.ok(src.includes("LABEL = /^[a-z0-9][a-z0-9-]{0,31}$/"));
});

test("the generator writes label code date to the file and prints only config entries", async () => {
  const dir = mkdtempSync(join(tmpdir(), "arrha-codes-"));
  const file = join(dir, "codes.txt");
  const out = execFileSync(
    process.execPath,
    [GENERATOR, "--file", file, "byb", "--count", "2", "--prefix", "friend"],
    { encoding: "utf8" },
  );
  const lines = readFileSync(file, "utf8").trim().split("\n");
  assert.equal(lines.length, 3);
  const codes = new Map<string, string>();
  for (const line of lines) {
    const m = /^([a-z0-9-]+) (ARRHA-[A-Z0-9]{6}) (\d{4}-\d{2}-\d{2})$/.exec(line);
    assert.ok(m, line);
    codes.set(m[1] ?? "", m[2] ?? "");
    for (const ch of (m[2] ?? "").slice(6)) assert.ok(CODE_ALPHABET.includes(ch), ch);
  }
  assert.deepEqual([...codes.keys()], ["byb", "friend-1", "friend-2"]);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  for (const [label, code] of codes) {
    assert.ok(!out.includes(code), "a code reached the terminal");
    assert.ok(out.includes(await entry(label, code)), label);
  }
  // The printed entries are what the gate reads.
  const oneLine = out.trim().split("\n").at(-1) ?? "";
  const c = configOf(oneLine);
  assert.equal(
    labelOf(c, (await matchCode(codes.get("friend-2") ?? "", c.hashes)) ?? ""),
    "friend-2",
  );
});

test("the generator refuses bad labels and a tracked file in a git checkout", () => {
  const run = (...args: string[]) =>
    execFileSync(process.execPath, [GENERATOR, ...args], { stdio: "pipe", encoding: "utf8" });
  const dir = mkdtempSync(join(tmpdir(), "arrha-codes-"));
  assert.throws(() => run("--file", join(dir, "x.txt"), "Bad Label"));
  assert.throws(() => run("--file", join(dir, "x.txt"), "a", "a"));
  assert.throws(() => run("--file", join(dir, "x.txt")));
  // This test file's own folder is tracked by git.
  const tracked = fileURLToPath(new URL("./beta-codes-test.txt", import.meta.url));
  assert.throws(() => run("--file", tracked, "byb"), /not ignored/);
});

test("only listed labels lose the usage limits; a typo or a bare hash keeps them", async () => {
  const env = {
    ...BASE,
    ARRHA_BETA_CODES: [
      await entry("full-orbit", "ARRHA-AAAAAA"),
      await entry("friend-1", "ARRHA-BBBBBB"),
      await sha256Hex("ARRHA-CCCCCC"),
    ].join(","),
  };
  const kid = async (code: string) => ({ kid: keyId(await sha256Hex(code)) });
  const load = (unlimited?: string) => {
    const g = gateFromEnv({ ...env, ARRHA_BETA_UNLIMITED_LABELS: unlimited });
    assert.ok(g.on && g.config !== null);
    return g.config;
  };
  const on = load(" Full-Orbit, no-such-label");
  assert.equal(isUnlimited(on, await kid("ARRHA-AAAAAA")), true);
  assert.equal(isUnlimited(on, await kid("ARRHA-BBBBBB")), false);
  assert.equal(isUnlimited(on, await kid("ARRHA-CCCCCC")), false);
  assert.equal(isUnlimited(on, null), false);
  assert.equal(isUnlimited(load(), await kid("ARRHA-AAAAAA")), false);
});
