// Checks for the static holding page: size budget, nothing loaded from elsewhere, the meta tags a
// phone and a link preview need, and the project's wording rules.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const SHIPPED = ["index.html", "favicon.svg"];
const html = readFileSync(join(dir, "index.html"), "utf8");
const text = html
  .replace(/<style[\s\S]*?<\/style>/g, "")
  .replace(/<[^>]+>/g, " ")
  .replace(/\s+/g, " ");

test("everything shipped fits in 30 KB", () => {
  const total = SHIPPED.reduce((sum, f) => sum + statSync(join(dir, f)).size, 0);
  assert.ok(total < 30 * 1024, `${total} bytes`);
});

test("only the files listed here are shipped", () => {
  const extra = readdirSync(dir).filter(
    (f) => !SHIPPED.includes(f) && !["package.json", "check.test.mjs", "README.md"].includes(f),
  );
  assert.deepEqual(extra, []);
});

test("nothing is loaded from another host: no scripts, fonts, trackers or forms", () => {
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /<form|<input|<iframe|<img/i);
  assert.doesNotMatch(html, /@import|url\(/i);
  assert.doesNotMatch(html, /(src|href)=["']?(https?:)?\/\//i);
});

test("phone, accessibility and preview basics are present", () => {
  assert.match(html, /<html lang="en">/);
  assert.match(html, /name="viewport" content="[^"]*viewport-fit=cover/);
  assert.match(html, /env\(safe-area-inset-bottom\)/);
  assert.match(html, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(html, /<title>[^<]+<\/title>/);
  for (const name of ['name="description"', 'property="og:title"', 'property="og:description"']) {
    assert.ok(html.includes(name), name);
  }
  assert.match(html, /rel="icon" href="favicon.svg"/);
});

test("the copy follows the project's wording rules", () => {
  assert.match(text, /Testnet demo coming soon/);
  assert.match(text, /© 2026 Arrha · Built on Stellar/);
  assert.doesNotMatch(html, /\b(earn|earns|earning|yield|yields|interest)\b/i);
  // No partner or endorsement claims, and no Stellar logo.
  assert.doesNotMatch(html, /SDF|Stellar Development Foundation|powered by|partner|official/i);
});
