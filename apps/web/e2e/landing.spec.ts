import { expect, test } from "@playwright/test";

test("the hero shows the hold bar above the fold with a legend", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const panel = page.getByTestId("hold-flow-demo");
  await expect(panel).toBeInViewport({ ratio: 1 });
  await expect(panel.locator(".hold-bar-legend").first()).toContainText("Captured");
});

test("the landing loop can be paused and played again", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const toggle = page.getByRole("button", { name: "Pause the animation" });
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(page.locator("html")).toHaveAttribute("data-landing-motion", "paused");
  const state = await page.evaluate(() =>
    document
      .getAnimations()
      .filter((a) => a instanceof CSSAnimation && a.animationName === "flow-phase")
      .every((a) => a.playState === "paused"),
  );
  expect(state).toBe(true);
  await page.getByRole("button", { name: "Play the animation" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-landing-motion", "running");
});

test("with reduced motion there is nothing to pause and the panel shows the outcome", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.getByTestId("motion-toggle")).toBeHidden();
  const demo = page.getByTestId("hold-flow-demo");
  await expect(demo.locator(".flow-event .flow-p3")).toHaveCSS("opacity", "1");
  await expect(demo.locator(".flow-event .flow-p0")).toHaveCSS("opacity", "0");
});

test("the comparison table names both sides", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("columnheader", { name: "Arrha hold" })).toBeVisible();
  await expect(page.getByRole("rowheader", { name: "Where the money sits" })).toBeVisible();
});
