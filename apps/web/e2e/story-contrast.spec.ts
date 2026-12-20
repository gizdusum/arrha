import { expect, test, type Page } from "@playwright/test";

/**
 * Every text on the story's stage reads at 7:1 or better (WCAG AAA) in both themes: against its
 * own card or chip when it sits on one, otherwise against every stop of the stage's sky. Owner
 * report, 19 Dec: in the dawn theme the hotel's "140 USDC" and the "+141" pill (now +61) were dark on dark.
 */

const TEXTS = [
  ".st-wordmark .st-letter",
  ".st-slogan span",
  ".st-passkey-line span",
  ".st-line",
  ".st-label",
  ".st-big [data-amount]",
  ".st-big small",
  ".st-legend",
  ".st-legend [data-amount]",
  ".st-seal",
  ".st-approve-n",
  ".st-try-n",
  ".st-cue",
  ".st-chip",
  ".st-q",
  ".st-bill-foot",
];

function worstContrast(page: Page) {
  return page.evaluate((selectors) => {
    const stage = document.querySelector<HTMLElement>("[data-testid=story-track] .st-stage");
    if (!stage) throw new Error("no stage");
    const probe = document.createElement("span");
    stage.append(probe);
    /** Any CSS colour as [r, g, b, a], through the browser's own parser. */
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
    const css = getComputedStyle(stage);
    const sky = ["--st-sky-top", "--bg", "--st-sky-bottom"].map((v) =>
      rgba(css.getPropertyValue(v).trim()),
    );
    const results: { sel: string; text: string; ratio: number }[] = [];
    for (const sel of selectors) {
      for (const el of stage.querySelectorAll<HTMLElement>(sel)) {
        const fg = rgba(getComputedStyle(el).color);
        // The nearest surface of its own inside the stage, else the sky.
        let surface: number[] | null = null;
        for (let n: HTMLElement | null = el; n && n !== stage; n = n.parentElement) {
          const bg = rgba(getComputedStyle(n).backgroundColor);
          if ((bg[3] ?? 0) >= 0.5) {
            surface = bg;
            break;
          }
        }
        const backs = surface ? sky.map((s) => over(surface, s)) : sky;
        const worst = Math.min(...backs.map((b) => ratio(over(fg, b), b)));
        results.push({ sel, text: el.textContent.trim().slice(0, 24), ratio: worst });
      }
    }
    probe.remove();
    return results.sort((a, b) => a.ratio - b.ratio);
  }, TEXTS);
}

for (const theme of ["night", "dawn"] as const) {
  test(`every text on the story's stage reads at 7:1 or better in the ${theme} theme`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await expect(page.locator("[data-testid=story-track] .st-stage")).toHaveAttribute(
      "data-play",
      /on|off/,
      { timeout: 30_000 },
    );
    await page.evaluate((t) => {
      if (t === "dawn") document.documentElement.dataset.theme = "dawn";
      else delete document.documentElement.dataset.theme;
    }, theme);
    const results = await worstContrast(page);
    expect(results.length).toBeGreaterThan(20);
    const low = results.filter((r) => r.ratio < 7);
    expect(low, JSON.stringify(results.slice(0, 6))).toEqual([]);
  });
}
