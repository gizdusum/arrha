import { expect, test } from "@playwright/test";

/** The P1 findings of docs/design-audit-2.md that this branch fixes: A2-01, A2-03, A2-10. */

const PHONE = { width: 375, height: 812 };

for (const path of ["/", "/merchant", "/wallet"]) {
  test(`A2-01: both persona links have a name on a phone (${path})`, async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto(path);
    const nav = page.getByRole("navigation", { name: "Personas" });
    await expect(nav.getByRole("link", { name: "Merchant", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Guest wallet", exact: true })).toBeVisible();
    // Every link in the bar has a non-empty accessible name.
    for (const link of await page.locator(".topbar a").all()) {
      const name = await link.evaluate((el) =>
        (el.getAttribute("aria-label") ?? (el as HTMLElement).innerText).trim(),
      );
      expect(name.length).toBeGreaterThan(0);
    }
  });
}

test("A2-04: the testnet badge keeps its word on a phone", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto("/");
  await expect(page.locator(".topbar .badge-net")).toHaveText("Testnet");
  await expect(page.locator(".topbar .badge-net")).toBeVisible();
});

test("A2-03: an unknown path gets the branded 404 on the dark page", async ({ page }) => {
  const res = await page.goto("/nope");
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This page does not exist.");
  await expect(page.getByTestId("not-found")).toBeVisible();
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(5, 11, 18)");
  await expect(page.locator(".footer")).toHaveCSS("color", "rgb(147, 163, 179)");
  await expect(page.getByRole("link", { name: "Open the merchant console" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open the guest wallet" })).toBeVisible();
  await page.getByRole("link", { name: "Back to the home page" }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("A2-10: the two ways in sit above the fold on a 375x812 phone", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto("/");
  const hero = page.locator(".land-hero");
  for (const name of ["Open the merchant console", "Open the guest wallet"]) {
    const link = hero.getByRole("link", { name });
    await expect(link).toBeInViewport({ ratio: 1 });
    const box = await link.boundingBox();
    expect(box && box.y + box.height).toBeLessThanOrEqual(PHONE.height);
  }
});

test("A2-13: the page ends with the two ways in", async ({ page }) => {
  await page.goto("/");
  const end = page.getByRole("region", { name: "Try both sides." });
  await expect(end.getByRole("link", { name: "Open the merchant console" })).toBeVisible();
  await expect(end.getByRole("link", { name: "Open the guest wallet" })).toBeVisible();
});

test("A2-17: the landing never says the rest is released automatically", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("main")).not.toContainText(/released automatically/i);
});

test.describe("in a pinned zone", () => {
  test.use({ timezoneId: "Asia/Kolkata" });
  test("A2-14: the landing shows the wallet's real approval sheet, inert", async ({ page }) => {
    await page.goto("/");
    const preview = page.getByTestId("approval-preview");
    await preview.scrollIntoViewIfNeeded();
    await expect(preview.locator(".sheet-amount")).toContainText("200.00");
    // The zone is printed with the deadline (G-07).
    // The deadline carries its offset (G-07), never an ambiguous name such as IST.
    await expect(preview.locator(".sheet-terms")).toContainText(/11:00 GMT\+5:30/);
    await expect(preview.locator(".phone")).toHaveAttribute("inert", "");
  });
});
