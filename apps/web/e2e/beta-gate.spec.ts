import type { APIRequestContext } from "@playwright/test";
import { clientHeaders, expect, test } from "./helpers/client";
import {
  BETA_TEST_ADMIN_SECRET,
  BETA_TEST_CODE,
  BETA_TEST_CODE_B,
  BETA_TEST_LABELS,
} from "../playwright.config";
import { holdScripts } from "./helpers/slow-scripts";

type UsageRow = Record<string, number | string | null> & { label: string };

/** The owner's usage read, one label's row (zeros if the label has none yet). */
async function usageOf(request: APIRequestContext, label: string): Promise<Record<string, number>> {
  const res = await request.post("/api/beta/usage", {
    headers: { authorization: `Bearer ${BETA_TEST_ADMIN_SECRET}` },
  });
  expect(res.status()).toBe(200);
  const body = (await res.json()) as { recorded: boolean; labels: UsageRow[] };
  expect(body.recorded).toBe(true);
  const row = body.labels.find((r) => r.label === label);
  const out: Record<string, number> = {};
  for (const k of [
    "unlocks",
    "handoffs",
    "desks",
    "requests",
    "wallets",
    "approvals",
    "captures",
    "releases",
  ]) {
    out[k] = typeof row?.[k] === "number" ? row[k] : 0;
  }
  return out;
}

/**
 * The beta gate, on a server started with ARRHA_BETA_GATE=on (playwright.config.ts). The
 * other specs run against an ungated server: the local demo is not gated.
 */

test("locked: the landing is open, the desk and wallet redirect to /beta, APIs answer 401", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  await page.goto("/merchant");
  await expect(page).toHaveURL(/\/beta\?next=%2Fmerchant$/);
  // The door (design v4).
  await expect(page.getByRole("heading", { name: "Enter the beta." })).toBeVisible();

  // The beta home is inside too, gated like the desk.
  await page.goto("/app");
  await expect(page).toHaveURL(/\/beta\?next=%2Fapp$/);

  await page.goto("/wallet?hold=abc");
  await expect(page).toHaveURL(/\/beta\?next=%2Fwallet%3Fhold%3Dabc$/);

  // Server-side: the redirect comes from the server, not from page scripts.
  const raw = await request.get("/merchant", { maxRedirects: 0 });
  expect(raw.status()).toBe(307);
  expect(raw.headers().location).toContain("/beta?next=%2Fmerchant");

  for (const path of ["/api/relay", "/api/faucet"]) {
    const res = await request.post(path, { data: {} });
    expect(res.status(), path).toBe(401);
    expect(await res.json()).toMatchObject({ success: false, reason: "BETA_LOCKED" });
  }
  expect(await (await request.get("/api/beta/status")).json()).toEqual({
    gate: true,
    unlocked: false,
    guest: false,
  });
  // Static files and the not-found page are not gated.
  expect((await request.get("/icon.svg")).status()).toBe(200);
  expect((await request.get("/no-such-page", { maxRedirects: 0 })).status()).toBe(404);
});

test("the Fystack webhook and the waitlist are never gated", async ({ request }) => {
  for (const path of ["/api/fystack/webhook", "/api/waitlist"]) {
    const res = await request.post(path, { data: {}, maxRedirects: 0 });
    // Not 401 and not a redirect to /beta: whatever the route (or nginx) itself answers.
    expect(res.status(), path).not.toBe(401);
    expect(res.status(), path).not.toBe(307);
    expect(res.headers().location, path).toBeUndefined();
  }
});

test("the public pages and their read-only chain reads are open with the gate on", async ({
  request,
}) => {
  for (const path of [
    "/how-it-works",
    "/safety",
    "/ledger",
    "/developers",
    "/brand",
    "/roadmap",
    "/privacy",
    "/terms",
  ]) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status(), path).toBe(200);
  }
  // Public reads answer (live or failing soft), never 401; other names under /api/chain do not.
  const ledger = await request.get("/api/chain/contracts", { maxRedirects: 0, timeout: 30_000 });
  expect(ledger.status()).toBe(200);
  expect(await ledger.json()).toHaveProperty("ok");
  expect((await request.get("/api/chain/other", { maxRedirects: 0 })).status()).toBe(401);
});

test("another site cannot sign a visitor out or try codes", async ({ request }) => {
  const crossSite = { origin: "https://evil.example", "sec-fetch-site": "cross-site" };
  for (const action of ["lock", "unlock"]) {
    const res = await request.post(`/api/beta/${action}`, { data: {}, headers: crossSite });
    expect(res.status(), action).toBe(403);
  }
});

test("a wrong code is refused; the right one unlocks and returns to next", async ({ page }) => {
  await page.goto("/merchant");
  const code = page.getByLabel("Beta code", { exact: true });
  // Unlock is enabled once React has hydrated the form; a value typed before that is reset.
  await expect(page.getByRole("button", { name: "Unlock", exact: true })).toBeEnabled();
  // Not code-shaped: said in the page, nothing sent.
  await code.fill("not-the-code");
  await page.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(page.getByTestId("action-error")).toContainText("Codes look like ARRHA-XXXXXX");
  // Code-shaped but wrong: the server refuses it.
  await code.fill("ARRHA-ZZZZZZ");
  await page.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(page.getByTestId("action-error")).toHaveText(
    "That code did not work. Check it and try again.",
  );
  await expect(code).toBeFocused();
  await expect(page).toHaveURL(/\/beta/);

  // The format is shown; typed loosely (lower case, no hyphen, spaces) it still works.
  await expect(code).toHaveAttribute("placeholder", "ARRHA-XXXXXX");
  await code.fill(`  ${BETA_TEST_CODE.toLowerCase().replace("-", " ")} `);
  await page.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(page).toHaveURL(/\/merchant$/);
  await expect(page.getByRole("heading", { name: "Front desk", exact: true })).toBeVisible();

  const cookie = (await page.context().cookies()).find((c) => c.name === "arrha_beta");
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.secure).toBe(true);
  expect(cookie?.sameSite).toBe("Lax");
  expect(cookie?.value.toUpperCase()).not.toContain(BETA_TEST_CODE.slice(6));

  // The APIs now let the request through to the relay (which refuses the empty body itself).
  const res = await page.request.post("/api/faucet", { data: {} });
  expect(res.status()).not.toBe(401);

  // Lock clears it.
  await page.request.post("/api/beta/lock");
  await page.goto("/merchant");
  await expect(page).toHaveURL(/\/beta\?next=%2Fmerchant$/);
});

test("a guest link from an unlocked desk opens on another device without a code", async ({
  page,
  browser,
}) => {
  await page.goto("/beta?next=%2Fmerchant");
  await expect(page.getByRole("button", { name: "Unlock", exact: true })).toBeEnabled();
  await page.getByLabel("Beta code", { exact: true }).fill(BETA_TEST_CODE);
  await page.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(page).toHaveURL(/\/merchant$/);
  await page.getByLabel("Amount ($, test USDC)", { exact: true }).fill("120");
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  await expect(page.getByTestId("share-link")).toHaveValue(/\/wallet\?hold=[^&]+&p=g1\./);
  const link = await page.getByTestId("share-link").inputValue();

  // The guest's phone: no cookie, no code. (The offline demo keeps requests in the desk's
  // browser, so the request itself does not show there; the gate is what is checked.)
  const phone = await browser.newContext({
    extraHTTPHeaders: clientHeaders(test.info(), "phone"),
  });
  const guest = await phone.newPage();
  await guest.goto(link);
  await expect(guest).toHaveURL(/\/wallet\?hold=/);
  await expect(guest.getByRole("heading", { name: "Your wallet", exact: true })).toBeVisible();
  const pass = (await phone.cookies()).find((c) => c.name === "arrha_beta");
  expect(pass?.value).toMatch(/^v1\.g\./);
  // A guest pass only: the nav shows the wallet, not Home or Desk, which would bounce to the
  // code door (beta UX phase 1).
  const nav = guest.getByRole("navigation", { name: "Beta app" });
  await expect(nav.getByRole("link", { name: "Guest wallet" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Overview" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Front desk" })).toHaveCount(0);
  // The unlocked desk still sees all three.
  const deskNav = page.getByRole("navigation", { name: "Beta app" });
  await expect(deskNav.getByRole("link", { name: "Front desk" })).toBeVisible();
  // The guest cookie opens the wallet's APIs, not the desk.
  expect((await guest.request.post("/api/relay", { data: {} })).status()).not.toBe(401);
  await guest.goto("/merchant");
  await expect(guest).toHaveURL(/\/beta\?next=%2Fmerchant$/);

  // The guest cookie is bound to that request: another request's link without its own pass
  // goes to the code page.
  await guest.goto("/wallet?hold=someotherid");
  await expect(guest).toHaveURL(/\/beta\?next=%2Fwallet%3Fhold%3Dsomeotherid$/);
  // Nor through a link naming two requests (the backend would read only one of them).
  const own = new URL(link).searchParams.get("hold") ?? "";
  await guest.goto(`/wallet?hold=${own}&hold=someotherid`);
  await expect(guest).toHaveURL(/\/beta\?next=/);
  // And the link's guests share a small faucet budget (the relay call above used the relay's).
  for (let i = 0; i < 2; i++) {
    const res = await guest.request.post("/api/faucet", { data: {} });
    expect(res.status()).not.toBe(401);
    expect(res.status()).not.toBe(429);
  }
  const spent = await guest.request.post("/api/faucet", { data: {} });
  expect(spent.status()).toBe(429);
  expect(await spent.json()).toMatchObject({ reason: "BETA_GUEST_BUDGET" });

  // The link pass is bound to its request: on another request id it opens nothing.
  const other = await browser.newContext({
    extraHTTPHeaders: clientHeaders(test.info(), "other"),
  });
  const stranger = await other.newPage();
  const p = new URL(link).searchParams.get("p") ?? "";
  await stranger.goto(`/wallet?hold=someotherid&p=${encodeURIComponent(p)}`);
  await expect(stranger).toHaveURL(/\/beta\?next=%2Fwallet%3Fhold%3Dsomeotherid$/);
  await phone.close();
  await other.close();
});

test("the door: the code never reaches the address bar; it opens the beta home, and leaving locks again", async ({
  page,
}) => {
  const urls: string[] = [];
  page.on("framenavigated", (f) => {
    if (f === page.mainFrame()) urls.push(f.url());
  });
  await page.goto("/beta");
  await expect(page.getByRole("button", { name: "Unlock", exact: true })).toBeEnabled();
  const field = page.getByLabel("Beta code", { exact: true });
  // The six slots show what is typed; the prefix is furniture.
  await field.fill(BETA_TEST_CODE.slice(6));
  await expect(page.locator(".door-slots")).toHaveText(BETA_TEST_CODE.slice(6).split("").join(""));
  // Record where focus goes while the door opens (the page then leaves, so keep it in the tab).
  await page.evaluate(() => {
    document.addEventListener("focusin", (e) => {
      const t = e.target as HTMLElement;
      sessionStorage.setItem(
        "door-focus",
        `${sessionStorage.getItem("door-focus") ?? ""}|${t.className}`,
      );
    });
  });
  await page.getByRole("button", { name: "Unlock", exact: true }).click();
  // No next: the door opens onto the beta home.
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByTestId("beta-home")).toBeVisible();
  for (const u of urls) expect(u.toUpperCase()).not.toContain(BETA_TEST_CODE.slice(6));
  // While it opened, focus moved to the answer, never to the page.
  expect(await page.evaluate(() => sessionStorage.getItem("door-focus"))).toContain("door-ok");

  // Inside, the shell offers the way out; it ends the pass, forgets this tab's demo desk key
  // (and any copy an older build left in localStorage) and returns to the site.
  await page.evaluate(() => {
    sessionStorage.setItem("arrha.demo-merchant-key.v1", "test-desk-key");
    localStorage.setItem("arrha.demo-merchant-key.v1", "test-desk-key");
  });
  const leave = page.getByRole("button", { name: "Leave the beta" });
  await expect(leave).toBeVisible();
  await leave.click();
  await expect(page).toHaveURL(/\/$/);
  expect(
    await page.evaluate(() => [
      sessionStorage.getItem("arrha.demo-merchant-key.v1"),
      localStorage.getItem("arrha.demo-merchant-key.v1"),
    ]),
  ).toEqual([null, null]);
  await page.goto("/app");
  await expect(page).toHaveURL(/\/beta\?next=%2Fapp$/);
});

test("a code typed before the page's scripts arrive is kept and opens the door", async ({
  page,
}) => {
  const release = await holdScripts(page);
  await page.goto("/beta", { waitUntil: "commit" });
  await page.locator("#door-code").fill(BETA_TEST_CODE);
  release();
  await page.locator(".door-submit").click();
  await expect(page).toHaveURL(/\/app$/);
});

test("the door answers a wrong code calmly and keeps the field", async ({ page }) => {
  await page.goto("/beta");
  await expect(page.getByRole("button", { name: "Unlock", exact: true })).toBeEnabled();
  const field = page.getByLabel("Beta code", { exact: true });
  await field.fill("ARRHA-ZZZZZZ");
  await page.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(page.getByTestId("action-error")).toHaveText(
    "That code did not work. Check it and try again.",
  );
  await expect(page.locator(".door-keyway")).toHaveAttribute("data-invalid", "");
  await expect(field).toBeFocused();
  await expect(page).toHaveURL(/\/beta$/);
});

test("two labelled codes each unlock, and usage counts move under the right label only", async ({
  page,
  request,
  browser,
}) => {
  const a0 = await usageOf(request, BETA_TEST_LABELS.a);
  const b0 = await usageOf(request, BETA_TEST_LABELS.b);

  // Holder B unlocks with its own code and makes one request link (asked for twice).
  await page.goto("/beta?next=%2Fmerchant");
  await expect(page.getByRole("button", { name: "Unlock", exact: true })).toBeEnabled();
  await page.getByLabel("Beta code", { exact: true }).fill(BETA_TEST_CODE_B);
  await page.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(page).toHaveURL(/\/merchant$/);
  const expiresAt = new Date(Date.now() + 3600_000).toISOString();
  // New per run: the usage file outlives the server, and a request is counted only once.
  const requestId = `e2eusage${Date.now().toString(36)}`;
  for (let i = 0; i < 2; i++) {
    const res = await page.request.post("/api/beta/guest-pass", {
      data: { requestId, expiresAt },
    });
    expect(res.status()).toBe(200);
  }
  // A desk set up (the testnet desk reports it after its trustline lands).
  expect((await page.request.post("/api/beta/event", { data: { event: "desk" } })).status()).toBe(
    200,
  );
  expect(
    (await page.request.post("/api/beta/event", { data: { event: "capture" } })).status(),
  ).toBe(400);

  const b1 = await usageOf(request, BETA_TEST_LABELS.b);
  expect(b1.unlocks).toBe((b0.unlocks ?? 0) + 1);
  expect(b1.requests).toBe((b0.requests ?? 0) + 1);
  expect(b1.desks).toBe((b0.desks ?? 0) + 1);
  // (Holder A's counts are not compared here: other tests in this file unlock with A's code
  // at the same time. Only this test uses B's code, so B's counts are exact.)

  // Without a pass nothing is counted, and the usage read needs the admin secret, not a code.
  const stranger = await browser.newContext({
    extraHTTPHeaders: clientHeaders(test.info(), "stranger"),
  });
  expect(
    (await stranger.request.post("/api/beta/event", { data: { event: "desk" } })).status(),
  ).toBe(401);
  expect((await stranger.request.post("/api/beta/usage")).status()).toBe(401);
  expect(
    (
      await stranger.request.post("/api/beta/usage", {
        headers: { authorization: `Bearer ${BETA_TEST_CODE}` },
      })
    ).status(),
  ).toBe(401);
  // A beta pass does not open it either.
  expect((await page.request.post("/api/beta/usage")).status()).toBe(401);
  await stranger.close();

  // Holder A's code still works next to B's.
  await page.request.post("/api/beta/lock");
  const unlock = await page.request.post("/api/beta/unlock", { data: { code: BETA_TEST_CODE } });
  expect(unlock.status()).toBe(200);
  expect((await usageOf(request, BETA_TEST_LABELS.a)).unlocks).toBeGreaterThan(a0.unlocks ?? 0);
  expect((await usageOf(request, BETA_TEST_LABELS.b)).unlocks).toBe(b1.unlocks);

  // The owner's page: nothing until the admin secret is entered, then the table.
  await page.goto("/beta/usage");
  await expect(page.getByTestId("usage-table")).toHaveCount(0);
  await page.getByLabel("Admin secret").fill(BETA_TEST_ADMIN_SECRET);
  await page.getByRole("button", { name: "Read", exact: true }).click();
  await expect(
    page.getByTestId("usage-table").getByRole("rowheader", { name: BETA_TEST_LABELS.b }),
  ).toBeVisible();
});

test("the /app phone QR hands the unlock to another device, then leaves the address bar", async ({
  page,
  browser,
  request,
}) => {
  await page.goto("/beta?next=%2Fapp");
  await expect(page.getByRole("button", { name: "Unlock", exact: true })).toBeEnabled();
  await page.getByLabel("Beta code", { exact: true }).fill(BETA_TEST_CODE);
  await page.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/);
  const qr = page.getByTestId("guest-qr");
  await expect(qr).toHaveAttribute("data-url", /\/wallet\?handoff=h1\./);
  await expect(qr.locator("img")).toHaveAttribute("src", /^data:image\/png/);
  const url = (await qr.getAttribute("data-url")) ?? "";
  expect(url).not.toContain(BETA_TEST_CODE);
  // The same visitor's own QR on the door, once unlocked ("Continue on your phone").
  await page.goto("/beta");
  await expect(page.getByTestId("phone-qr")).toHaveAttribute("data-url", /\/wallet\?handoff=h1\./);
  await expect(page.getByTestId("phone-qr")).toContainText("Continue on your phone");
  // And on the desk, folded away until opened.
  await page.goto("/merchant");
  const more = page.getByTestId("phone-qr-more");
  await expect(more.getByTestId("phone-qr")).toHaveCount(0);
  const fold = await more.getByText("Continue on your phone").boundingBox();
  expect(fold?.height ?? 0, "a full tap target on a phone").toBeGreaterThanOrEqual(44);
  await more.getByText("Continue on your phone").click();
  await expect(more.getByTestId("phone-qr")).toHaveAttribute("data-url", /\/wallet\?handoff=h1\./);
  const before = await usageOf(request, BETA_TEST_LABELS.a);

  // The phone: no cookie, no code. It lands on the wallet with the token gone from the URL.
  const phone = await browser.newContext({
    extraHTTPHeaders: clientHeaders(test.info(), "phone"),
  });
  const guest = await phone.newPage();
  await guest.goto(url);
  await expect(guest).toHaveURL(/\/wallet$/);
  await expect(guest.getByRole("heading", { name: "Your wallet", exact: true })).toBeVisible();
  const pass = (await phone.cookies()).find((c) => c.name === "arrha_beta");
  expect(pass?.value).toMatch(/^v1\.f\./);
  // A full pass under the same code: the phone is unlocked like the desktop.
  await guest.goto("/merchant");
  await expect(guest).toHaveURL(/\/merchant$/);
  expect((await usageOf(request, BETA_TEST_LABELS.a)).handoffs).toBeGreaterThan(
    before.handoffs ?? 0,
  );

  // A tampered token opens nothing, and does not stay in the address either.
  const other = await browser.newContext({
    extraHTTPHeaders: clientHeaders(test.info(), "other"),
  });
  const stranger = await other.newPage();
  const token = new URL(url).searchParams.get("handoff") ?? "";
  const bad = token.slice(0, -2) + (token.endsWith("AA") ? "BB" : "AA");
  await stranger.goto(`/wallet?handoff=${encodeURIComponent(bad)}`);
  await expect(stranger).toHaveURL(/\/beta\?next=%2Fwallet$/);
  // Minting needs an unlocked visitor.
  expect((await stranger.request.post("/api/beta/handoff")).status()).toBe(401);
  await phone.close();
  await other.close();
});

test("locked, the public top bar keeps everything inside itself at every width", async ({
  page,
}) => {
  const spare = () =>
    page.locator(".topbar-inner").evaluate((el) => {
      const edge = el.getBoundingClientRect().right - parseFloat(getComputedStyle(el).paddingRight);
      const rights = [...el.children].map((c) => c.getBoundingClientRect().right);
      return Math.round(edge - Math.max(...rights));
    });
  for (const path of ["/privacy", "/privacy?lang=tr"]) {
    await page.goto(path);
    for (const wide of [false, true]) {
      if (wide) {
        // Linux and some Android phones draw wider letters; these two have the same widths.
        await page.evaluate(() => {
          const sheet = new CSSStyleSheet();
          sheet.replaceSync('* { font-family: Verdana, "DejaVu Sans" !important }');
          document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
        });
      }
      for (const width of [320, 360, 390, 721, 1024, 1081, 1181, 1280, 1440, 1920]) {
        await page.setViewportSize({ width, height: 800 });
        await expect
          .poll(spare, { message: `${path} at ${width}, ${wide ? "wide" : "own"} font` })
          .toBeGreaterThanOrEqual(0);
      }
    }
  }
});
