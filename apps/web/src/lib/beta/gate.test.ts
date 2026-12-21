import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeRequest } from "../arrha/chain/requests.ts";
import {
  GUEST_TTL_MAX_S,
  allows,
  gateFromEnv,
  keyId,
  makeGuestLinkPass,
  passOpens,
  newCode,
  normalizeCode,
  CODE_ALPHABET,
  makePass,
  matchCode,
  pathRule,
  readGuestLinkPass,
  readPass,
  requestIdOf,
  safeNext,
  sha256Hex,
  type GateConfig,
} from "./gate.ts";

/** A request link's `req` blob, as the testnet desk encodes it. */
function req(id: string): string {
  return encodeRequest({
    v: 1,
    id,
    merchant: `G${"A".repeat(55)}`,
    merchantName: "Hotel Galata",
    reference: "Room 204",
    token: `C${"B".repeat(55)}`,
    amount: "1000000",
    expiresAt: "2027-01-01T00:00:00.000Z",
  });
}

const SECRET = "test-secret-test-secret-test-secret-0123";
const NOW = 1_800_000_000;

async function config(...codes: string[]): Promise<GateConfig> {
  return { hashes: await Promise.all(codes.map((c) => sha256Hex(c))), secret: SECRET };
}

test("the gate is off only when unset or off; any other value is on, with a warning", async () => {
  assert.deepEqual(gateFromEnv({}), { on: false });
  assert.deepEqual(gateFromEnv({ ARRHA_BETA_GATE: "" }), { on: false });
  assert.deepEqual(gateFromEnv({ ARRHA_BETA_GATE: " OFF " }), { on: false });
  const h = await sha256Hex("judge-1");
  const sound = { ARRHA_BETA_CODES: h, ARRHA_BETA_SECRET: SECRET, ARRHA_TRUSTED_PROXY_HOPS: "1" };
  const on = gateFromEnv({ ...sound, ARRHA_BETA_GATE: "on" });
  assert.ok(on.on && on.config !== null && on.warning === undefined);
  for (const value of ["1", "true", "yes", "onn"]) {
    const g = gateFromEnv({ ...sound, ARRHA_BETA_GATE: value });
    assert.ok(g.on && g.config !== null, value);
    assert.match(g.warning ?? "", /is not "on" or "off"; the gate is on/);
  }
});

test("on without a sound setup fails closed", async () => {
  const h = await sha256Hex("judge-1");
  const base = { ARRHA_BETA_GATE: "on", ARRHA_TRUSTED_PROXY_HOPS: "1" };
  const empty = gateFromEnv({ ...base, ARRHA_BETA_SECRET: SECRET });
  assert.ok(empty.on && empty.config === null);
  const plain = gateFromEnv({ ...base, ARRHA_BETA_CODES: "judge-1", ARRHA_BETA_SECRET: SECRET });
  assert.ok(plain.on && plain.config === null, "a plaintext code in the env is refused");
  const short = gateFromEnv({ ...base, ARRHA_BETA_CODES: h, ARRHA_BETA_SECRET: "short" });
  assert.ok(short.on && short.config === null);
  // Without the proxy count every visitor behind nginx would share one unlock bucket.
  for (const hops of [undefined, "", "many"]) {
    const g = gateFromEnv({
      ARRHA_BETA_GATE: "on",
      ARRHA_BETA_CODES: h,
      ARRHA_BETA_SECRET: SECRET,
      ARRHA_TRUSTED_PROXY_HOPS: hops,
    });
    assert.ok(g.on && g.config === null && g.problem.includes("ARRHA_TRUSTED_PROXY_HOPS"), hops);
  }
  const noProxy = gateFromEnv({
    ARRHA_BETA_GATE: "on",
    ARRHA_BETA_CODES: h,
    ARRHA_BETA_SECRET: SECRET,
    ARRHA_TRUSTED_PROXY_HOPS: "0",
  });
  assert.ok(noProxy.on && noProxy.config !== null, "0 is a deliberate answer");
  const ok = gateFromEnv({
    ...base,
    ARRHA_BETA_GATE: " ON ",
    ARRHA_BETA_CODES: ` ${h.toUpperCase()} , ${await sha256Hex("judge-2")}`,
    ARRHA_BETA_SECRET: SECRET,
  });
  assert.ok(ok.on && ok.config !== null);
  assert.equal(ok.config.hashes[0], h);
});

test("codes are normalized: spaces, case and the hyphen do not matter", () => {
  for (const typed of [
    "ARRHA-K7M2QX",
    " arrha-k7m2qx ",
    "ARRHAK7M2QX",
    "arrha k7m2qx",
    "A R R H A - K 7 M 2 Q X",
    "\tarrha-K7m2qx\n",
  ]) {
    assert.equal(normalizeCode(typed), "ARRHA-K7M2QX", JSON.stringify(typed));
  }
  // Not the format: kept as typed (upper case, no spaces), so it matches no code.
  assert.equal(normalizeCode("judge 42"), "JUDGE42");
  assert.equal(normalizeCode("ARRHA-K7M2Q"), "ARRHA-K7M2Q");
  assert.equal(normalizeCode("ARRHA--K7M2QX"), "ARRHA--K7M2QX");
  // Look-alikes are not in the alphabet, so a code with them is not canonical.
  assert.equal(normalizeCode("arrha-o0i1lx"), "ARRHA-O0I1LX");
});

test("new codes follow the format, from the unambiguous alphabet, uniformly", () => {
  for (let i = 0; i < 200; i++) {
    const c = newCode();
    assert.match(c, /^ARRHA-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    assert.equal(normalizeCode(c), c);
  }
  assert.equal(CODE_ALPHABET.length, 31);
  assert.doesNotMatch(CODE_ALPHABET, /[0O1IL]/);
  // Bytes at or above 248 (= 8 x 31) are skipped, so no character is favoured.
  const bytes = [255, 250, 248, 0, 30, 31, 62, 247, 1];
  assert.equal(
    newCode(() => Uint8Array.from(bytes)),
    "ARRHA-A9AA9B",
  );
});

test("a code matches its hash in any typed form; anything else does not", async () => {
  const c = await config("ARRHA-K7M2QX", "ARRHA-ZZZZZZ");
  const kid = keyId(await sha256Hex("ARRHA-K7M2QX"));
  assert.equal(await matchCode("ARRHA-K7M2QX", c.hashes), kid);
  assert.equal(await matchCode("  arrha k7m2qx \n", c.hashes), kid);
  assert.equal(await matchCode("ARRHAK7M2QX", c.hashes), kid);
  assert.equal(await matchCode("ARRHA-K7M2QY", c.hashes), null);
  assert.equal(await matchCode("", c.hashes), null);
  assert.equal(await matchCode("x".repeat(500), c.hashes), null);
  // The same value as the deploy one-liner: printf %s ARRHA-K7M2QX | sha256sum
  assert.equal(
    await sha256Hex("ARRHA-K7M2QX"),
    "fdb0b216a0e3d7ed206d00853a6699a91eaa963dda86f98e771e35dcbf94efa5",
  );
});

test("a pass is accepted only signed, unexpired and from a code still listed", async () => {
  const c = await config("judge-42");
  const kid = keyId(c.hashes[0] ?? "");
  const token = await makePass(SECRET, "full", kid, NOW + 60);
  assert.deepEqual(await readPass(token, c, NOW), {
    scope: "full",
    kid,
    expS: NOW + 60,
    requestId: null,
  });
  // Expired.
  assert.equal(await readPass(token, c, NOW + 60), null);
  // Tampered: scope raised, expiry pushed, signature from another secret, garbage.
  const guest = await makePass(SECRET, "guest", kid, NOW + 60, "abc123def0");
  const gsig = guest.split(".")[5] ?? "";
  assert.equal(await readPass(`v1.f.${kid}.${String(NOW + 60)}.${gsig}`, c, NOW), null);
  // A guest pass moved to another request.
  assert.equal(await readPass(guest.replace("abc123def0", "zzz123def0"), c, NOW), null);
  // A guest pass without its request (the old format) is not accepted.
  assert.equal(await readPass(`v1.g.${kid}.${String(NOW + 60)}.${gsig}`, c, NOW), null);
  await assert.rejects(makePass(SECRET, "guest", kid, NOW + 60));
  const [, , , , fullSig] = token.split(".");
  assert.equal(await readPass(`v1.f.${kid}.${String(NOW + 9999)}.${fullSig ?? ""}`, c, NOW), null);
  const other = await makePass("another-secret-another-secret-0123456", "full", kid, NOW + 60);
  assert.equal(await readPass(other, c, NOW), null);
  for (const bad of [undefined, "", "v1.f", "v2.f.x.1.y", `${token}x`, `${token}.extra`]) {
    assert.equal(await readPass(bad, c, NOW), null);
  }
  // Revoked: the code's hash is no longer listed.
  const revoked = await config("someone-else");
  assert.equal(await readPass(token, revoked, NOW), null);
});

test("a guest pass opens what a guest needs and no more", async () => {
  const c = await config("judge-42");
  const kid = keyId(c.hashes[0] ?? "");
  const guest = await readPass(
    await makePass(SECRET, "guest", kid, NOW + 60, "abc123def0"),
    c,
    NOW,
  );
  const full = await readPass(await makePass(SECRET, "full", kid, NOW + 60), c, NOW);
  assert.equal(guest?.requestId, "abc123def0");
  assert.equal(allows(guest, "guest"), true);
  assert.equal(allows(guest, "full"), false);
  assert.equal(allows(full, "full"), true);
  assert.equal(allows(null, "guest"), false);

  // Pages: the guest's own request, or the wallet with no request; never another request.
  const q = (s: string) => new URLSearchParams(s);
  const wallet = pathRule("/wallet");
  assert.equal(passOpens(guest, wallet, q("hold=abc123def0")), true);
  assert.equal(passOpens(guest, wallet, q(`req=${req("abc123def0")}`)), true);
  assert.equal(passOpens(guest, wallet, q("")), true);
  assert.equal(passOpens(guest, wallet, q("hold=zzz123def0")), false);
  assert.equal(passOpens(guest, wallet, q(`req=${req("zzz123def0")}`)), false);
  assert.equal(passOpens(guest, wallet, q("req=garbage")), false);
  assert.equal(passOpens(guest, pathRule("/merchant"), q("")), false);
  assert.equal(passOpens(guest, pathRule("/api/relay"), q("")), true);
  assert.equal(passOpens(guest, pathRule("/api/fystack/other"), q("")), false);
  assert.equal(passOpens(full, wallet, q("hold=zzz123def0")), true);
  assert.equal(passOpens(null, wallet, q("")), false);
  assert.equal(passOpens(null, pathRule("/"), q("")), true);
});

test("a request link pass is bound to its request and ends with it, at most 48 h", async () => {
  const c = await config("judge-42");
  const kid = keyId(c.hashes[0] ?? "");
  const p = await makeGuestLinkPass(SECRET, kid, "abc123def0", NOW + 3600, NOW);
  assert.ok(p);
  assert.deepEqual(await readGuestLinkPass(p, "abc123def0", c, NOW), {
    scope: "guest",
    kid,
    expS: NOW + 3600,
    requestId: "abc123def0",
  });
  assert.equal(await readGuestLinkPass(p, "zzz123def0", c, NOW), null, "another request");
  assert.equal(await readGuestLinkPass(p, "abc123def0", c, NOW + 3600), null, "request ended");
  assert.equal(await readGuestLinkPass(p, "abc123def0", await config("x"), NOW), null, "revoked");
  // A week-long request: the pass still ends after 48 hours.
  const long = await makeGuestLinkPass(SECRET, kid, "abc123def0", NOW + 7 * 86400, NOW);
  assert.ok(long);
  assert.equal(long.split(".")[2], String(NOW + GUEST_TTL_MAX_S));
  assert.equal(await readGuestLinkPass(long, "abc123def0", c, NOW + GUEST_TTL_MAX_S), null);
  // Ended or malformed requests get no pass; a full pass is not a link pass.
  assert.equal(await makeGuestLinkPass(SECRET, kid, "abc123def0", NOW - 1, NOW), null);
  assert.equal(await makeGuestLinkPass(SECRET, kid, "bad id!", NOW + 60, NOW), null);
  const full = await makePass(SECRET, "full", kid, NOW + 60);
  assert.equal(await readGuestLinkPass(full, "abc123def0", c, NOW), null);
});

test("the request id comes from ?hold= or from inside ?req=, as the backends read them", () => {
  const q = (s: string) => new URLSearchParams(s);
  assert.equal(requestIdOf(q("hold=c2d0471309ffe38f")), "c2d0471309ffe38f");
  assert.equal(requestIdOf(q(`req=${req("abc123def0")}`)), "abc123def0");
  assert.equal(requestIdOf(q("req=%%%")), null);
  assert.equal(requestIdOf(q("req=bm90IGpzb24")), null);
  // Only what the testnet backend's decoder accepts counts: an id alone is not a request.
  const bare = Buffer.from(JSON.stringify({ v: 1, id: "abc123def0" })).toString("base64url");
  assert.equal(requestIdOf(q(`req=${bare}`)), null);
  assert.equal(requestIdOf(q("")), null);
});

test("an ambiguous link names no request", () => {
  const q = (s: string) => new URLSearchParams(s);
  const A = "abc123def0";
  const B = "zzz123def0";
  // hold and req: only when both name the same request, in either order.
  assert.equal(requestIdOf(q(`hold=${A}&req=${req(A)}`)), A);
  assert.equal(requestIdOf(q(`req=${req(A)}&hold=${A}`)), A);
  assert.equal(requestIdOf(q(`hold=${A}&req=${req(B)}`)), null);
  assert.equal(requestIdOf(q(`req=${req(B)}&hold=${A}`)), null);
  assert.equal(requestIdOf(q(`hold=${A}&req=garbage`)), null);
  assert.equal(requestIdOf(q(`hold=bad!&req=${req(A)}`)), null);
  // A parameter given twice, even with the same value.
  assert.equal(requestIdOf(q(`req=${req(A)}&req=${req(B)}`)), null);
  assert.equal(requestIdOf(q(`req=${req(A)}&req=${req(A)}`)), null);
  assert.equal(requestIdOf(q(`hold=${A}&hold=${B}`)), null);
  assert.equal(requestIdOf(q(`hold=${B}&hold=${A}`)), null);
});

test("a guest pass for one request never opens another through a mixed link", async () => {
  const c = await config("judge-42");
  const kid = keyId(c.hashes[0] ?? "");
  const guest = await readPass(
    await makePass(SECRET, "guest", kid, NOW + 60, "abc123def0"),
    c,
    NOW,
  );
  const wallet = pathRule("/wallet");
  const opens = (s: string) => passOpens(guest, wallet, new URLSearchParams(s));
  const A = "abc123def0";
  const B = "zzz123def0";
  assert.equal(opens(`hold=${A}&req=${req(B)}`), false);
  assert.equal(opens(`req=${req(B)}&hold=${A}`), false);
  assert.equal(opens(`req=${req(A)}&req=${req(B)}`), false);
  assert.equal(opens(`req=${req(B)}&req=${req(A)}`), false);
  assert.equal(opens(`hold=${A}&hold=${B}`), false);
  assert.equal(opens(`hold=${A}&req=${req(A)}`), true);
  // A link pass is bound the same way.
  const p = await makeGuestLinkPass(SECRET, kid, A, NOW + 3600, NOW);
  assert.equal(
    await readGuestLinkPass(p, requestIdOf(new URLSearchParams(`hold=${A}&req=${req(B)}`)), c, NOW),
    null,
  );
});

test("next is a path on this site, or the landing", () => {
  assert.equal(safeNext("/wallet?req=abc&x=1"), "/wallet?req=abc&x=1");
  assert.equal(safeNext("/merchant"), "/merchant");
  for (const bad of [
    null,
    "",
    "merchant",
    "//evil.example/x",
    "/\\evil.example",
    "https://evil.example/",
    "javascript:alert(1)",
    "/\u0000x",
    "/beta",
    "/api/relay",
  ]) {
    assert.equal(safeNext(bad), "/", String(bad));
  }
});

test("only the desk, the wallet and the APIs they call are gated", () => {
  assert.deepEqual(pathRule("/"), { kind: "public" });
  assert.deepEqual(pathRule("/beta"), { kind: "public" });
  assert.deepEqual(pathRule("/404"), { kind: "public" });
  assert.deepEqual(pathRule("/api/beta/unlock"), { kind: "public" });
  assert.deepEqual(pathRule("/api/fystack/webhook"), { kind: "public" });
  assert.deepEqual(pathRule("/api/health"), { kind: "public" });
  assert.deepEqual(pathRule("/api/waitlist"), { kind: "public" });
  assert.deepEqual(pathRule("/api/waitlistx"), { kind: "api", needs: "full" });
  assert.deepEqual(pathRule("/wallet"), { kind: "page", needs: "guest" });
  assert.deepEqual(pathRule("/merchant"), { kind: "page", needs: "full" });
  assert.deepEqual(pathRule("/merchantx"), { kind: "public" });
  // The beta home is inside, like the desk; the door stays outside.
  assert.deepEqual(pathRule("/app"), { kind: "page", needs: "full" });
  assert.deepEqual(pathRule("/app/"), { kind: "page", needs: "full" });
  assert.deepEqual(pathRule("/app/demo"), { kind: "page", needs: "full" });
  assert.deepEqual(pathRule("/apps"), { kind: "public" });
  assert.deepEqual(pathRule("/beta"), { kind: "public" });
  assert.deepEqual(pathRule("/api/relay"), { kind: "api", needs: "guest" });
  assert.deepEqual(pathRule("/api/faucet"), { kind: "api", needs: "guest" });
  // A new API route is gated until it is listed.
  assert.deepEqual(pathRule("/api/fystack/other"), { kind: "api", needs: "full" });
  assert.deepEqual(pathRule("/api/betaxyz"), { kind: "api", needs: "full" });
});

test("the marketing pages and their read-only chain reads are public", () => {
  for (const page of [
    "/how-it-works",
    "/safety",
    "/ledger",
    "/developers",
    "/brand",
    "/roadmap",
    "/privacy",
    "/terms",
  ]) {
    assert.deepEqual(pathRule(page), { kind: "public" }, page);
  }
  assert.deepEqual(pathRule("/api/chain/ledger"), { kind: "public" });
  assert.deepEqual(pathRule("/api/chain/contracts"), { kind: "public" });
  // Only those two reads: anything else under /api/chain stays gated.
  assert.deepEqual(pathRule("/api/chain/relay"), { kind: "api", needs: "full" });
  assert.deepEqual(pathRule("/api/chainx"), { kind: "api", needs: "full" });
});
