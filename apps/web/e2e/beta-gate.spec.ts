import { clientHeaders, expect, test } from "./helpers/client";
import { BETA_TEST_CODE } from "../playwright.config";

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
  await page.getByLabel("Amount (USDC)", { exact: true }).fill("120");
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

  // Inside, the shell offers the way out; it ends the pass and returns to the site.
  const leave = page.getByRole("button", { name: "Leave the beta" });
  await expect(leave).toBeVisible();
  await leave.click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/app");
  await expect(page).toHaveURL(/\/beta\?next=%2Fapp$/);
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
