/**
 * Warms every e2e server before the first test.
 *
 * The servers run `next dev`, which compiles a page or API route the first time it is asked for.
 * On a cold CI runner (2 vCPUs, three dev servers) one such compile can take longer than an
 * assertion's 5 s budget, so whichever test happened to be first on a route failed and then
 * passed on retry (fystack.spec.ts on `/api/fystack/wallet`, beta-gate.spec.ts on the gated
 * `/merchant`, and on 24 Dec on `/app`, which the door opens onto). Loading each route once here, in a real browser so the client chunks and the
 * API calls a page makes on mount are compiled too, keeps compile time out of every test.
 */
import { type Browser, type Page, chromium } from "@playwright/test";
import { BETA_PORT, BETA_TEST_CODE, FYSTACK_PORT, PORT } from "../playwright.config";

/** Generous: this is a first compile, not a check of the app. */
const WARM_TIMEOUT = 180_000;
const PAGES = ["/", "/beta", "/app", "/app/demo", "/merchant", "/wallet", "/design-system"];

async function visit(page: Page, origin: string, path: string) {
  const res = await page.goto(origin + path, { waitUntil: "load", timeout: WARM_TIMEOUT });
  if (!res || res.status() >= 500) {
    throw new Error(`warm-up: ${origin}${path} answered ${String(res?.status())}`);
  }
  // The desk and the wallet fetch their APIs on mount; let those compile too.
  await page.waitForLoadState("networkidle", { timeout: WARM_TIMEOUT });
}

/** The API routes are dynamic segments: one call compiles every action of a route. */
async function warmApis(page: Page, origin: string) {
  for (const [method, path] of [
    ["GET", "/api/beta/status"],
    ["GET", "/api/fystack/wallet"],
    ["POST", "/api/relay"],
  ] as const) {
    await page.request.fetch(origin + path, { method, data: {}, timeout: WARM_TIMEOUT });
  }
}

async function warm(browser: Browser, origin: string, unlockFirst: boolean) {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    if (unlockFirst) {
      // Gated server: without a pass the desk and wallet only redirect to /beta, so unlock
      // from the page itself (a same-origin call, as the form makes) before visiting them.
      await visit(page, origin, "/beta");
      const status = await page.evaluate(async (code) => {
        const res = await fetch("/api/beta/unlock", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ code }),
        });
        return res.status;
      }, BETA_TEST_CODE);
      if (status !== 200) throw new Error(`warm-up: beta unlock answered ${String(status)}`);
    }
    for (const path of PAGES) await visit(page, origin, path);
    await warmApis(page, origin);
  } finally {
    await context.close();
  }
}

export default async function globalSetup() {
  const browser = await chromium.launch();
  try {
    await Promise.all([
      warm(browser, `http://localhost:${String(PORT)}`, false),
      warm(browser, `http://localhost:${String(FYSTACK_PORT)}`, false),
      warm(browser, `http://localhost:${String(BETA_PORT)}`, true),
    ]);
  } finally {
    await browser.close();
  }
}
