import { expect, test } from "@playwright/test";

test("the hero shows the hold bar above the fold with a legend", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const panel = page.getByTestId("hold-flow-demo");
  await expect(panel).toBeInViewport({ ratio: 1 });
  await expect(panel.getByTestId("flow-bar")).toBeVisible();
  await expect(panel.locator(".flow-legend .flow-p3")).toContainText("Captured");
});

test("the bar morphs with transforms and the words never blank (A2-11)", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const names = await page.evaluate(() =>
    document
      .getAnimations()
      .filter((a) => a instanceof CSSAnimation)
      .map((a) => a.animationName),
  );
  expect(names).toEqual(expect.arrayContaining(["flow-held", "flow-captured", "flow-released"]));
  // Sample the loop: some phase of the event text is always at least half visible.
  const darkest = await page.evaluate(async () => {
    const phases = [...document.querySelectorAll(".flow-event .flow-phase")];
    let min = 1;
    for (let i = 0; i < 40; i++) {
      const best = Math.max(...phases.map((p) => Number(getComputedStyle(p).opacity)));
      min = Math.min(min, best);
      await new Promise((r) => setTimeout(r, 60));
    }
    return min;
  });
  expect(darkest).toBeGreaterThanOrEqual(0.45);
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
