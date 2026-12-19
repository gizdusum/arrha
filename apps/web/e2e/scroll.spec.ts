import { expect, test, type Page } from "@playwright/test";

/**
 * Scrolling on the landing is continuous and always the reader's: the wheel moves the page a
 * little at a time, the position only ever grows while the reader scrolls down, and nothing
 * snaps or pulls the page back.
 *
 * Regression (owner report, 19 Dec): on staging the first wheel tick played the whole opening
 * scene and the page then seemed stuck and jumped back. The release was missing `public/`, so
 * /theme-init.js answered 404, `html[data-js]` was never set, and the scroll scene's track
 * collapsed to one screen: its whole scroll length fit in the first tick. The release now copies
 * `public/` (deploy/app/build.sh, checked by smoke.sh) and the site marks `data-js` itself too.
 */

const DESKTOP = { width: 1440, height: 900 };

/** Wheels down in small steps and returns scrollY after each one (Lenis smooths the wheel). */
async function wheelDown(page: Page, steps: number, delta = 100) {
  await page.mouse.move(DESKTOP.width / 2, DESKTOP.height / 2);
  const ys: number[] = [];
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, delta);
    await page.waitForTimeout(90);
    ys.push(await page.evaluate(() => window.scrollY));
  }
  // Let the smooth scroller settle, then read once more.
  await page.waitForTimeout(800);
  ys.push(await page.evaluate(() => window.scrollY));
  return ys;
}

function expectContinuous(ys: number[], steps: number, delta: number) {
  for (let i = 1; i < ys.length; i++) {
    // Never back up while scrolling down (a pixel of rounding is fine).
    expect(ys[i], `scrollY went back at step ${String(i)}: ${ys.join(" ")}`).toBeGreaterThanOrEqual(
      (ys[i - 1] ?? 0) - 1,
    );
  }
  // Every tick counts and nothing jumps ahead: the page lands where the wheel sent it.
  const end = ys[ys.length - 1] ?? 0;
  expect(end).toBeGreaterThan(steps * delta * 0.9);
  expect(end).toBeLessThan(steps * delta * 1.1);
}

/** The document is tall enough for the scroll scenes, read once the page has settled. */
async function docHeight(page: Page) {
  return page.evaluate(() => document.documentElement.scrollHeight);
}

test.describe("landing scroll", () => {
  test.use({ viewport: DESKTOP });

  test("the wheel scrolls the landing continuously and never pulls it back", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-js", "");
    await page.waitForTimeout(600);
    const ys = await wheelDown(page, 30);
    expectContinuous(ys, 30, 100);
    // The first tick moves the page about one tick, not a whole scene.
    expect(ys[0] ?? 0).toBeLessThan(200);
  });

  test("a release without /theme-init.js still scrolls the same", async ({ page }) => {
    await page.goto("/");
    await page.waitForTimeout(600);
    const normal = await docHeight(page);

    const broken = await page.context().newPage();
    await broken.setViewportSize(DESKTOP);
    await broken.route("**/theme-init.js", (route) => route.fulfill({ status: 404, body: "" }));
    await broken.goto("/");
    // The site marks that scripts run by itself, so the scenes keep their scroll length.
    await expect(broken.locator("html")).toHaveAttribute("data-js", "");
    await expect.poll(() => docHeight(broken)).toBe(normal);
    await broken.waitForTimeout(600);
    const ys = await wheelDown(broken, 20);
    expectContinuous(ys, 20, 100);
    await broken.close();
  });
});
