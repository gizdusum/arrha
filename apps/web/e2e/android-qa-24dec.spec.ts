import { devices, expect, test, type Locator, type Page } from "@playwright/test";
import { hydrated } from "./helpers/hydrated";
import { approveHold, openApprovalSheet, settled } from "./helpers/wallet";

/**
 * What the Android test of 24 Dec 2026 found on the live site (docs/sealed-fixes.md). This build
 * is offline: "arrha.mock-lost" makes the next action lose its answer, and it lands that many ms
 * later, or never (lib/arrha/index.ts).
 */
test.use({
  viewport: { width: 412, height: 915 },
  userAgent: devices["Pixel 7"].userAgent,
  hasTouch: true,
  isMobile: true,
});

const TR = { url: "http://localhost", name: "arrha-lang", value: "tr" };

async function createRequest(page: Page, amount: string, expiry?: string): Promise<string> {
  await page.goto("/merchant");
  await page.getByLabel("Amount ($, test USDC)", { exact: true }).fill(amount);
  await page.getByLabel("Reference", { exact: true }).fill("Room 12");
  if (expiry) await page.getByRole("radio", { name: expiry }).check({ force: true });
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  await expect(page.getByTestId("share-link")).toHaveValue(/\/wallet\?hold=/);
  return page.getByTestId("share-link").inputValue();
}

async function openWallet(guest: Page, link = "/wallet") {
  await guest.goto(link);
  await guest.getByRole("button", { name: /demo wallet/ }).click();
  await expect(guest.getByTestId("balances")).toBeVisible();
}

const loseNextAnswer = (page: Page, lands: number | "never") =>
  page.evaluate((v) => {
    window.localStorage.setItem("arrha.mock-lost", String(v));
  }, lands);

/** The whole element is on screen and nothing lies over its middle. */
async function inSight(l: Locator) {
  await expect(l).toBeInViewport({ ratio: 1 });
  expect(
    await l.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return top !== null && (el.contains(top) || top.contains(el));
    }),
  ).toBe(true);
}

const WRONG = /Nothing (else )?moved/;

test.describe("an answer lost on the way", () => {
  test("an approval may have been sent; when it lands it is found by itself", async ({
    page,
    context,
  }) => {
    const link = await createRequest(page, "20");
    const guest = await context.newPage();
    await openWallet(guest, link);
    await loseNextAnswer(guest, 4000);
    const sheet = await approveHold(guest);
    await expect(sheet).toContainText("it may have been sent");
    await expect(sheet).not.toContainText(WRONG);
    await expect(sheet.getByRole("button", { name: "Checking the test network…" })).toBeDisabled();
    await expect(guest.getByTestId("wallet-receipt")).toContainText("$20");
    await expect(sheet).toBeHidden();
    await expect(guest.getByTestId("balances")).toContainText("$230");
  });

  test("an approval that never landed can be given again, once the chain rules it out", async ({
    page,
    context,
  }) => {
    const link = await createRequest(page, "20");
    const guest = await context.newPage();
    await guest.clock.install();
    await openWallet(guest, link);
    await loseNextAnswer(guest, "never");
    const sheet = await approveHold(guest);
    await expect(sheet.getByRole("button", { name: "Checking the test network…" })).toBeDisabled();
    await guest.clock.fastForward("01:50");
    await expect(sheet).toContainText("It did not go through");
    await sheet.getByRole("button", { name: "Try again", exact: true }).click();
    await expect(guest.getByTestId("wallet-receipt")).toContainText("$20");
    await expect(guest.getByTestId("balances")).toContainText("$230");
  });

  test("a send may have been sent; its receipt comes when it lands, and it is sent once", async ({
    page,
  }) => {
    await openWallet(page);
    await page.getByRole("button", { name: "Send USDC", exact: true }).click();
    const panel = page.getByTestId("send-panel");
    await page.getByTestId("send-demo-chip").click();
    await panel.getByLabel("Send amount ($, test USDC)", { exact: true }).fill("5");
    await loseNextAnswer(page, 4000);
    await panel.getByRole("button", { name: "Send", exact: true }).click();
    await expect(panel).toContainText("it may have been sent");
    await expect(panel).not.toContainText(WRONG);
    await expect(panel.getByRole("button", { name: "Checking the test network…" })).toBeDisabled();
    await expect(panel.getByTestId("receipt")).toContainText("$5");
    await expect(page.getByTestId("balances")).toContainText("$245");
  });

  test("a charge may have been sent; the desk shows it when it lands", async ({
    page,
    context,
  }) => {
    const link = await createRequest(page, "20");
    const guest = await context.newPage();
    await openWallet(guest, link);
    await approveHold(guest);
    await expect(guest.getByTestId("wallet-receipt")).toBeVisible();

    await page.bringToFront();
    const hold = page.getByTestId("merchant-hold").first();
    await hold.getByLabel("Amount to charge ($, test USDC)", { exact: true }).fill("5");
    await hold.getByRole("checkbox").uncheck();
    await hold.getByRole("button", { name: "Charge", exact: true }).click();
    await loseNextAnswer(page, 4000);
    await hold.getByRole("button", { name: "Charge $5", exact: true }).click();
    await expect(hold).toContainText("it may have been sent");
    await expect(hold).not.toContainText(WRONG);
    await expect(hold.getByRole("button", { name: "Checking the test network…" })).toBeDisabled();
    await expect(page.getByTestId("desk-receipt")).toContainText("$5");

    // The guest's "Nothing was sent" receipt goes with the first charge.
    await guest.bringToFront();
    await expect(guest.getByTestId("balances")).toContainText("$15");
    await expect(guest.getByTestId("wallet-receipt")).toHaveCount(0);
  });
});

for (const size of [
  { width: 412, height: 780 },
  { width: 375, height: 667 },
]) {
  test(`the sheet's error is in sight with its buttons at ${String(size.width)} px`, async ({
    page,
    context,
  }) => {
    const link = await createRequest(page, "20");
    const guest = await context.newPage();
    await guest.setViewportSize(size);
    await openWallet(guest, link);
    await context.addCookies([TR]);
    await guest.goto(`${link}&lang=tr`);
    await guest.getByRole("button", { name: "İncele ve onayla" }).click();
    const sheet = guest.getByTestId("approval-sheet");
    await settled(sheet);
    await loseNextAnswer(guest, "never");
    await sheet.locator(".gw-big-btn").click();
    await inSight(sheet.getByText(/işlem gönderilmiş olabilir/));
    await inSight(sheet.getByText(/kendiliğinden yeniden kontrol ediyor/));
    await inSight(sheet.locator(".gw-big-btn"));
  });
}

for (const size of [
  { width: 915, height: 412 },
  { width: 667, height: 375 },
]) {
  test(`on its side (${String(size.width)}x${String(size.height)}) the terms and Approve show together`, async ({
    page,
    context,
  }) => {
    const link = await createRequest(page, "20");
    const guest = await context.newPage();
    await openWallet(guest, link);
    await guest.setViewportSize(size);
    const sheet = await openApprovalSheet(guest);
    await inSight(sheet.locator(".gw-from-name"));
    await inSight(sheet.locator(".gw-amount-sheet"));
    await inSight(sheet.locator(".gw-terms > div").nth(0));
    await inSight(sheet.locator(".gw-terms > div").nth(1));
    await inSight(sheet.getByRole("button", { name: "Approve hold", exact: true }));
    await inSight(sheet.getByRole("button", { name: "Cancel", exact: true }));
  });
}

test.describe("Android's back closes the open dialog, not the page", () => {
  test("the site menu, also after it was closed by its button", async ({ page }) => {
    await page.goto("/safety");
    await page.goto("/how-it-works");
    await hydrated(page, "menu-button");
    const menu = page.getByTestId("menu-sheet");
    await page.getByTestId("menu-button").click();
    await expect(menu).toBeVisible();
    await page.goBack();
    await expect(menu).toBeHidden();
    await expect(page).toHaveURL(/\/how-it-works$/);

    // Closed by its own button: no dead step is left in the history.
    await page.getByTestId("menu-button").click();
    await menu.getByRole("button", { name: "Close" }).first().click();
    await expect(menu).toBeHidden();
    await expect
      .poll(() => page.evaluate(() => JSON.stringify(history.state)))
      .not.toMatch(/arrhaDialog/);
    await page.goBack();
    await expect(page).toHaveURL(/\/safety$/);
  });

  test("a link in the menu still opens its page, and one back returns", async ({ page }) => {
    await page.goto("/how-it-works");
    await hydrated(page, "menu-button");
    await page.getByTestId("menu-button").click();
    await page.getByTestId("menu-sheet").locator('a[href="/safety"]').first().click();
    await expect(page).toHaveURL(/\/safety$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/how-it-works$/);
    await expect(page.getByTestId("menu-sheet")).toBeHidden();
  });

  test("the approval sheet, More and the full-screen QR", async ({ page, context }) => {
    const link = await createRequest(page, "20");
    const url = page.url();
    await page.getByTestId("qr-enlarge").click();
    await expect(page.locator("dialog[open]")).toHaveCount(1);
    await page.goBack();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    expect(page.url()).toBe(url);

    const guest = await context.newPage();
    await openWallet(guest, link);
    const at = guest.url();
    const sheet = await openApprovalSheet(guest);
    await guest.goBack();
    await expect(sheet).toBeHidden();
    await guest.getByTestId("app-more").click();
    await expect(guest.locator("dialog[open]")).toHaveCount(1);
    await guest.goBack();
    await expect(guest.locator("dialog[open]")).toHaveCount(0);
    expect(guest.url()).toBe(at);
    await expect(guest.getByTestId("wallet-request")).toBeVisible();
  });

  test("back during an approval does nothing, twice, and the hold is made once", async ({
    page,
    context,
  }) => {
    const link = await createRequest(page, "20");
    const guest = await context.newPage();
    await openWallet(guest, link);
    const at = guest.url();
    await guest.evaluate(() => {
      window.localStorage.setItem("arrha.mock-latency", "3000");
    });
    const sheet = await approveHold(guest);
    await guest.evaluate(() => {
      history.back();
      setTimeout(() => {
        history.back();
      }, 500);
    });
    await guest.waitForTimeout(1200);
    await expect(sheet).toBeVisible();
    await expect(guest.getByTestId("wallet-receipt")).toContainText("$20");
    await expect(guest.getByTestId("balances")).toContainText("$230");
    expect(guest.url()).toBe(at);
  });
});

test("Send: an amount of 0 is a field error, and it goes once the amount changes", async ({
  page,
}) => {
  await openWallet(page);
  await page.getByRole("button", { name: "Send USDC", exact: true }).click();
  const panel = page.getByTestId("send-panel");
  await page.getByTestId("send-demo-chip").click();
  await panel.getByLabel("Send amount ($, test USDC)", { exact: true }).fill("0");
  await panel.getByRole("button", { name: "Send", exact: true }).click();
  const error = page.getByTestId("send-amount-error");
  await expect(error).toHaveText("Enter an amount above 0");
  await expect(panel).not.toContainText(/failed/i);
  await expect(panel.getByRole("button", { name: "Send", exact: true })).toBeEnabled();
  await panel.getByLabel("Send amount ($, test USDC)", { exact: true }).fill("5");
  await expect(error).toHaveCount(0);
});

test("a guest who comes back the day after still sees what was charged and what came back", async ({
  page,
  context,
}) => {
  const link = await createRequest(page, "200", "3 nights");
  const guest = await context.newPage();
  await openWallet(guest, link);
  await approveHold(guest);
  await expect(guest.getByTestId("wallet-receipt")).toBeVisible();
  await guest.goto("/safety");

  // Charged 20 hours after the approval, with the guest away.
  // (One clock for both pages.)
  const approvedAt = Date.now();
  await context.clock.setFixedTime(approvedAt + 20 * 3_600_000);
  await page.reload();
  const hold = page.getByTestId("merchant-hold").first();
  await hold.getByLabel("Amount to charge ($, test USDC)", { exact: true }).fill("140");
  await hold.getByRole("button", { name: "Charge", exact: true }).click();
  await hold.getByRole("button", { name: "Charge $140", exact: true }).click();
  await expect(page.getByTestId("outcome").first()).toContainText("$140");

  // Back 14 hours after the charge: the result is news to a guest who has not seen it.
  await context.clock.setFixedTime(approvedAt + 34 * 3_600_000);
  await guest.goto("/wallet");
  const result = guest.getByTestId("hold-result");
  await expect(result).toContainText("$140");
  await expect(result).toContainText("$60");
});

test("the steps' names break between words only", async ({ page, context }) => {
  const link = await createRequest(page, "20");
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto(link);
  await page.goto("/merchant");
  for (const name of await page.locator(".flow-steps-name").all()) {
    expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await expect(name).toHaveCSS("overflow-wrap", "normal");
  }
  expect(await page.locator(".flow-steps-name").count()).toBeGreaterThan(0);
  await context.close();
});

test("the way back from the settlement is 44 px to tap", async ({ page }) => {
  await page.goto("/merchant/settlement");
  const back = page.getByTestId("settlement-page").getByRole("link", { name: /Front desk/ });
  expect((await back.boundingBox())?.height).toBeGreaterThanOrEqual(44);
});

test("/developers: the tables fit a phone, with no text off to the side", async ({ page }) => {
  await page.goto("/developers");
  const tables = page.locator(".doc-table");
  expect(await tables.count()).toBeGreaterThan(0);
  for (const table of await tables.all())
    expect(await table.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
});
