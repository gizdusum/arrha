import { readdirSync } from "node:fs";
import { relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

/**
 * The site's Content-Security-Policy (deploy/app/nginx-arrha-app.conf, `style-src 'self'`)
 * refuses every style attribute in the HTML. A page that renders one looks right in development
 * and breaks in the release: on staging the landing story once showed every beat's line at once
 * (19 Dec). So no page may render a style attribute; anything that moves writes its values
 * through the CSSOM after load, which the policy allows.
 *
 * The routes come from the app folder itself, so a new page is checked without being listed.
 */

const APP = fileURLToPath(new URL("../src/app", import.meta.url));

/** Every static route: each page.tsx, its route groups "(...)" dropped. */
function routes(): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = `${dir}${sep}${entry.name}`;
      if (entry.isDirectory()) walk(path);
      else if (entry.name === "page.tsx") {
        const parts = relative(APP, dir)
          .split(sep)
          .filter((p) => p && !/^\(.*\)$/.test(p));
        // Dynamic segments need real values; none exist today, and this fails if one appears.
        expect(parts.some((p) => p.startsWith("["))).toBe(false);
        found.push(`/${parts.join("/")}`);
      }
    }
  };
  walk(APP);
  return found.sort();
}

const ROUTES = [...routes(), "/no-such-page"];

test("the route list covers the landing and the public pages", () => {
  for (const r of ["/", "/how-it-works", "/safety", "/ledger", "/developers", "/beta"]) {
    expect(ROUTES).toContain(r);
  }
});

for (const route of ROUTES) {
  test(`${route} renders no style attribute (CSP style-src 'self')`, async ({ request }) => {
    const response = await request.get(route);
    expect(response.status()).toBeLessThan(500);
    const html = await response.text();
    const found = [...html.matchAll(/<([a-zA-Z][\w-]*)[^>]*?\sstyle="([^"]*)"/g)].map(
      (m) => `<${m[1] ?? ""} style="${(m[2] ?? "").slice(0, 60)}">`,
    );
    expect(found, `style attributes on ${route}`).toEqual([]);
  });
}
