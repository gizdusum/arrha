// Checks for the built holding site: size budget, nothing loaded from elsewhere, the meta tags a
// phone and a link preview need, the script-free waitlist form, the privacy notice, and the
// project's wording rules.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { DEFAULT_PRIVACY_CONTACT, build } from "./build.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const CONTACT = "privacy-test@example.org";
const tmp = mkdtempSync(join(tmpdir(), "arrha-holding-"));
const dist = build(CONTACT, join(tmp, "dist"));
after(() => rmSync(tmp, { recursive: true, force: true }));

const SHIPPED = ["favicon.svg", "index.html", "privacy/index.html"];
const read = (f) => readFileSync(join(dist, f), "utf8");
const index = read("index.html");
const privacy = read("privacy/index.html");
const textOf = (html) =>
  html
    .replace(/<style[\s\S]*?<\/style>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

test("the contact defaults to hello@arrha.app, and a bad override stops the build", () => {
  assert.equal(DEFAULT_PRIVACY_CONTACT, "hello@arrha.app");
  const out = build(undefined, join(tmp, "default"));
  assert.match(readFileSync(join(out, "privacy/index.html"), "utf8"), /mailto:hello@arrha\.app/);
  for (const bad of ["", "{{PRIVACY_CONTACT}}", "not an email"]) {
    assert.throws(() => build(bad, join(tmp, "nope")), /ARRHA_PRIVACY_CONTACT/);
  }
});

test("exactly the expected files are built, in under 30 KB", () => {
  const files = readdirSync(dist, { recursive: true })
    .filter((f) => statSync(join(dist, f)).isFile())
    .sort();
  assert.deepEqual(files, SHIPPED);
  const total = files.reduce((sum, f) => sum + statSync(join(dist, f)).size, 0);
  assert.ok(total < 30 * 1024, `${total} bytes`);
});

test("no script, font, tracker or other host anywhere", () => {
  for (const html of [index, privacy]) {
    assert.doesNotMatch(html, /<script|<iframe|<img|@import|url\(/i);
    assert.doesNotMatch(html, /(src|href|action)=["']?(https?:)?\/\//i);
  }
});

test("phone, accessibility and preview basics are present", () => {
  for (const html of [index, privacy]) {
    assert.match(html, /<html lang="en">/);
    assert.match(html, /name="viewport" content="[^"]*viewport-fit=cover/);
    assert.match(html, /env\(safe-area-inset-bottom\)/);
    assert.match(html, /<title>[^<]+<\/title>/);
    assert.match(html, /name="description"/);
  }
  assert.match(index, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(index, /property="og:title"/);
  assert.match(index, /rel="icon" href="favicon.svg"/);
});

test("the form posts to the waitlist service without a script", () => {
  assert.match(index, /<form method="post" action="\/api\/waitlist">/);
  assert.match(index, /<input[^>]*name="email"[^>]*type="email"[^>]*required/);
  assert.match(index, /maxlength="254"/);
  assert.match(index, /<input type="checkbox" name="consent" value="yes" required/);
  assert.match(textOf(index), /I agree to the privacy notice/);
  assert.match(index, /href="\/privacy\/">privacy notice<\/a>/);
  // The honeypot is off screen, out of the tab order and hidden from screen readers.
  assert.match(index, /class="hp" aria-hidden="true"[\s\S]*?name="website" tabindex="-1"/);
});

test("every redirect target of the service has a message on the page", async () => {
  // Kept in step with apps/waitlist: JOINED and errorLocation(code).
  assert.match(index, /id="joined"[^>]*>You’re on the list\./);
  for (const code of ["email", "consent", "rate", "invalid", "server"]) {
    assert.match(index, new RegExp(`id="error-${code}" class="note err" role="alert"`), code);
  }
  assert.match(index, /\.note:target \{\s*display: block;/);
  assert.match(index, /#joined:target ~ form \{\s*display: none;/);
});

test("the privacy notice says what is kept, why, where, how long and how to delete it", () => {
  const t = textOf(privacy);
  assert.ok(!privacy.includes("{{"), "no unfilled setting");
  assert.equal(privacy.split(`mailto:${CONTACT}`).length - 1, 3);
  assert.doesNotMatch(t, /unsubscribe/i);
  for (const must of [
    /your email address, the time you signed up, and which version of this notice you agreed to\. Nothing else/,
    /one notice when the Arrha testnet demo or product launches/,
    /never sell, rent or share/,
    /no cookies, trackers or analytics/,
    /our own server/,
    /launch notice, plus 12 months/,
    /KVKK/,
    /GDPR/,
    /Istanbul, Türkiye/,
  ]) {
    assert.match(t, must);
  }
});

test("the copy follows the project's wording rules", () => {
  for (const html of [index, privacy]) {
    assert.match(textOf(html), /© 2026 Arrha · Built on Stellar/);
    assert.doesNotMatch(html, /\b(earn|earns|earning|yield|yields|interest)\b/i);
    assert.doesNotMatch(html, /SDF|Stellar Development Foundation|powered by|partner|official/i);
  }
  assert.match(index, /<p class="slogan">Authorize now, capture later, in USDC\.<\/p>/);
  assert.doesNotMatch(textOf(index), /coming soon|Authorize, capture, release/i);
});

test("no em dash anywhere, in the built site or its sources", () => {
  const sources = readdirSync(here, { recursive: true }).filter(
    (f) =>
      !f.startsWith("node_modules") && !f.startsWith("dist") && /\.(html|svg|mjs|md|json)$/.test(f),
  );
  assert.ok(sources.length >= 6);
  for (const [name, text] of [
    ...SHIPPED.map((f) => [`dist/${f}`, read(f)]),
    ...sources.map((f) => [f, readFileSync(join(here, f), "utf8")]),
  ]) {
    assert.ok(!text.includes("\u2014"), `em dash in ${name}`);
  }
});
