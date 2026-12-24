import { devices, expect, test, type Page } from "@playwright/test";
import { openApprovalSheet } from "./helpers/wallet";

/** The UI defects that were left after the phone tests of 24 Dec 2026 (docs/sealed-fixes.md). */
test.use({
  viewport: { width: 402, height: 740 },
  userAgent: devices["iPhone 15"].userAgent,
  hasTouch: true,
  isMobile: true,
});

/** Wider letters and taller lines: fonts differ between systems. */
const widerText = (page: Page) =>
  page.evaluate(() => {
    const wide = new CSSStyleSheet();
    wide.replaceSync(
      "body * { letter-spacing: 0.04em !important; } :is(p, dt, dd, button) { line-height: 1.65 !important; }",
    );
    document.adoptedStyleSheets.push(wide);
  });

/** The guided demo up to the desk's charge screen, with $200 held. */
async function demoCharge(page: Page) {
  await page.goto("/app/demo?lang=en");
  await page.getByRole("button", { name: "Start at the front desk", exact: true }).click();
  await page.getByRole("button", { name: "Ask to hold $200", exact: true }).click();
  await page.getByTestId("switch-to-guest").click();
  await page.getByRole("button", { name: /demo wallet/ }).click();
  const sheet = await openApprovalSheet(page);
  await sheet.getByRole("button", { name: "Approve hold", exact: true }).click();
  await page
    .getByTestId("story-foot")
    .getByRole("link", { name: /Back to the front desk/ })
    .click();
  await expect(page.getByTestId("story-approved")).toBeVisible();
}

for (const lang of ["en", "tr"]) {
  test(`the demo's Charge is right under the amount, over a phone's keyboard (${lang})`, async ({
    page,
    context,
  }) => {
    await demoCharge(page);
    await context.addCookies([{ url: page.url(), name: "arrha-lang", value: lang }]);
    await page.reload();
    const field = page.locator(".demo-money input");
    const charge = page.locator(".demo-foot .gw-big-btn");
    await field.fill("140");
    await expect(charge).toBeEnabled();
    for (const text of ["normal", "wide"]) {
      if (text === "wide") await widerText(page);
      for (const [width, height] of [
        [390, 664],
        [402, 740],
        [412, 800],
        [844, 390],
      ] as const) {
        await page.setViewportSize({ width, height });
        // Safari brings the field to the middle of what its keyboard leaves, at least 370 px on an
        // upright phone: a button that ends 180 px under the field's top is in there with it.
        const top = (await field.boundingBox())?.y ?? 0;
        const button = await charge.boundingBox();
        const end = (button?.y ?? 9999) + (button?.height ?? 0) - top;
        expect(end, `${String(width)}x${String(height)}, ${text} text`).toBeLessThan(180);
        expect(end).toBeGreaterThan(64);
      }
    }
  });
}

test("the demo's Charge: neither a second Enter nor a double tap charges", async ({ page }) => {
  await demoCharge(page);
  const field = page.locator(".demo-money input");
  const question = page.getByTestId("confirm-action");
  await field.fill("140");
  await expect(page.locator(".demo-foot .gw-big-btn")).toBeEnabled();
  await field.press("Enter");
  await expect(question).toBeVisible();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  await expect(question).toBeVisible();
  // The question opens over the button that asked, and on some of these its answer is right there.
  for (const height of [664, 680, 700, 720, 740]) {
    await question.getByRole("button", { name: "Back", exact: true }).click();
    await page.setViewportSize({ width: 390, height });
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });
    const button = await page.locator(".demo-foot .gw-big-btn").boundingBox();
    if (!button) throw new Error("no Charge button");
    await page.mouse.dblclick(button.x + button.width / 2, button.y + button.height / 2, {
      delay: 40,
    });
    await page.waitForTimeout(300);
    await expect(page.getByTestId("story-charged"), String(height)).toHaveCount(0);
    // The second tap may have been a Back.
    if ((await question.count()) === 0) await page.locator(".demo-foot .gw-big-btn").click();
    await expect(question, String(height)).toBeVisible();
  }
  await question.getByRole("button", { name: "Charge $140", exact: true }).click();
  await expect(page.getByTestId("story-charged")).toContainText("$140 charged.");
});

for (const lang of ["en", "tr"]) {
  test(`Send on a phone held sideways: an error closes the keyboard and is in sight (${lang})`, async ({
    page,
    context,
  }) => {
    await page.goto("/wallet?lang=en");
    await page.getByRole("button", { name: /demo wallet/ }).click();
    await expect(page.getByTestId("balances")).toBeVisible();
    await context.addCookies([{ url: page.url(), name: "arrha-lang", value: lang }]);
    await page.setViewportSize({ width: 844, height: 390 });
    await page.reload();
    await widerText(page);
    const panel = page.getByTestId("send-panel");
    await panel.locator("button[aria-expanded]").click();
    const inSight = async (testId: string) => {
      const error = page.getByTestId(testId);
      await expect(error).toBeInViewport({ ratio: 1 });
      // No field has the focus, so the phone's keyboard is gone.
      expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("P");
      await expect(error).toBeFocused();
      const bar = await page.locator(".topbar").boundingBox();
      expect((await error.boundingBox())?.y).toBeGreaterThan((bar?.y ?? 0) + (bar?.height ?? 0));
      await expect(panel.locator("input[aria-invalid=true]")).toBeInViewport({ ratio: 1 });
    };
    await panel.locator("input").nth(0).fill("GABC");
    await panel.locator("input").nth(1).fill("0");
    await panel.locator("button[type=submit]").click();
    await inSight("send-to-error");
    await page.getByTestId("send-demo-chip").click();
    await panel.locator("button[type=submit]").click();
    await inSight("send-amount-error");
  });
}

test("link previews: every public page has its own title and one picture, in both languages", async ({
  request,
  baseURL,
}) => {
  const map = await (await request.get("/sitemap.xml")).text();
  const pages = [...map.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1] ?? "");
  expect(pages.length).toBe(22);
  const titles = new Set<string>();
  for (const url of pages) {
    const path = url.replace("https://arrha.app", "").replaceAll("&amp;", "&");
    const html = await (await request.get(`${path}${path.includes("?") ? "" : "?lang=en"}`)).text();
    const meta = (name: string) =>
      new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)"`).exec(html)?.[1] ?? "";
    expect(meta("robots"), path).not.toContain("noindex");
    titles.add(meta("og:title"));
    expect(meta("og:description"), path).not.toBe("");
    expect(meta("og:image"), path).toBe("https://arrha.app/emblem/preview.jpg");
    expect(meta("twitter:card"), path).toBe("summary_large_image");
    expect(meta("og:locale"), path).toBe(path.includes("lang=tr") ? "tr_TR" : "en_US");
    const canonical = /<link rel="canonical" href="([^"]*)"/.exec(html)?.[1];
    // The Turkish page must not point search engines at the English one.
    expect(canonical?.replace(/app$/, "app/"), path).toBe(
      path.includes("lang=tr") ? undefined : url,
    );
  }
  expect(titles.size, "one title per page and language").toBe(pages.length);
  const picture = await request.get("/emblem/preview.jpg");
  expect(picture.headers()["content-type"]).toBe("image/jpeg");
  expect((await picture.body()).length).toBeLessThan(300_000);

  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toContain("Sitemap: https://arrha.app/sitemap.xml");
  const manifest = (await (await request.get("/manifest.webmanifest")).json()) as {
    display: string;
    icons: { src: string }[];
  };
  expect(manifest.display, "its own window would hide the wallet kept in Safari").toBe("browser");
  for (const icon of manifest.icons) {
    expect((await request.get(new URL(icon.src, baseURL).href)).status()).toBe(200);
  }
});

test("the beta door and the app stay out of search", async ({ request }) => {
  for (const path of [
    "/beta",
    "/beta/usage",
    "/app",
    "/app/demo",
    "/merchant",
    "/merchant/settlement",
    "/wallet",
    "/design-system",
  ]) {
    const html = await (await request.get(path)).text();
    expect(html, path).toMatch(/<meta name="robots" content="[^"]*noindex/);
    expect(html, path).not.toContain('rel="canonical"');
  }
});

for (const lang of ["en", "tr"]) {
  test(`how it works on a phone: the picture leaves with the last step's words (${lang})`, async ({
    page,
  }) => {
    for (const [width, height] of [
      [390, 664],
      [402, 740],
      [412, 860],
      [667, 375],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto(`/how-it-works?lang=${lang}`);
      await widerText(page);
      const figure = page.locator(".close-steps-sticky");
      const step = page.getByTestId("close-step-3");
      const words = step.locator(".close-step-body");
      const at = `${String(width)}x${String(height)}`;
      // Again from the scroll if fonts or pictures still moved the page after it.
      const wordsEnd = async (under: number) => {
        const box = await figure.boundingBox();
        if (!box) throw new Error("no picture");
        await words.evaluate(
          (el, y) => {
            window.scrollBy({ top: el.getBoundingClientRect().bottom - y, behavior: "instant" });
          },
          box.y + box.height + under,
        );
      };
      const quick = { timeout: 1000 };
      await expect(async () => {
        // Half of the words still stand under the picture: it is whole, and stays with them.
        await wordsEnd(90);
        await expect(figure, at).toHaveCSS("opacity", "1", quick);
      }).toPass();
      await expect(async () => {
        // The last line has gone behind it: so has the picture, and the next section is there.
        await wordsEnd(-20);
        await expect(figure, at).toHaveCSS("opacity", "0", quick);
        await expect(page.locator("#time-title"), at).toBeInViewport(quick);
      }).toPass();
    }
  });
}
