/**
 * Every public picture is served under nginx's own limit for static files, not the page limit:
 * a few visitors behind one address got 429 for pictures (docs/sealed-fixes.md, 23 Dec 2026).
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const conf = readFileSync(at("../../../../deploy/app/nginx-arrha-app-static.conf"), "utf8");
const block = /^location ~ (\S+) \{\n([\s\S]*?)^\}/m.exec(conf);
const pictures = new RegExp(block?.[1] ?? "(?!)");
const PICTURE = /\.(webp|avif|jpe?g|png|svg|gif|ico)$/;

test("every public picture and icon has the static limit", () => {
  const files = [
    ...readdirSync(at("../../public"), { recursive: true, encoding: "utf8" }),
    ...readdirSync(at("../app")),
  ].filter((f) => PICTURE.test(f));
  assert.ok(files.length > 20, "found the pictures");
  const missed = files.map((f) => `/${join(f)}`).filter((f) => !pictures.test(f));
  assert.deepEqual(missed, [], "add the folder to deploy/app/nginx-arrha-app-static.conf");
});

test("the pictures still have a limit, and no page or API path shares it", () => {
  assert.match(block?.[2] ?? "", /limit_except GET \{ deny all; \}/);
  assert.match(block?.[2] ?? "", /limit_req zone=arrha_app_static burst=\d+ nodelay;/);
  assert.match(block?.[2] ?? "", /limit_req_status 429;/);
  for (const path of [
    "/",
    "/beta",
    "/app",
    "/wallet",
    "/merchant",
    "/night",
    "/api/relay",
    "/api/night/a.webp",
    "/api/x.webp",
    "/wallet/icon.svg",
    "/night/a.webp/wallet",
  ])
    assert.ok(!pictures.test(path), path);
});
