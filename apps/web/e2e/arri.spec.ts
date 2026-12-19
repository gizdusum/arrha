import { expect, test, type Page } from "@playwright/test";

/** Opens the Arri preview and waits until React has hydrated it (the toggle answers clicks). */
async function openPreview(page: Page) {
  await page.goto("/design-system/arri");
  await expect(page.getByTestId("arri-preview")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".cs-canvas[style*='--held-x']").first()).toBeAttached({
    timeout: 30_000,
  });
}

/** Scrolls the pinned counter track to a share of its length. */
async function scrollTrack(page: Page, p: number) {
  await page.evaluate((share) => {
    const t = document.querySelector<HTMLElement>("[data-testid=counter-track]");
    if (!t) throw new Error("no counter track");
    const top = t.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, top + share * (t.offsetHeight - window.innerHeight));
  }, p);
}

test("the preview shows Arri in every state, decorative only", async ({ page }) => {
  await openPreview(page);
  const states = [
    "idle",
    "peek",
    "greeting",
    "sealing",
    "guarding",
    "refusing",
    "releasing",
    "dozing",
  ];
  for (const s of states) {
    const svg = page.getByTestId(`arri-state-${s}`).locator("svg.arri");
    await expect(svg).toHaveAttribute("data-state", s);
    await expect(svg).toHaveAttribute("aria-hidden", "true");
  }
  // 16 px draws the simplified glyph; 400 px the full rig.
  await expect(page.locator("svg.arri[width='16'][data-tiny]")).toHaveCount(1);
  await expect(page.locator("svg.arri[width='400'] .arri-rig")).toHaveCount(1);
});

test("the Hide Arri switch is remembered", async ({ page }) => {
  await openPreview(page);
  const toggle = page.getByTestId("arri-hide-toggle");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(page.getByTestId("arri-hide-toggle")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-testid=counter-track] .cs-canvas")).toHaveAttribute(
    "data-arri",
    "hidden",
  );
  await page.getByTestId("arri-hide-toggle").click();
  await expect(page.getByTestId("arri-hide-toggle")).toHaveAttribute("aria-pressed", "false");
});

test("scrolling plays the four moves in order", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPreview(page);
  const stage = page.locator(".cs-stage");
  await scrollTrack(page, 0.02);
  await expect(stage).toHaveAttribute("data-step", "0");
  await expect(page.locator(".cs-stage .cs-booking")).toBeVisible();

  await scrollTrack(page, 0.3);
  await expect(stage).toHaveAttribute("data-step", "2");
  await expect(stage.locator(".cs-caption-line")).toHaveText(/Held, not taken/);
  await expect(stage.locator(".cs-ring")).toHaveCSS("opacity", "1", { timeout: 5_000 });

  await scrollTrack(page, 0.47);
  await expect(stage).toHaveAttribute("data-step", "3");
  await expect(stage.locator(".cs-caption-line")).toHaveText(/22 Dec, 11:00/);

  await scrollTrack(page, 0.6);
  await expect(stage).toHaveAttribute("data-step", "4");
  await expect(stage.locator("[data-anchor=till]")).toHaveText("140.00");

  await scrollTrack(page, 0.74);
  await expect(stage).toHaveAttribute("data-step", "5");
  await expect(stage.locator(".arri")).toHaveAttribute("data-state", "refusing");
  await expect(stage.locator(".cs-pill")).toHaveText("141.00 refused");

  await scrollTrack(page, 0.95);
  await expect(stage).toHaveAttribute("data-step", "6");
  await expect(stage.locator(".cs-caption-line")).toHaveText(/yours again/);
  // The money never goes to Arri: the wallet ends at 360 and the hotel's till at 140.
  await expect(stage.locator(".cs-balance .cs-num")).toHaveText("360.00");
});

test("the expiry ending sits behind a toggle", async ({ page }) => {
  await openPreview(page);
  const toggle = page.getByTestId("expiry-toggle");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("#cs-expiry")).toBeHidden();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#cs-expiry")).toContainText("the hold simply ends");
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("the scene becomes four still panels and Arri stands still", async ({ page }) => {
    await openPreview(page);
    await expect(page.getByTestId("counter-track")).toBeHidden();
    const stills = page.getByTestId("counter-stills").locator(".cs-still");
    await expect(stills).toHaveCount(4);
    await expect(stills.first()).toBeVisible();
    for (const [i, step] of ["2", "3", "5", "6"].entries()) {
      await expect(stills.nth(i).locator(".cs-canvas")).toHaveAttribute("data-step", step);
    }
    // No loops anywhere: every Arri has no animation.
    const animated = await page.evaluate(
      () =>
        [...document.querySelectorAll("svg.arri, svg.arri *")].filter(
          (el) => getComputedStyle(el).animationName !== "none",
        ).length,
    );
    expect(animated).toBe(0);
  });

  test("still panels fit a phone without sideways scrolling", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openPreview(page);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
