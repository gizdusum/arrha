import { expect, test, type Page } from "@playwright/test";

/**
 * The owner's December revisions to the public site: the theme sweep, ghost surfaces, the pause
 * on every page, Arrha on X, and the slogan from one constant (src/lib/slogan.ts).
 */

const SLOGAN = "Secure the promise, not the money.";
const SUPPORT = "Approve a limit once. Pay only for what you use.";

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
  // One test per page, so a slow page under load fails alone, with its own budget.
  for (const path of ["/", "/how-it-works", "/use-cases", "/faq", "/ledger", "/no-such-page"]) {
    test(`${path} has the one docked Pause, top right`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(path);
      const pause = page.getByTestId("motion-switch");
      await expect(pause).toBeInViewport();
      await expect(pause).toHaveAccessibleName("Pause motion");
      await expect(pause).toHaveAttribute("aria-pressed", "false");
      const b = await pause.boundingBox();
      expect((b?.x ?? 0) + (b?.width ?? 0)).toBeGreaterThan(1440 - 40);
      expect(b?.y ?? 999).toBeLessThan(120);
      // No second, page-level toggle, except the hold demo's own on How it works.
      if (path !== "/how-it-works") {
        await expect(page.getByTestId("motion-toggle")).toHaveCount(0);
      }
    });
  }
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
    const ghMenu = page.getByTestId("menu-sheet").getByRole("link", { name: "Arrha on GitHub" });
    await expect(ghMenu).toBeVisible();
    await expect(ghMenu).toHaveAttribute("href", "https://github.com/gizdusum/arrha");
  });
});

test.describe("the slogan", () => {
  test("the hero line, the h1, the footer tag and the meta description read one constant", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(SLOGAN);
    const stage = page.locator("[data-testid=story-track] .st-stage");
    await expect(stage.locator(".st-slogan")).toHaveText(SLOGAN);
    await expect(stage.locator(".st-slogan .st-key")).toHaveText(["not", "the", "money."]);
    await expect(stage.locator(".st-support")).toHaveText(SUPPORT);
    // The passkey line stays as it was.
    await expect(stage.locator(".st-passkey-line")).toContainText("passkey");
    await expect(page.getByTestId("footer-tag")).toHaveText(SLOGAN);
    await expect(page.locator("footer .footer-sub")).toHaveText(SUPPORT);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      "content",
      `${SLOGAN} ${SUPPORT} Card-style holds in USDC. Built on Stellar. Testnet only.`,
    );
    await expect(page.locator("body")).not.toContainText("Authorize now");
  });
});

test.describe("the backdrop", () => {
  const twinkling = (page: Page) =>
    page
      .locator(".backdrop")
      .evaluate(
        (el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length,
      );

  test("a lighter sky band with many small stars, shore lights and the sea, on every page", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const path of ["/", "/faq", "/how-it-works", "/no-such-page"]) {
      await page.goto(path);
      const bd = page.locator(".backdrop");
      await expect(bd, path).toHaveCount(1);
      await expect(bd).toHaveAttribute("aria-hidden", "true");
      expect(await bd.locator(".bd-stars circle").count()).toBeGreaterThanOrEqual(70);
      // No drawn horizon line: the shore and its lights meet the water on their own.
      await expect(bd.locator(".bd-horizon")).toHaveCount(0);
      await expect(bd.locator(".bd-light")).toHaveCount(9);
      // The sea: its still frame underneath, always, and the live canvas over it.
      await expect(bd.locator(".bd-sea")).toHaveCSS("background-image", /\/sea\/night-wide\.jpg/);
      await expect(bd.locator(".bd-sea-live")).toHaveCount(1);
      expect(await bd.locator(".bd-wave").count()).toBe(0);
    }
    // Every star stays small and below full strength: Arri is the brightest star there is.
    const stars = await page.locator(".bd-stars circle").evaluateAll((cs) =>
      cs.map((c) => ({
        r: Number(c.getAttribute("r")),
        o: Number(c.getAttribute("fill-opacity")),
      })),
    );
    expect(Math.max(...stars.map((s) => s.r))).toBeLessThan(1.6);
    expect(Math.max(...stars.map((s) => s.o))).toBeLessThanOrEqual(0.8);
    // The band is clearly lighter than the water below it, in both themes.
    for (const theme of ["night", "dawn"]) {
      await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
      const [sky, water] = await page.evaluate(() => {
        const probe = document.createElement("span");
        document.body.append(probe);
        const lum = (css: string) => {
          probe.style.color = css.trim();
          const m = getComputedStyle(probe)
            .color.match(/\d+(\.\d+)?/g)
            ?.map(Number) ?? [0, 0, 0];
          const ch = (v: number) => {
            const c = v / 255;
            return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
          };
          return 0.2126 * ch(m[0] ?? 0) + 0.7152 * ch(m[1] ?? 0) + 0.0722 * ch(m[2] ?? 0);
        };
        const bd = getComputedStyle(document.querySelector(".backdrop") ?? document.body);
        const out: [number, number] = [
          lum(bd.getPropertyValue("--sky-low")),
          lum(bd.getPropertyValue("--water-low")),
        ];
        probe.remove();
        return out;
      });
      if (theme === "night") expect(sky / Math.max(water, 0.001), theme).toBeGreaterThan(4);
      else expect(Math.abs(sky - water), theme).toBeGreaterThan(0.1);
    }
  });

  test("the sea moves on a GPU, and keeps its still frame on software WebGL and under reduced motion", async ({
    browser,
  }) => {
    const live = await browser.newContext({ reducedMotion: "no-preference" });
    const page = await live.newPage();
    await page.goto("/faq");
    const gpu = await page.evaluate(() => {
      const gl = document.createElement("canvas").getContext("webgl");
      if (!gl) return false;
      const info = gl.getExtension("WEBGL_debug_renderer_info");
      const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      return !/swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
    });
    const canvas = page.locator(".bd-sea-live");
    if (!gpu) {
      // Headless runs here: the still stays, and nothing is drawn.
      await page.waitForTimeout(1500);
      await expect(canvas).not.toHaveAttribute("data-live");
    } else {
      await expect(canvas).toHaveAttribute("data-live", "", { timeout: 15_000 });
      // The drawing buffer is capped: never more than 1.5 device pixels per CSS pixel.
      const [bw, cw] = await canvas.evaluate((c: HTMLCanvasElement) => [c.width, c.clientWidth]);
      expect(bw).toBeLessThanOrEqual(cw * 1.5 + 1);
    }
    // The dawn still follows the theme.
    await page.evaluate(() => (document.documentElement.dataset.theme = "dawn"));
    await expect(page.locator(".bd-sea")).toHaveCSS("background-image", /\/sea\/dawn-wide\.jpg/);
    await live.close();

    const still = await browser.newContext({ reducedMotion: "reduce" });
    const calm = await still.newPage();
    await calm.goto("/faq");
    await calm.waitForTimeout(1500);
    await expect(calm.locator(".bd-sea-live")).not.toHaveAttribute("data-live");
    await expect(calm.locator(".bd-sea")).toHaveCSS("background-image", /\/sea\/night-wide\.jpg/);
    await still.close();
  });

  test("the stars twinkle, and hold still when paused and under reduced motion", async ({
    page,
  }) => {
    await page.goto("/faq");
    await expect.poll(() => twinkling(page)).toBeGreaterThanOrEqual(6);
    await page.getByTestId("motion-switch").click();
    await expect.poll(() => twinkling(page)).toBe(0);
    await page.getByTestId("motion-switch").click();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.reload();
    await expect(page.locator(".backdrop")).toHaveCount(1);
    expect(await twinkling(page)).toBe(0);
  });
});
