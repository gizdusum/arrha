import { devices, expect, test, type Page } from "@playwright/test";
import { openApprovalSheet } from "./helpers/wallet";

/** The UI defects that were left after the phone tests of 24 Dec 2026 (docs/sealed-fixes.md). */
test.use({
  viewport: { width: 402, height: 740 },
  userAgent: devices["iPhone 15"].userAgent,
  hasTouch: true,
  isMobile: true,
});

/** Wider letters and taller lines: fonts differ between systems. */
const widerText = (page: Page) =>
  page.evaluate(() => {
    const wide = new CSSStyleSheet();
    wide.replaceSync(
      "body * { letter-spacing: 0.04em !important; } :is(p, dt, dd, button) { line-height: 1.65 !important; }",
    );
    document.adoptedStyleSheets.push(wide);
  });

/** The guided demo up to the desk's charge screen, with $200 held. */
async function demoCharge(page: Page) {
  await page.goto("/app/demo?lang=en");
  await page.getByRole("button", { name: "Start at the front desk", exact: true }).click();
  await page.getByRole("button", { name: "Ask to hold $200", exact: true }).click();
  await page.getByTestId("switch-to-guest").click();
  await page.getByRole("button", { name: /demo wallet/ }).click();
  const sheet = await openApprovalSheet(page);
  await sheet.getByRole("button", { name: "Approve hold", exact: true }).click();
  await page
    .getByTestId("story-foot")
    .getByRole("link", { name: /Back to the front desk/ })
    .click();
  await expect(page.getByTestId("story-approved")).toBeVisible();
}

for (const lang of ["en", "tr"]) {
  test(`the demo's Charge is right under the amount, over a phone's keyboard (${lang})`, async ({
    page,
    context,
  }) => {
    await demoCharge(page);
    await context.addCookies([{ url: page.url(), name: "arrha-lang", value: lang }]);
    await page.reload();
    const field = page.locator(".demo-money input");
    const charge = page.locator(".demo-foot .gw-big-btn");
    await field.fill("140");
    await expect(charge).toBeEnabled();
    for (const text of ["normal", "wide"]) {
      if (text === "wide") await widerText(page);
      for (const [width, height] of [
        [390, 664],
        [402, 740],
        [412, 800],
        [844, 390],
      ] as const) {
        await page.setViewportSize({ width, height });
        // Safari brings the field to the middle of what its keyboard leaves, at least 370 px on an
        // upright phone: a button that ends 180 px under the field's top is in there with it.
        const top = (await field.boundingBox())?.y ?? 0;
        const button = await charge.boundingBox();
        const end = (button?.y ?? 9999) + (button?.height ?? 0) - top;
        expect(end, `${String(width)}x${String(height)}, ${text} text`).toBeLessThan(180);
        expect(end).toBeGreaterThan(64);
      }
    }
  });
}

test("the demo's Charge: neither a second Enter nor a double tap charges", async ({ page }) => {
  await demoCharge(page);
  const field = page.locator(".demo-money input");
  const question = page.getByTestId("confirm-action");
  await field.fill("140");
  await expect(page.locator(".demo-foot .gw-big-btn")).toBeEnabled();
  await field.press("Enter");
  await expect(question).toBeVisible();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  await expect(question).toBeVisible();
  // The question opens over the button that asked, and on some of these its answer is right there.
  for (const height of [664, 680, 700, 720, 740]) {
    await question.getByRole("button", { name: "Back", exact: true }).click();
    await page.setViewportSize({ width: 390, height });
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });
    const button = await page.locator(".demo-foot .gw-big-btn").boundingBox();
    if (!button) throw new Error("no Charge button");
    await page.mouse.dblclick(button.x + button.width / 2, button.y + button.height / 2, {
      delay: 40,
    });
    await page.waitForTimeout(300);
    await expect(page.getByTestId("story-charged"), String(height)).toHaveCount(0);
    // The second tap may have been a Back.
    if ((await question.count()) === 0) await page.locator(".demo-foot .gw-big-btn").click();
    await expect(question, String(height)).toBeVisible();
  }
  await question.getByRole("button", { name: "Charge $140", exact: true }).click();
  await expect(page.getByTestId("story-charged")).toContainText("$140 charged.");
});

for (const lang of ["en", "tr"]) {
  test(`Send on a phone held sideways: an error closes the keyboard and is in sight (${lang})`, async ({
    page,
    context,
  }) => {
    await page.goto("/wallet?lang=en");
    await page.getByRole("button", { name: /demo wallet/ }).click();
    await expect(page.getByTestId("balances")).toBeVisible();
    await context.addCookies([{ url: page.url(), name: "arrha-lang", value: lang }]);
    await page.setViewportSize({ width: 844, height: 390 });
    await page.reload();
    await widerText(page);
    const panel = page.getByTestId("send-panel");
    await panel.locator("button[aria-expanded]").click();
    const inSight = async (testId: string) => {
      const error = page.getByTestId(testId);
      await expect(error).toBeInViewport({ ratio: 1 });
      // No field has the focus, so the phone's keyboard is gone.
      expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("P");
      await expect(error).toBeFocused();
      const bar = await page.locator(".topbar").boundingBox();
      expect((await error.boundingBox())?.y).toBeGreaterThan((bar?.y ?? 0) + (bar?.height ?? 0));
      await expect(panel.locator("input[aria-invalid=true]")).toBeInViewport({ ratio: 1 });
    };
    await panel.locator("input").nth(0).fill("GABC");
    await panel.locator("input").nth(1).fill("0");
    await panel.locator("button[type=submit]").click();
    await inSight("send-to-error");
    await page.getByTestId("send-demo-chip").click();
    await panel.locator("button[type=submit]").click();
    await inSight("send-amount-error");
  });
}
