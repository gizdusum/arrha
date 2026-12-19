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
  // Let the smooth scroller settle (scrollY unchanged across a few frames), then read once more.
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const a = window.scrollY;
          for (let i = 0; i < 6; i++) await new Promise((r) => requestAnimationFrame(r));
          return a === window.scrollY;
        }),
      { timeout: 10_000 },
    )
    .toBe(true);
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

/** Waits until the page is hydrated and its height has stopped changing, then returns it. */
async function settledHeight(page: Page) {
  await expect(page.locator("[data-testid=story-track] .st-stage")).toHaveAttribute(
    "data-play",
    /on|off/,
    { timeout: 30_000 },
  );
  let last = -1;
  await expect
    .poll(
      async () => {
        const h = await docHeight(page);
        const same = h === last;
        last = h;
        return same;
      },
      { intervals: [250], timeout: 15_000 },
    )
    .toBe(true);
  return last;
}

test.describe("landing scroll", () => {
  test.use({ viewport: DESKTOP });
  // Two page loads and up to 30 paced wheel steps: a real-time test, given room under load.
  test.describe.configure({ timeout: 90_000 });

  test("the wheel scrolls the landing continuously and never pulls it back", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-js", "");
    await settledHeight(page);
    const ys = await wheelDown(page, 30);
    expectContinuous(ys, 30, 100);
    // The first tick moves the page about one tick, not a whole scene.
    expect(ys[0] ?? 0).toBeLessThan(200);
  });

  test("a release without /theme-init.js still scrolls the same", async ({ page }) => {
    await page.goto("/");
    const normal = await settledHeight(page);

    const broken = await page.context().newPage();
    await broken.setViewportSize(DESKTOP);
    await broken.route("**/theme-init.js", (route) => route.fulfill({ status: 404, body: "" }));
    await broken.goto("/");
    // The site marks that scripts run by itself, so the scenes keep their scroll length.
    await expect(broken.locator("html")).toHaveAttribute("data-js", "");
    await settledHeight(broken);
    // The story's scroll track keeps its full length (the regression collapsed it to one
    // screen). The document as a whole may differ by a few live testnet rows further down.
    const track = (pg: Page) =>
      pg.locator("[data-testid=story-track]").evaluate((el: HTMLElement) => el.offsetHeight);
    expect(await track(broken)).toBe(await track(page));
    expect(await track(broken)).toBeGreaterThan(DESKTOP.height * 5);
    expect(Math.abs((await docHeight(broken)) - normal)).toBeLessThan(DESKTOP.height);
    const ys = await wheelDown(broken, 20);
    expectContinuous(ys, 20, 100);
    await broken.close();
  });
});
