import { expect, test, type Page } from "@playwright/test";

/**
 * The Content-Security-Policy the app sends itself (src/proxy.ts, src/lib/csp.ts; audit 3, F5):
 * scripts only from the site or with this response's nonce, never 'unsafe-inline', so injected
 * HTML cannot run a script (the merchant desk keeps its testnet demo key in sessionStorage).
 * Every inline script Next renders carries the nonce, the nonce is new on every request, and the
 * pages hydrate and run with no policy violation. (The e2e servers run `next dev`, whose policy
 * also allows 'unsafe-eval' and inline styles; src/lib/csp.test.ts checks the production one.)
 */

const PAGES = [
  "/",
  "/app",
  "/app/demo",
  "/merchant",
  "/wallet",
  "/how-it-works",
  "/ledger",
  "/beta",
];

const scriptSrc = (policy: string) =>
  policy
    .split(";")
    .map((d) => d.trim())
    .find((d) => d.startsWith("script-src "));

for (const route of [...PAGES, "/no-such-page"]) {
  test(`${route}: nonce CSP, and every inline script carries the nonce`, async ({ request }) => {
    const response = await request.get(route);
    expect(response.status()).toBeLessThan(500);
    const policy = response.headers()["content-security-policy"] ?? "";
    const src = scriptSrc(policy) ?? "";
    expect(src).not.toContain("'unsafe-inline'");
    const nonce = /'nonce-([A-Za-z0-9+/=]+)'/.exec(src)?.[1];
    expect(nonce, policy).toBeTruthy();

    const html = await response.text();
    const inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].filter(
      (m) => !/\ssrc=/.test(m[1] ?? "") && (m[2] ?? "").trim() !== "",
    );
    expect(inline.length).toBeGreaterThan(0);
    for (const m of inline) {
      expect(m[1], (m[2] ?? "").slice(0, 80)).toContain(`nonce="${nonce ?? ""}"`);
    }
    // No inline event handlers or javascript: URLs either (the policy would refuse them).
    expect(html).not.toMatch(/<[^>]+\son[a-z]+="/);
    expect(html).not.toMatch(/(href|src)="javascript:/i);

    const again = await request.get(route);
    expect(again.headers()["content-security-policy"]).not.toBe(policy);
  });
}

/** Collects every policy violation the page reports, from the first script on. */
async function watchViolations(page: Page): Promise<string[]> {
  const seen: string[] = [];
  page.on("console", (msg) => {
    if (/Content Security Policy|Content-Security-Policy/i.test(msg.text())) seen.push(msg.text());
  });
  await page.exposeFunction("__cspViolation", (s: string) => seen.push(s));
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => {
      (window as unknown as { __cspViolation: (s: string) => void }).__cspViolation(
        `${e.violatedDirective} ${e.blockedURI}`,
      );
    });
  });
  return seen;
}

for (const route of PAGES) {
  test(`${route} hydrates with no CSP violation`, async ({ page }) => {
    const violations = await watchViolations(page);
    await page.goto(route);
    // Hydrated: React has attached to the document.
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            Object.keys(document.body).some((k) => k.startsWith("__react")) ||
            [...document.querySelectorAll("body *")].some((el) =>
              Object.keys(el).some((k) => k.startsWith("__react")),
            ),
        ),
      )
      .toBe(true);
    await page.waitForLoadState("networkidle");
    expect(violations).toEqual([]);
  });
}

test("an injected inline script does not run", async ({ page }) => {
  const violations = await watchViolations(page);
  await page.goto("/merchant");
  await page.waitForLoadState("networkidle");
  const ran = await page.evaluate(async () => {
    const w = window as unknown as { __injected?: boolean };
    const host = document.createElement("div");
    // As an HTML injection would: markup parsed into the page, with a script and a handler.
    host.innerHTML = '<img src="x:" onerror="window.__injected = true">';
    document.body.append(host);
    const s = document.createElement("script");
    s.textContent = "window.__injected = true";
    document.body.append(s);
    await new Promise((r) => setTimeout(r, 300));
    return w.__injected === true;
  });
  expect(ran).toBe(false);
  expect(violations.length).toBeGreaterThan(0);
});
