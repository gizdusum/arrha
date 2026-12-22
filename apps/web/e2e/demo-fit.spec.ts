import { expect, test, type FrameLocator, type Locator, type Page } from "@playwright/test";
import { settled } from "./helpers/wallet";

/**
 * The guided demo fits the window (owner, 22 Dec: on his laptop the guest's Approve button was
 * below the fold). Wide: the whole phone, its bezel and the approval's buttons are on screen
 * without scrolling the page or the phone. Narrow: each step's main action is on screen.
 */
const DESKTOPS = [
  [1440, 705],
  [1366, 650],
  [1280, 620],
  [1920, 1000],
] as const;

/** Inside the window, without any scrolling. */
async function onScreen(page: Page, l: Locator) {
  await expect(l).toBeVisible();
  const box = await l.boundingBox();
  const size = page.viewportSize();
  if (!box || !size) throw new Error("no box");
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(size.height);
  expect(box.x + box.width).toBeLessThanOrEqual(size.width);
}

const button = (at: Page | Locator | FrameLocator, name: string) =>
  at.getByRole("button", { name, exact: true });

for (const [width, height] of DESKTOPS) {
  test(`${String(width)}x${String(height)}: the phone and every step's button need no scrolling`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/app/demo");
    await onScreen(page, button(page, "Start at the front desk"));
    await button(page, "Start at the front desk").click();
    await onScreen(page, button(page, "Ask to hold $200"));
    await button(page, "Ask to hold $200").click();

    const frame = page.getByTestId("story-phone");
    const phone = page.frameLocator('[data-testid="story-phone"]');
    await phone.getByRole("button", { name: /demo wallet/ }).click();
    await onScreen(page, page.locator(".demo-phone"));
    await onScreen(page, button(phone, "Review and approve"));
    await button(phone, "Review and approve").click();
    const sheet = phone.getByTestId("approval-sheet");
    await settled(sheet);
    await onScreen(page, button(sheet, "Approve hold"));
    await onScreen(page, button(sheet, "Cancel"));
    // The sheet shows all of itself, and neither window had to scroll for it.
    expect(await sheet.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    // Still readable: the wallet's 14 px text is at least 11.4 px on screen.
    const scale = await frame.evaluate(
      (el) => el.getBoundingClientRect().width / (el as HTMLElement).offsetWidth,
    );
    expect(scale * 14).toBeGreaterThanOrEqual(11.4);

    await button(sheet, "Approve hold").click();
    await button(page, "Finish the stay ($140)").click();
    await onScreen(page, button(page, "Charge $140"));
    await button(page, "Charge $140").click();
    const confirm = page.getByTestId("confirm-action");
    await settled(confirm);
    await onScreen(page, button(confirm, "Charge $140"));
    await button(confirm, "Charge $140").click();

    // Focus moves to the new heading for screen readers, without a ring around it.
    const title = page.getByRole("heading", { level: 1, name: "$140 charged" });
    await expect(title).toBeFocused();
    await expect(title).toHaveCSS("outline-style", "none");
    await onScreen(page, button(page, "finish the story"));
  });
}

for (const [width, height] of [
  [390, 664],
  [360, 640],
] as const) {
  test.describe(`phone ${String(width)}x${String(height)}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

    test("each step's main action is on screen", async ({ page }) => {
      await page.goto("/app/demo");
      await onScreen(page, button(page, "Start at the front desk"));
      await button(page, "Start at the front desk").click();
      await onScreen(page, button(page, "Ask to hold $200"));
      await button(page, "Ask to hold $200").click();
      await onScreen(page, page.getByTestId("switch-to-guest"));
      await page.getByTestId("switch-to-guest").click();
      await page.getByRole("button", { name: /demo wallet/ }).click();
      await onScreen(page, button(page, "Review and approve"));
      await button(page, "Review and approve").click();
      const sheet = page.getByTestId("approval-sheet");
      await settled(sheet);
      await onScreen(page, button(sheet, "Approve hold"));
      await onScreen(page, button(sheet, "Cancel"));
      await button(sheet, "Approve hold").click();
      await page.getByTestId("story-foot").getByRole("link").click();
      await button(page, "Finish the stay ($140)").click();
      await button(page, "Charge $140").click();
      const confirm = page.getByTestId("confirm-action");
      await settled(confirm);
      await onScreen(page, button(confirm, "Charge $140"));
    });
  });
}
