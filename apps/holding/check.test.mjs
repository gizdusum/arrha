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

const SHIPPED = ["favicon.svg", "index.html", "privacy/index.html", "river.js"];
const read = (f) => readFileSync(join(dist, f), "utf8");
const index = read("index.html");
const privacy = read("privacy/index.html");
const river = read("river.js");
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

test("exactly the expected files are built, in under 34 KB", () => {
  const files = readdirSync(dist, { recursive: true })
    .filter((f) => statSync(join(dist, f)).isFile())
    .sort();
  assert.deepEqual(files, SHIPPED);
  const total = files.reduce((sum, f) => sum + statSync(join(dist, f)).size, 0);
  assert.ok(total < 34 * 1024, `${total} bytes`);
});

test("the only script is /river.js, from the site itself, loaded deferred", () => {
  // CSP `script-src 'self'`: no inline script, no inline handlers, no javascript: URLs.
  assert.deepEqual(index.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi), [
    '<script src="/river.js" defer></script>',
  ]);
  assert.doesNotMatch(privacy, /<script/i);
  for (const html of [index, privacy]) {
    assert.doesNotMatch(html, /\son[a-z]+\s*=/i);
    assert.doesNotMatch(html, /javascript:/i);
  }
});

test("nothing is loaded from or sent to another host", () => {
  for (const html of [index, privacy]) {
    assert.doesNotMatch(html, /<iframe|<img|<object|<embed|@import|url\(/i);
    assert.doesNotMatch(html, /(src|href|action)=["']?(https?:)?\/\//i);
  }
  assert.doesNotMatch(river, /https?:|\/\/[a-z0-9-]+\.|wss?:/i);
  // The script never sends anything and never takes over the form.
  assert.doesNotMatch(
    river,
    /\bfetch\b|XMLHttpRequest|sendBeacon|WebSocket|EventSource|import\(|\.submit\(|preventDefault|innerHTML|\beval\b|new Function/,
  );
});

test("motion is an enhancement: reduced motion stops it, and the river stays cheap", () => {
  const block = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n {6}\}/.exec(index);
  assert.ok(block, "reduced-motion block in the page CSS");
  for (const sel of [".mark span", ".slogan span", ".join", "footer", ".hero"]) {
    assert.ok(block[1].includes(sel), `reduced motion covers ${sel}`);
  }
  assert.match(block[1], /animation: none;/);
  assert.match(river, /matchMedia\("\(prefers-reduced-motion: reduce\)"\)/);
  assert.match(river, /aria-hidden", "true"/);
  assert.match(river, /visibilitychange/);
  assert.match(river, /Math\.min\(window\.devicePixelRatio \|\| 1, MAX_DPR\)/);
  assert.match(river, /const MAX_DPR = 2;/);
  assert.match(river, /^\(function \(\) \{\n {2}"use strict";/m);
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
  assert.match(index, /rel="icon" href="\/favicon.svg"/);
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
  assert.match(index, /id="joined"[^>]*>\s*You’re on the list\./);
  for (const code of ["email", "consent", "rate", "invalid", "server"]) {
    assert.match(index, new RegExp(`id="error-${code}" class="note err" role="alert"`), code);
  }
  assert.match(index, /\.note:target \{\s*display: block;/);
  // Without script a sign-up hides the form, as before; river.js shows the done state instead.
  assert.match(index, /html:not\(\.js\) #joined:target ~ form \{\s*display: none;/);
  // A redirect target skips the intro: the messages precede the form so `~` reaches it.
  assert.match(
    index,
    /\.note:target ~ form \{\s*opacity: 1;\s*transform: none;\s*animation: none;/,
  );
  assert.ok(
    index.indexOf('id="error-server"') < index.indexOf("<form "),
    "messages before the form",
  );
  assert.match(river, /get\("joined"\) === "1"/);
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
  const slogan = /<p class="slogan">([\s\S]*?)<\/p>/.exec(index);
  assert.equal(slogan && textOf(slogan[1]).trim(), "Authorize now, capture later, in USDC.");
  // Brand: solid wordmark with an amber dot, no gradient text.
  assert.match(index, /<h1 class="mark" aria-label="Arrha">/);
  assert.match(index, /<span class="dot" aria-hidden="true">\.<\/span>/);
  assert.doesNotMatch(index + privacy, /background-clip: text/);
  assert.doesNotMatch(textOf(index), /coming soon|Authorize, capture, release/i);
});

test("no em dash anywhere, in the built site or its sources", () => {
  const sources = readdirSync(here, { recursive: true }).filter(
    (f) =>
      !f.startsWith("node_modules") &&
      !f.startsWith("dist") &&
      /\.(html|svg|js|mjs|md|json)$/.test(f),
  );
  assert.ok(sources.includes(join("src", "river.js")), "scans the script source");
  assert.ok(sources.length >= 7);
  for (const [name, text] of [
    ...SHIPPED.map((f) => [`dist/${f}`, read(f)]),
    ...sources.map((f) => [f, readFileSync(join(here, f), "utf8")]),
  ]) {
    assert.ok(!text.includes("\u2014"), `em dash in ${name}`);
  }
});
