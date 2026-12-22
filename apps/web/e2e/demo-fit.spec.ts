import { expect, test, type FrameLocator, type Locator, type Page } from "@playwright/test";
import { makeT, type T } from "../src/lib/i18n/translate";
import { TR } from "../src/lib/i18n/tr/index";
import { settled } from "./helpers/wallet";

/**
 * The guided demo fits the window (owner, 22 Dec: on his laptop the guest's Approve button was
 * below the fold). Wide: the whole phone, its bezel and the approval's buttons are on screen
 * without scrolling the page or the phone. Narrow: each step's main action is on screen.
 */
const DESKTOPS = [
  [1440, 705],
  [1366, 650],
  [1280, 620],
  [1920, 1000],
] as const;

/** Turkish words are longer: every size is checked in both languages. */
const LANGS: [string, T][] = [
  ["en", makeT("en")],
  ["tr", makeT("tr", TR)],
];

/**
 * Inside the window, without any scrolling. Retried: the server sends the phone's layout first and
 * a slow machine measures it before the wide one takes over.
 */
async function onScreen(page: Page, l: Locator) {
  await expect(l).toBeVisible();
  await expect(async () => {
    const box = await l.boundingBox();
    const size = page.viewportSize();
    if (!box || !size) throw new Error("no box");
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(size.height);
    expect(box.x + box.width).toBeLessThanOrEqual(size.width);
  }).toPass({ timeout: 8_000 });
}

const button = (at: Page | Locator | FrameLocator, name: string) =>
  at.getByRole("button", { name, exact: true });

/** Linux and some Windows machines fall back to a wider font: Turkish wrapped into more lines. */
async function wideFont(page: Page) {
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync('body, body * { font-family: Verdana, "DejaVu Sans" !important }');
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    });
  });
}

const RUNS = LANGS.flatMap(([lang, t]) => [
  { lang, t, wide: false },
  ...(lang === "tr" ? [{ lang, t, wide: true }] : []),
]);

for (const { lang, t, wide } of RUNS)
  for (const [width, height] of DESKTOPS) {
    test(`${lang}${wide ? ", wide font" : ""} ${String(width)}x${String(height)}: the phone and every step's button need no scrolling`, async ({
      page,
    }) => {
      if (wide) await wideFont(page);
      await page.setViewportSize({ width, height });
      await page.goto(`/app/demo?lang=${lang}`);
      await onScreen(page, button(page, t("Start at the front desk")));
      await button(page, t("Start at the front desk")).click();
      await onScreen(page, button(page, t("Ask to hold {amount}", { amount: "$200" })));
      await button(page, t("Ask to hold {amount}", { amount: "$200" })).click();

      const frame = page.getByTestId("story-phone");
      const phone = page.frameLocator('[data-testid="story-phone"]');
      await phone.getByRole("button", { name: t("Try with a demo wallet") }).click();
      await onScreen(page, page.locator(".demo-phone"));
      await onScreen(page, button(phone, t("Review and approve")));
      await button(phone, t("Review and approve")).click();
      const sheet = phone.getByTestId("approval-sheet");
      await settled(sheet);
      await onScreen(page, button(sheet, t("Approve hold")));
      await onScreen(page, button(sheet, t("Cancel")));
      // The sheet shows all of itself, and neither window had to scroll for it.
      expect(await sheet.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(
        1,
      );
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      // Still readable: the wallet's 14 px text is at least 11.4 px on screen.
      const scale = await frame.evaluate(
        (el) => el.getBoundingClientRect().width / (el as HTMLElement).offsetWidth,
      );
      expect(scale * 14).toBeGreaterThanOrEqual(11.4);

      await button(sheet, t("Approve hold")).click();
      await button(page, t("Finish the stay ({amount})", { amount: "$140" })).click();
      await onScreen(page, button(page, t("Charge {amount}", { amount: "$140" })));
      await button(page, t("Charge {amount}", { amount: "$140" })).click();
      const confirm = page.getByTestId("confirm-action");
      await settled(confirm);
      await onScreen(page, button(confirm, t("Charge {amount}", { amount: "$140" })));
      await button(confirm, t("Charge {amount}", { amount: "$140" })).click();

      // Focus moves to the new heading for screen readers, without a ring around it.
      const title = page.getByRole("heading", {
        level: 1,
        name: t("{amount} charged", { amount: "$140" }),
      });
      await expect(title).toBeFocused();
      await expect(title).toHaveCSS("outline-style", "none");
      await onScreen(page, page.locator("button.demo-link"));
    });
  }

for (const [lang, t] of LANGS)
  for (const [width, height] of [
    [390, 664],
    [360, 640],
  ] as const) {
    test.describe(`${lang} phone ${String(width)}x${String(height)}`, () => {
      test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

      test("each step's main action is on screen", async ({ page }) => {
        await page.goto(`/app/demo?lang=${lang}`);
        await onScreen(page, button(page, t("Start at the front desk")));
        await button(page, t("Start at the front desk")).click();
        await onScreen(page, button(page, t("Ask to hold {amount}", { amount: "$200" })));
        await button(page, t("Ask to hold {amount}", { amount: "$200" })).click();
        await onScreen(page, page.getByTestId("switch-to-guest"));
        await page.getByTestId("switch-to-guest").click();
        await page.getByRole("button", { name: t("Try with a demo wallet") }).click();
        await onScreen(page, button(page, t("Review and approve")));
        await button(page, t("Review and approve")).click();
        const sheet = page.getByTestId("approval-sheet");
        await settled(sheet);
        await onScreen(page, button(sheet, t("Approve hold")));
        await onScreen(page, button(sheet, t("Cancel")));
        await button(sheet, t("Approve hold")).click();
        await page.getByTestId("story-foot").getByRole("link").click();
        await button(page, t("Finish the stay ({amount})", { amount: "$140" })).click();
        await button(page, t("Charge {amount}", { amount: "$140" })).click();
        const confirm = page.getByTestId("confirm-action");
        await settled(confirm);
        await onScreen(page, button(confirm, t("Charge {amount}", { amount: "$140" })));
      });
    });
  }
