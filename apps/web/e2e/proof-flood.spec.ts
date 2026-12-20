import { expect, test, type Page } from "@playwright/test";

/**
 * The proof's theme moment: the page floods with Arri's star yellow as the proof scrolls in,
 * the round seal rises, every text on screen turns to dark ink at 7:1 on the amber, and the
 * night comes back on leaving. Instant under reduced motion and with the site's motion paused.
 */

/** Wheel (Lenis owns the scroll) until a section's top third sits in the middle of the screen. */
async function centre(page: Page, sel = "#proof") {
  await page.mouse.move(20, 400);
  for (let i = 0; i < 60; i++) {
    const d = await page.evaluate((s) => {
      const r = document.querySelector(s)?.getBoundingClientRect();
      if (!r) throw new Error(`no ${s}`);
      return Math.min(r.top + r.height / 2, r.top + innerHeight * 0.3) - innerHeight / 2;
    }, sel);
    if (Math.abs(d) < 40) return;
    await page.mouse.wheel(0, Math.max(-900, Math.min(900, d)));
    await page.waitForTimeout(120);
  }
}

const flood = (page: Page) =>
  page.evaluate(() =>
    Number(getComputedStyle(document.documentElement).getPropertyValue("--flood") || 0),
  );

/** The worst contrast of any visible text in the proof and the bar, on the amber ground. */
function worstOnAmber(page: Page) {
  return page.evaluate(() => {
    const probe = document.createElement("span");
    document.body.append(probe);
    const rgba = (c: string): number[] => {
      probe.style.color = "";
      probe.style.color = c;
      const m = getComputedStyle(probe)
        .color.match(/[\d.]+/g)
        ?.map(Number) ?? [0, 0, 0];
      return [m[0] ?? 0, m[1] ?? 0, m[2] ?? 0, m[3] ?? 1];
    };
    const over = (top: number[], under: number[]) => {
      const a = top[3] ?? 1;
      return [0, 1, 2].map((i) => (top[i] ?? 0) * a + (under[i] ?? 0) * (1 - a));
    };
    const lum = (c: number[]) =>
      [0, 1, 2]
        .map((i) => {
          const v = (c[i] ?? 0) / 255;
          return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        })
        .reduce((s, v, i) => s + v * ([0.2126, 0.7152, 0.0722][i] ?? 0), 0);
    const ratio = (a: number[], b: number[]) => {
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
      return ((x ?? 0) + 0.05) / ((y ?? 0) + 0.05);
    };
    const ground = rgba(
      getComputedStyle(document.documentElement).getPropertyValue("--flood-ground"),
    );
    const out: { text: string; ratio: number }[] = [];
    const scope = [...document.querySelectorAll<HTMLElement>("#proof *, .topbar *")];
    for (const el of scope) {
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim());
      const r = el.getBoundingClientRect();
      if (!own || r.width === 0 || r.bottom < 0 || r.top > innerHeight) continue;
      if (getComputedStyle(el).visibility === "hidden") continue;
      let back = ground;
      const layers: number[][] = [];
      for (let n: HTMLElement | null = el; n; n = n.parentElement) {
        const bg = rgba(getComputedStyle(n).backgroundColor);
        if ((bg[3] ?? 0) > 0) layers.unshift(bg);
        if ((bg[3] ?? 0) >= 0.98) break;
      }
      for (const l of layers) back = over(l, back);
      const fg = rgba(getComputedStyle(el).color);
      out.push({
        text: el.textContent.trim().slice(0, 30),
        ratio: ratio(over(fg, back), back),
      });
    }
    probe.remove();
    return out.sort((a, b) => a.ratio - b.ratio);
  });
}

test.describe("the proof's flood", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test("two facts, no limits tile: the limits stay on Safety", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("#proof .proof-facts li")).toHaveCount(2);
    await expect(page.locator("#proof")).not.toContainText("Not audited");
    await page.goto("/safety");
    await expect(page.locator("main")).toContainText("Not audited");
  });

  test("floods in with the scroll, seals, and gives the night back", async ({ page }) => {
    await page.goto("/");
    const html = page.locator("html");
    await expect(html).not.toHaveAttribute("data-flood", /.*/);
    expect(await flood(page)).toBe(0);
    await centre(page);
    await expect(html).toHaveAttribute("data-flood", "");
    await expect.poll(() => flood(page)).toBeGreaterThan(0.95);
    const seal = page.getByTestId("proof-seal");
    await expect(seal).toBeInViewport();
    await expect(seal).toHaveAttribute("aria-hidden", "true");
    // On to the beta: the night is back.
    await centre(page, "#beta");
    await expect.poll(() => flood(page)).toBeLessThan(0.05);
    await expect(html).not.toHaveAttribute("data-flood", /.*/);
  });

  for (const theme of ["night", "dawn"]) {
    test(`every text on the amber reads at 7:1 (${theme})`, async ({ page }) => {
      await page.goto("/");
      await page.evaluate((t) => localStorage.setItem("arrha-theme", t), theme);
      await page.reload();
      await centre(page);
      await expect.poll(() => flood(page)).toBeGreaterThan(0.95);
      // Past the ink's short switch.
      await expect(page.locator("html")).not.toHaveAttribute("data-flood-switch", /.*/);
      const results = await worstOnAmber(page);
      expect(results.length).toBeGreaterThan(10);
      expect(results.filter((r) => r.ratio < 7)).toEqual([]);
    });
  }

  test("instant under reduced motion: flooded or not, never in between, the seal pressed", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    expect(await flood(page)).toBe(0);
    await centre(page);
    await expect(page.locator("html")).toHaveAttribute("data-flood", "");
    expect(await flood(page)).toBe(1);
    const seal = await page
      .locator("#proof")
      .evaluate((el) => getComputedStyle(el).getPropertyValue("--seal"));
    expect(Number(seal)).toBe(1);
  });
});
