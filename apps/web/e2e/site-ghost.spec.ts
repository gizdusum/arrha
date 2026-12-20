import { expect, test } from "@playwright/test";

/**
 * The owner's December revisions to the public site: the theme sweep, ghost surfaces, the pause
 * on every page, Arrha on X, and the slogan from one constant (src/lib/slogan.ts).
 */

const SLOGAN = "Authorize now, capture later, in USDC.";

test.describe("the theme sweep", () => {
  test("sweeps out from the toggle with a scan edge, then cleans up after itself", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/faq");
    await expect(page.locator("html")).toHaveAttribute("data-nav", "float");
    const html = page.locator("html");
    const before = await html.getAttribute("data-theme");
    // Record what the transition puts up, from inside the page, as it happens.
    await page.evaluate(() => {
      const w = window as unknown as { sweep: Record<string, unknown> };
      w.sweep = {};
      new MutationObserver(() => {
        const root = document.documentElement;
        if (root.dataset.themeSwitch && !w.sweep.x) {
          w.sweep.x = root.style.getPropertyValue("--sweep-x");
          w.sweep.r = root.style.getPropertyValue("--sweep-r");
        }
        if (document.querySelector(".theme-scan")) w.sweep.scan = true;
      }).observe(document.documentElement, { attributes: true, childList: true, subtree: true });
    });
    const toggle = page.locator(".theme-toggle-bar");
    const box = await toggle.boundingBox();
    await toggle.click();
    await expect(html).not.toHaveAttribute("data-theme", before ?? "");
    const seen = await page.evaluate(
      () => (window as unknown as { sweep: Record<string, unknown> }).sweep,
    );
    // From the toggle's centre, wide enough to pass every corner, with the scan edge drawn.
    expect(seen.scan).toBe(true);
    expect(
      Math.abs(parseFloat(String(seen.x)) - ((box?.x ?? 0) + (box?.width ?? 0) / 2)),
    ).toBeLessThan(2);
    expect(parseFloat(String(seen.r))).toBeGreaterThan(1400);
    // Done within about 700 ms, leaving nothing behind.
    await expect(html).not.toHaveAttribute("data-theme-switch", /.*/, { timeout: 2000 });
    await expect(page.locator(".theme-scan")).toHaveCount(0);
    expect(await html.evaluate((el) => el.style.getPropertyValue("--sweep-r"))).toBe("");
  });

  test("is instant under reduced motion and when the site is paused", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/faq");
    await expect(page.locator("html")).toHaveAttribute("data-nav", "float");
    const html = page.locator("html");
    await page.locator(".theme-toggle-bar").click();
    await expect(html).toHaveAttribute("data-theme", "dawn");
    await expect(html).not.toHaveAttribute("data-theme-switch", /.*/);
    await expect(page.locator(".theme-scan")).toHaveCount(0);

    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.getByTestId("motion-switch").click();
    await expect(html).toHaveAttribute("data-motion", "paused");
    await page.locator(".theme-toggle-bar").click();
    await expect(html).toHaveAttribute("data-theme", "night");
    await expect(html).not.toHaveAttribute("data-theme-switch", /.*/);
    await expect(page.locator(".theme-scan")).toHaveCount(0);
  });
});

test.describe("ghost surfaces", () => {
  for (const theme of ["night", "dawn"] as const) {
    test(`cards are near-transparent with a blur and a star-yellow hairline (${theme})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto("/use-cases");
      await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
      const card = page.locator("main#main .use").first();
      await card.scrollIntoViewIfNeeded();
      const look = await card.evaluate((el) => {
        const cs = getComputedStyle(el);
        const ring = getComputedStyle(el, "::before");
        return {
          blur: cs.backdropFilter,
          border: cs.borderTopColor,
          image: cs.backgroundImage,
          ring: ring.backgroundImage,
          mask: ring.maskImage,
        };
      });
      expect(look.blur).toContain("blur");
      expect(look.border).toBe("rgba(0, 0, 0, 0)");
      // The fill is a gradient with low alpha in both stops.
      const alphas = [...look.image.matchAll(/rgba\([^)]*,\s*([\d.]+)\)/g)].map((m) =>
        Number(m[1]),
      );
      expect(alphas.length).toBeGreaterThan(0);
      for (const a of alphas) expect(a).toBeLessThan(0.5);
      // The hairline: a gradient ring in the star's yellow (or dawn's amber), masked to the edge.
      expect(look.ring).toMatch(theme === "night" ? /255, 210, 122/ : /128, 70, 0/);
      expect(look.mask).toContain("linear-gradient");
    });
  }

  test("the hairline brightens near the pointer, and not on touch or when paused", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/use-cases");
    await expect(page.locator("html")).toHaveAttribute("data-nav", "float");
    const card = page.locator("main#main .use").first();
    await card.scrollIntoViewIfNeeded();
    const box = await card.boundingBox();
    const glow = () => card.evaluate((el: HTMLElement) => el.style.getPropertyValue("--glow"));
    await page.mouse.move((box?.x ?? 0) + 20, (box?.y ?? 0) + 20);
    await page.mouse.move((box?.x ?? 0) + 30, (box?.y ?? 0) + 24);
    await expect.poll(glow).not.toBe("");
    expect(Number(await glow())).toBeGreaterThan(0.9);
    // Far away: dark again.
    await page.mouse.move(5, 895);
    await expect.poll(glow).toBe("");
    // Paused: the plain hairline only.
    await page.getByTestId("motion-switch").click();
    await page.mouse.move((box?.x ?? 0) + 30, (box?.y ?? 0) + 24);
    await page.waitForTimeout(200);
    expect(await glow()).toBe("");
  });
});

test.describe("the pause, site-wide", () => {
  test("every public page has the docked Pause, top right; the landing its own until paused", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const path of ["/how-it-works", "/use-cases", "/faq", "/ledger", "/no-such-page"]) {
      await page.goto(path);
      const pause = page.getByTestId("motion-switch");
      await expect(pause, path).toBeInViewport();
      await expect(pause).toHaveAccessibleName("Pause motion");
      await expect(pause).toHaveAttribute("aria-pressed", "false");
      const b = await pause.boundingBox();
      expect((b?.x ?? 0) + (b?.width ?? 0)).toBeGreaterThan(1440 - 40);
      expect(b?.y ?? 999).toBeLessThan(120);
    }
    await page.goto("/");
    await expect(page.getByTestId("motion-toggle")).toBeInViewport();
    await expect(page.getByTestId("motion-switch")).toHaveCount(0);
  });
});

test.describe("Arrha on X", () => {
  test("in the bar on a wide screen and in the menu on a phone, opening a new tab", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/faq");
    const bar = page.locator(".topbar").getByRole("link", { name: "Arrha on X" });
    await expect(bar).toBeVisible();
    await expect(bar).toHaveAttribute("href", "https://x.com/arrhaapp");
    await expect(bar).toHaveAttribute("rel", "noopener noreferrer");
    await expect(bar).toHaveAttribute("target", "_blank");

    await page.setViewportSize({ width: 375, height: 812 });
    await expect(bar).toBeHidden();
    await page.getByTestId("menu-button").click();
    const inMenu = page.getByTestId("menu-sheet").getByRole("link", { name: "Arrha on X" });
    await expect(inMenu).toBeVisible();
    await expect(inMenu).toHaveAttribute("target", "_blank");
  });
});

test.describe("the slogan", () => {
  test("the hero line, the footer tag and the meta description read one constant", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("[data-testid=story-track] .st-slogan")).toHaveText(SLOGAN);
    await expect(page.getByTestId("footer-tag")).toHaveText(SLOGAN);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      "content",
      new RegExp(`^${SLOGAN.replace(/[.,]/g, "\\$&")}`),
    );
  });
});
