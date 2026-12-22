import { expect, test, type Page } from "@playwright/test";

/**
 * The Turkish version: chosen by the switch, by `?lang=tr` or by `/tr`, kept in a cookie, right
 * from the server's first byte, on every page, with no English left over and nothing wider than
 * the screen.
 */

const PAGES = [
  "/",
  "/how-it-works",
  "/use-cases",
  "/safety",
  "/ledger",
  "/faq",
  "/roadmap",
  "/brand",
  "/privacy",
  "/terms",
  "/developers",
  "/beta",
  "/app",
  "/app/demo",
  "/merchant",
  "/merchant/settlement",
  "/wallet",
];

/** Everyday English words that no Turkish sentence has. */
const ENGLISH =
  /\b(the|and|your|with|from|this|that|which|when|what|hold|holds|charge|release|approve|guest|wallet|merchant|desk|open|close|how|only|every|money|amount|of|to|is|are)\b/i;

/** Everything readable on the page, names for screen readers included, code samples excluded. */
async function readable(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const skip =
      "script,style,noscript,pre,code,kbd,nextjs-portal,.arri-code,.hs-t-code,[lang=en],[translate=no]";
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const el = walk.currentNode.parentElement;
      const text = walk.currentNode.textContent?.trim() ?? "";
      if (text !== "" && el && !el.closest(skip)) out.push(text);
    }
    for (const el of document.querySelectorAll("[aria-label],[title],[placeholder],[alt]")) {
      if (el.closest(skip)) continue;
      for (const a of ["aria-label", "title", "placeholder", "alt"]) {
        const v = el.getAttribute(a);
        if (v) out.push(v);
      }
    }
    out.push(document.title);
    out.push(document.querySelector('meta[name="description"]')?.getAttribute("content") ?? "");
    return out;
  });
}

for (const path of PAGES) {
  test(`${path} is Turkish from the server on, and fits a phone`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const res = await page.goto(`${path}?lang=tr`);
    expect(await res?.text()).toContain('<html lang="tr"');
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeAttached();
    const left = (await readable(page))
      .filter((s) => /\s/.test(s) || !s.includes("/"))
      .filter((s) => ENGLISH.test(s));
    expect(left).toEqual([]);
    const width = () => page.evaluate(() => document.documentElement.scrollWidth);
    await expect.poll(width).toBeLessThanOrEqual(375);
  });
}

test("the switch changes the page in place and the choice stays", async ({ page }) => {
  await page.goto("/how-it-works");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.getByRole("button", { name: "Türkçeye geç" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "tr");
  await expect(page.locator(".lang-scan")).toHaveCount(0);
  await page.goto("/app");
  await expect(page.locator("html")).toHaveAttribute("lang", "tr");
  await page.getByRole("button", { name: "Switch to English" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("/tr is the Turkish front door", async ({ page }) => {
  await page.goto("/tr");
  await expect(page.locator("html")).toHaveAttribute("lang", "tr");
  await page.goto("/safety");
  await expect(page.locator("html")).toHaveAttribute("lang", "tr");
});

test("switching back from a ?lang=tr link holds after a reload", async ({ page }) => {
  await page.goto("/safety?lang=tr");
  await page.getByRole("button", { name: "Switch to English" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("English pages carry no Turkish dictionary", async ({ request }) => {
  const body = await (await request.get("/app")).text();
  expect(body).not.toContain("ön provizyon");
});

test("the landing is as wide as the phone, in both languages", async ({ browser }) => {
  // A real phone's viewport: anything wider makes it zoom the whole page out (innerWidth grows).
  const context = await browser.newContext({
    viewport: { width: 375, height: 812 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  for (const lang of ["en", "tr"]) {
    await page.goto(`/?lang=${lang}`);
    await expect(page.locator(".story-promise")).toBeAttached();
    expect(await page.evaluate(() => window.innerWidth)).toBe(375);
  }
  await context.close();
});

test("the site's bar keeps its margin on every phone, in both languages", async ({ page }) => {
  for (const lang of ["en", "tr"])
    // 402 is an iPhone Pro, 440 the widest iPhone, 441 the first width past the phone rule.
    for (const width of [375, 390, 402, 412, 440, 441]) {
      await page.setViewportSize({ width, height: 874 });
      await page.goto(`/?lang=${lang}`);
      const bar = page.locator(".topbar .topbar-inner");
      await expect(bar.locator(".menu-button")).toBeVisible();
      const spare = await bar.evaluate((el) => {
        const { right } = el.getBoundingClientRect();
        const edge = right - parseFloat(getComputedStyle(el).paddingRight);
        const parts = [...el.querySelectorAll("*")].filter((e) => e.checkVisibility());
        return edge - Math.max(...parts.map((e) => e.getBoundingClientRect().right));
      });
      expect(spare, `${lang} ${String(width)}`).toBeGreaterThanOrEqual(-1);
    }
});

test("the app's bar fits a tablet, in both languages", async ({ page }) => {
  for (const lang of ["en", "tr"])
    for (const width of [744, 768, 800, 834]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(`/merchant?lang=${lang}`);
      await expect(page.getByTestId("leave-beta").first()).toBeAttached();
      // Linux's wider fallback font, on every machine.
      await page.addStyleTag({ content: '* { font-family: Verdana, "DejaVu Sans" !important }' });
      const right = await page.evaluate(() =>
        Math.max(
          document.documentElement.scrollWidth,
          ...[...document.querySelectorAll("header *")]
            .filter((el) => el.checkVisibility())
            .map((el) => el.getBoundingClientRect().right),
        ),
      );
      expect(right, `${lang} ${String(width)}`).toBeLessThanOrEqual(width);
    }
});
