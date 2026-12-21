import { devices, expect, test, type Locator, type Page } from "@playwright/test";

/**
 * Android Chrome at 412 x 915 (beta UX phase 1: iPhone and Android alike). Phone handling in the
 * app is by width, never by user agent, so an Android phone gets the same phone layout as an
 * iPhone: no QR of the phone itself, the sticky Approve bar, the guest button on the share card.
 */
const ANDROID_UA = devices["Pixel 7"].userAgent;
test.use({
  viewport: { width: 412, height: 915 },
  userAgent: ANDROID_UA,
  hasTouch: true,
  isMobile: true,
});

/** What Chrome leaves visible on a 915 px Android phone: the address bar and the gesture bar. */
const CHROME_VISIBLE = 780;

async function box(l: Locator) {
  const b = await l.boundingBox();
  if (!b) throw new Error("not rendered");
  return { top: b.y, bottom: b.y + b.height };
}

async function createRequest(page: Page): Promise<string> {
  await page.goto("/merchant");
  await page.getByLabel("Amount ($, test USDC)", { exact: true }).fill("200");
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  await expect(page.getByTestId("share-link")).toHaveValue(/\/wallet\?/);
  return page.getByTestId("share-link").inputValue();
}

test("the beta home on Android: no QR of the phone itself, one direct wallet button", async ({
  page,
}) => {
  await page.goto("/app");
  await expect(page.getByTestId("guest-qr")).toBeHidden();
  await expect(page.getByTestId("guest-direct")).toBeVisible();
});

test("the share card on Android offers the guest on this device", async ({ page }) => {
  await createRequest(page);
  await expect(page.getByTestId("open-as-guest")).toBeVisible();
  await expect(page.getByTestId("share-done-note")).toContainText("Show QR");
});

test.describe("with Chrome's address bar and the gesture bar shown", () => {
  test.use({ viewport: { width: 412, height: CHROME_VISIBLE } });

  test("Review sticks to the bottom of what is visible, above the gesture bar", async ({
    page,
    context,
  }) => {
    const link = await createRequest(page);
    const guest = await context.newPage();
    await guest.goto(link);
    await guest.getByRole("button", { name: /demo wallet/ }).click();
    const sheet = guest.getByTestId("wallet-request").first();
    const bar = sheet.getByTestId("sheet-action-bar");
    await expect(bar).toHaveCSS("position", "sticky");
    const review = await box(
      sheet.getByRole("button", { name: "Review and approve", exact: true }),
    );
    expect(review.bottom).toBeLessThanOrEqual(CHROME_VISIBLE);
    expect((await box(sheet.locator(".gw-ask-amount"))).bottom).toBeLessThan(review.top);
  });
});

test.describe("with the on-screen keyboard open", () => {
  // Roughly what is left above Gboard on a 915 px phone.
  test.use({ viewport: { width: 412, height: 480 } });

  test("the request amount stays in view while typing", async ({ page }) => {
    await page.goto("/merchant");
    const amount = page.getByLabel("Amount ($, test USDC)", { exact: true });
    await amount.tap();
    await page.keyboard.type("5");
    const a = await box(amount);
    expect(a.top).toBeGreaterThanOrEqual(0);
    expect(a.bottom).toBeLessThanOrEqual(480);
  });
});
