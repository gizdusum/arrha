import assert from "node:assert/strict";
import { test } from "node:test";
import { contentSecurityPolicy, newNonce } from "./csp.ts";

const directive = (policy: string, name: string) =>
  policy
    .split("; ")
    .find((d) => d.startsWith(`${name} `))
    ?.slice(name.length + 1);

test("production: scripts by file or nonce only, no unsafe-inline or unsafe-eval", () => {
  const policy = contentSecurityPolicy("abc", { dev: false, https: true });
  assert.equal(directive(policy, "script-src"), "'self' 'nonce-abc'");
  assert.equal(directive(policy, "style-src"), "'self'");
  assert.doesNotMatch(policy, /unsafe-inline|unsafe-eval/);
  assert.match(policy, /; upgrade-insecure-requests$/);
  assert.equal(directive(policy, "object-src"), "'none'");
  assert.equal(directive(policy, "frame-ancestors"), "'self'");
});

test("development adds only what next dev needs; plain http gets no upgrade", () => {
  const policy = contentSecurityPolicy("abc", { dev: true, https: false });
  assert.equal(directive(policy, "script-src"), "'self' 'nonce-abc' 'unsafe-eval'");
  assert.equal(directive(policy, "style-src"), "'self' 'unsafe-inline'");
  assert.doesNotMatch(policy, /upgrade-insecure-requests/);
});

test("nonces are fresh, 16 bytes of base64", () => {
  const a = newNonce();
  assert.equal(Buffer.from(a, "base64").length, 16);
  assert.notEqual(a, newNonce());
});
