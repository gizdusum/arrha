import { devices, expect, test, type Page } from "@playwright/test";
import { openApprovalSheet, settled } from "./helpers/wallet";

/**
 * The iPhone Face ID test of 24 Dec 2026 (docs/sealed-fixes.md). iOS Safari itself is not in this
 * suite, so the first test pins what was wrong there: the browser must not restore a scroll while
 * the approval's dialog hands its history entry back.
 */
test.use({
  viewport: { width: 402, height: 740 },
  userAgent: devices["iPhone 15"].userAgent,
  hasTouch: true,
  isMobile: true,
});

const restoration = (page: Page) => page.evaluate(() => window.history.scrollRestoration);

async function openWallet(guest: Page, link = "/wallet") {
  await guest.goto(link);
  await guest.getByRole("button", { name: /demo wallet|Demo cüzdanı/ }).click();
  await expect(guest.getByTestId("balances")).toBeVisible();
}

async function createRequest(page: Page, amount: string): Promise<string> {
  await page.goto("/merchant");
  await page.getByLabel("Amount ($, test USDC)", { exact: true }).fill(amount);
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  await expect(page.getByTestId("share-link")).toHaveValue(/\/wallet\?hold=/);
  return page.getByTestId("share-link").inputValue();
}

test("after an approval the page stays at its receipt: no old scroll is restored over it", async ({
  page,
  context,
}) => {
  const link = await createRequest(page, "20");
  const guest = await context.newPage();
  await openWallet(guest, link);
  const sheet = await openApprovalSheet(guest);
  expect(await restoration(guest)).toBe("manual");
  await sheet.getByRole("button", { name: "Approve hold", exact: true }).click();
  const receipt = guest.getByTestId("wallet-receipt");
  await expect(receipt).toContainText("$20");
  await guest.waitForTimeout(400);
  expect(await restoration(guest)).toBe("manual");
  const bar = await guest.locator(".topbar").boundingBox();
  const top = (await receipt.boundingBox())?.y ?? -1;
  expect(top).toBeGreaterThanOrEqual((bar?.height ?? 0) - 1);
  expect(top).toBeLessThan((bar?.height ?? 0) + 60);
  // The next tap gives the page its own way back; the menu, which has links, never takes it.
  await guest.getByTestId("app-more").click();
  await expect(guest.locator("dialog[open]")).toHaveCount(1);
  expect(await restoration(guest)).toBe("auto");
});

for (const lang of ["en", "tr"]) {
  test(`money kept by other holds: the sheet says until when, and the way out (${lang})`, async ({
    page,
    context,
  }) => {
    const first = await createRequest(page, "70");
    const guest = await context.newPage();
    await openWallet(guest, first);
    const sheet = await openApprovalSheet(guest);
    await sheet.getByRole("button", { name: "Approve hold", exact: true }).click();
    await expect(guest.getByTestId("balances")).toContainText("$180");
    const second = new URL(await createRequest(page, "200"));
    second.searchParams.set("lang", lang);
    await guest.goto(second.toString());
    await guest
      .getByRole("button", { name: lang === "tr" ? "İncele ve onayla" : "Review and approve" })
      .click();
    const said = guest.getByTestId("sheet-shortfall");
    await expect(said).toContainText(
      lang === "tr"
        ? "Paranızın 70 $ kadarı başka ön provizyonlarda."
        : "Other holds keep $70 of your money.",
    );
    await expect(said).toContainText(
      lang === "tr" ? "daha düşük bir tutar isteyin" : "for a smaller amount",
    );
  });
}

// Safari's page zoom leaves a 402 px phone 322 px at 125% and 268 px at 150%.
for (const width of [250, 268, 322]) {
  test(`the header is whole and nothing in it overlaps at ${String(width)} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 580 });
    for (const path of ["/wallet", "/app/demo", "/safety", "/", "/how-it-works"]) {
      for (const lang of ["en", "tr"]) {
        await page.goto(`${path}?lang=${lang}`);
        // Nothing widens the page, or the bar and the menu would be cut at its edge.
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
          `${path} ${lang}`,
        ).toBe(width);
        const bar = page.locator(".topbar-inner");
        const boxes = await bar.evaluate((el) =>
          Array.from(
            el.querySelectorAll(
              ".wordmark-mark, .wordmark > span, .badge-net, button, .site-nav a",
            ),
          )
            .map((e) => e.getBoundingClientRect())
            .filter((r) => r.width > 2 && r.height > 2)
            .map((r) => [r.left, r.right] as const)
            .sort((a, b) => a[0] - b[0]),
        );
        expect(boxes.length).toBeGreaterThanOrEqual(4);
        boxes.forEach(([left, right], i) => {
          expect(left, `${path} ${lang}`).toBeGreaterThanOrEqual(boxes[i - 1]?.[1] ?? 0);
          expect(right, `${path} ${lang}`).toBeLessThanOrEqual(width);
        });
      }
    }
    await page.getByTestId("menu-button").click();
    const app = page.getByTestId("menu-sheet").locator('a[href="/app"]');
    await (width < 311 ? expect(app).toBeVisible() : expect(app).toBeHidden());
  });
}

test("a demo reload whose scripts never come is not blank for good", async ({ page }) => {
  await page.goto("/app/demo");
  await page.getByRole("button", { name: "Start at the front desk", exact: true }).click();
  await expect(page.getByRole("button", { name: /Ask to hold/ })).toBeVisible();
  await page.route(/\/_next\/.*\.js/, (route) => route.abort());
  await page.reload({ waitUntil: "commit" });
  const story = page.getByTestId("story");
  await expect(story).toBeHidden();
  await expect(story).toBeVisible({ timeout: 10_000 });
});

test("Arri's top point is not cut, and scene words have no outline inside their letters", async ({
  page,
}) => {
  for (const path of ["/how-it-works", "/use-cases"]) {
    await page.goto(path);
    const arri = page.locator('.hs-near .arri[data-framing="closeup"]').first();
    await expect(arri).toHaveCSS("overflow", "visible");
    await expect(page.locator(".kword-ch").first()).toHaveCSS("-webkit-text-stroke-width", "0px");
  }
});

// The retest of the live site the same evening.
for (const [name, width, height] of [
  ["upright", 402, 740],
  ["on its side", 844, 390],
] as const) {
  test(`How it works: the picture stays through the three steps, phone ${name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/how-it-works");
    const figure = page.locator(".close-steps-sticky");
    const quick = { timeout: 1000 };
    for (const n of [1, 2, 3]) {
      // Again from the scroll if fonts or pictures still moved the page after it.
      await expect(async () => {
        // The step in its reading place, the picture beside or above it.
        await page.getByTestId(`close-step-${String(n)}`).evaluate((el) => {
          const r = el.getBoundingClientRect();
          const line = window.innerWidth < 720 ? 0.72 : 0.45;
          window.scrollTo({
            top: r.top + window.scrollY + r.height / 2 - window.innerHeight * line,
            behavior: "instant",
          });
        });
        await expect(page.getByTestId(`close-step-${String(n)}`)).toHaveAttribute(
          "data-active",
          "",
          quick,
        );
        await expect(figure).toHaveCSS("opacity", "1", quick);
        const box = await figure.boundingBox();
        const arri = await figure.locator("svg.arri").boundingBox();
        // Whole on the screen, and inside its own box: never on the words.
        expect(box && box.y + box.height).toBeLessThanOrEqual(height);
        expect(arri && box && arri.y + arri.height).toBeLessThanOrEqual(
          (box?.y ?? 0) + (box?.height ?? 0) + 1,
        );
      }).toPass();
    }
    // It leaves with the last step, before the next section comes under the bar.
    await page.locator(".close-steps").evaluate((el) => {
      window.scrollTo({
        top: el.getBoundingClientRect().bottom + window.scrollY - 80,
        behavior: "instant",
      });
    });
    await expect(figure).toHaveCSS("opacity", "0");
  });
}

test("the desk's step names are whole at Safari's 150% text, in Turkish", async ({ page }) => {
  await page.setViewportSize({ width: 268, height: 580 });
  await page.goto("/merchant?lang=tr");
  const names = page.locator(".flow-steps-name");
  await expect(names).toHaveCount(4);
  const boxes = await names.evaluateAll((els) =>
    els.map((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const r = range.getBoundingClientRect();
      return [r.left, r.right] as const;
    }),
  );
  boxes.forEach(([left, right], i) => {
    expect(left).toBeGreaterThanOrEqual(boxes[i - 1]?.[1] ?? 0);
    expect(right).toBeLessThanOrEqual(268);
  });
});

for (const lang of ["en", "tr"]) {
  test(`the held-money notice is not cut by the sheet's buttons (${lang})`, async ({
    page,
    context,
  }) => {
    const first = await createRequest(page, "70");
    const guest = await context.newPage();
    await openWallet(guest, first);
    const sheet = await openApprovalSheet(guest);
    await sheet.getByRole("button", { name: "Approve hold", exact: true }).click();
    await expect(guest.getByTestId("balances")).toContainText("$180");
    const second = new URL(await createRequest(page, "200"));
    second.searchParams.set("lang", lang);
    await guest.goto(second.toString());
    await guest
      .getByRole("button", { name: lang === "tr" ? "İncele ve onayla" : "Review and approve" })
      .click();
    await expect(guest.getByTestId("sheet-shortfall")).toBeVisible();
    // Fonts differ between systems: the second round has wider letters and taller lines.
    for (const text of ["normal", "wide"]) {
      if (text === "wide") {
        await guest.evaluate(() => {
          const wide = new CSSStyleSheet();
          wide.replaceSync(
            "body * { letter-spacing: 0.04em !important; }" +
              ".gw-sheet :is(p, dt, dd, button) { line-height: 1.65 !important; }",
          );
          document.adoptedStyleSheets.push(wide);
        });
      }
      for (const [width, height] of [
        [390, 664],
        [402, 630],
        [412, 732],
        [844, 390],
      ] as const) {
        const at = `${width}x${height}, ${text} text`;
        await guest.setViewportSize({ width, height });
        // Turning the phone plays the sheet's opening slide again.
        await settled(guest.getByTestId("approval-sheet"));
        const seen = await guest.getByTestId("approval-sheet").evaluate((el) => {
          const box = (of: Element | null) => of?.getBoundingClientRect() ?? new DOMRect();
          const notice = box(el.querySelector(".sheet-shortfall"));
          const foot = box(el.querySelector(".gw-sheet-foot"));
          return {
            // Above the buttons on a phone held upright, under them on one held sideways.
            clear: notice.bottom <= foot.top || notice.top >= foot.bottom,
            noticeEnd: notice.bottom,
            buttonsEnd: foot.bottom,
            buttonsTop: foot.top,
            hidden: el.scrollHeight - el.clientHeight,
          };
        });
        expect(seen.clear, `notice clear of the buttons at ${at}`).toBe(true);
        expect(seen.noticeEnd, `notice on the screen at ${at}`).toBeLessThanOrEqual(height);
        expect(seen.buttonsTop, `buttons on the screen at ${at}`).toBeGreaterThanOrEqual(0);
        expect(seen.buttonsEnd, `buttons on the screen at ${at}`).toBeLessThanOrEqual(height);
        expect(seen.hidden, `nothing left to scroll to at ${at}`).toBeLessThanOrEqual(0);
      }
    }
  });
}
