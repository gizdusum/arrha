import { expect, test } from "@playwright/test";

test("skip link is first in tab order and moves focus to the main content", async ({ page }) => {
  await page.goto("/wallet");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main")).toBeFocused();
});

test("the nav marks the current page", async ({ page }) => {
  await page.goto("/merchant");
  const nav = page.getByRole("navigation", { name: "Personas" });
  await expect(nav.getByRole("link", { name: "Merchant" })).toHaveAttribute("aria-current", "page");
  await expect(nav.getByRole("link", { name: "Guest wallet" })).not.toHaveAttribute(
    "aria-current",
    /.*/,
  );
});

test("the top bar stays on one row on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/wallet");
  const bar = await page.locator(".topbar-inner").boundingBox();
  expect(bar?.height ?? 0).toBeLessThanOrEqual(64);
});

test("design system page renders every component", async ({ page }) => {
  await page.goto("/design-system");
  for (const id of [
    "mock-banner",
    "buttons",
    "pills",
    "hold-bar",
    "chain-progress",
    "receipt",
    "confirm",
  ]) {
    await expect(page.getByTestId(`ds-${id}`)).toBeVisible();
  }
  await expect(page.getByRole("img", { name: "300.00 free, 200.00 held (USDC)" })).toBeVisible();
  await expect(page.getByText("Captured 140.00 USDC.").first()).toBeVisible();
});

test("chain progress announces each state through the one live region", async ({ page }) => {
  await page.goto("/design-system");
  await expect(page.getByRole("status")).toHaveCount(1);
  await page.getByTestId("ds-run").click();
  const live = page.getByTestId("live-region");
  await expect(live).toHaveText("Sent to Stellar testnet. Waiting for the next ledger.");
  await expect(live).toHaveText("Captured 140.00 USDC. 60.00 released to the guest.", {
    timeout: 5_000,
  });
  await expect(page.getByTestId("ds-run")).toHaveText("Capture 140.00");
});

test("a failed action moves focus to the message and says nothing moved", async ({ page }) => {
  await page.goto("/design-system");
  await page.getByRole("button", { name: "Fail it" }).click();
  const status = page
    .getByTestId("ds-chain-progress")
    .locator(".chain-failed .chain-status")
    .first();
  await expect(status).toBeFocused();
  await expect(status).toContainText("Nothing moved.");
});

test("confirm action asks with the amounts and Escape goes back", async ({ page }) => {
  await page.goto("/design-system");
  const confirm = page.getByTestId("confirm-action");
  await expect(confirm).toContainText("Capture 140.00 USDC and release 60.00 to the guest?");
  await expect(confirm.getByRole("button", { name: "Capture 140.00" })).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(confirm).toHaveCount(0);
});
