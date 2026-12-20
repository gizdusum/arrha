import assert from "node:assert/strict";
import { test } from "node:test";
import {
  HANDOFF_TTL_S,
  gateFromEnv,
  keyId,
  makeHandoff,
  makePass,
  readHandoff,
  readPass,
  sha256Hex,
  type GateConfig,
} from "./gate.ts";

const SECRET = "test-secret-test-secret-test-secret-0123";
const NOW = 1_800_000_000;

async function configOf(...codes: string[]): Promise<GateConfig> {
  const entries = await Promise.all(
    codes.map(async (c, i) => `h-${String(i)}:${await sha256Hex(c)}`),
  );
  const g = gateFromEnv({
    ARRHA_BETA_GATE: "on",
    ARRHA_BETA_SECRET: SECRET,
    ARRHA_TRUSTED_PROXY_HOPS: "1",
    ARRHA_BETA_CODES: entries.join(","),
  });
  assert.ok(g.on && g.config !== null);
  return g.config;
}

test("hand-off: carries the key id only and reads back until it expires", async () => {
  const c = await configOf("ARRHA-AAAAAA", "ARRHA-BBBBBB");
  const kid = keyId(c.hashes[1] ?? "");
  const token = await makeHandoff(SECRET, kid, NOW);
  assert.match(token, /^h1\.[0-9a-f]{16}\.\d+\.[A-Za-z0-9_-]+$/);
  assert.ok(!token.includes("ARRHA"));
  assert.deepEqual(await readHandoff(token, c, NOW), { kid, expS: NOW + HANDOFF_TTL_S });
  assert.ok(await readHandoff(token, c, NOW + HANDOFF_TTL_S - 1));
  assert.equal(await readHandoff(token, c, NOW + HANDOFF_TTL_S), null);
});

test("hand-off: tampered, re-signed elsewhere or malformed tokens are refused", async () => {
  const c = await configOf("ARRHA-AAAAAA", "ARRHA-BBBBBB");
  const [a, b] = c.hashes.map(keyId) as [string, string];
  const token = await makeHandoff(SECRET, a, NOW);
  const [, , exp, sig] = token.split(".") as [string, string, string, string];
  // Another holder's key id with A's signature.
  assert.equal(await readHandoff(`h1.${b}.${exp}.${sig}`, c, NOW), null);
  // A later expiry with the old signature.
  assert.equal(await readHandoff(`h1.${a}.${String(Number(exp) + 600)}.${sig}`, c, NOW), null);
  // A changed signature character (the first: the last one carries padding bits).
  const flipped = (sig.startsWith("A") ? "B" : "A") + sig.slice(1);
  assert.equal(await readHandoff(`h1.${a}.${exp}.${flipped}`, c, NOW), null);
  // Signed with another secret.
  assert.equal(await readHandoff(await makeHandoff(`${SECRET}x`, a, NOW), c, NOW), null);
  // An expiry further out than a hand-off lasts, even if signed (a stolen secret aside).
  const far = await makeHandoff(SECRET, a, NOW + 3600);
  assert.equal(await readHandoff(far, c, NOW), null);
  for (const bad of [null, "", "h1", `h2.${a}.${exp}.${sig}`, `${token}.x`, "x".repeat(300)]) {
    assert.equal(await readHandoff(bad, c, NOW), null);
  }
});

test("hand-off: a pass or guest token is not a hand-off, and a hand-off is not a pass", async () => {
  const c = await configOf("ARRHA-AAAAAA");
  const kid = keyId(c.hashes[0] ?? "");
  const pass = await makePass(SECRET, "full", kid, NOW + 60);
  assert.equal(await readHandoff(pass, c, NOW), null);
  assert.equal(await readPass(await makeHandoff(SECRET, kid, NOW), c, NOW), null);
});

test("hand-off: removing the code's hash revokes it", async () => {
  const before = await configOf("ARRHA-AAAAAA", "ARRHA-BBBBBB");
  const kid = keyId(before.hashes[0] ?? "");
  const token = await makeHandoff(SECRET, kid, NOW);
  assert.ok(await readHandoff(token, before, NOW));
  const after = await configOf("ARRHA-BBBBBB");
  assert.equal(await readHandoff(token, after, NOW), null);
});
