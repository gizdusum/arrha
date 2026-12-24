import { expect, test, type Page } from "@playwright/test";

/** What the iPhone-size test of 24 Dec 2026 found on the live site (docs/sealed-fixes.md). */
test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });

const LANGS = ["en", "tr"] as const;

async function createRequest(page: Page): Promise<string> {
  await page.goto("/merchant");
  await page.getByLabel("Amount ($, test USDC)", { exact: true }).fill("20");
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  await expect(page.getByTestId("share-link")).toHaveValue(/\/wallet\?hold=/);
  return page.getByTestId("share-link").inputValue();
}

test.describe("a request that ran out", () => {
  test("closes on the open page of a guest without a wallet, with its date the next day", async ({
    page,
    context,
  }) => {
    const link = await createRequest(page);
    const guest = await context.newPage();
    await guest.clock.install();
    await guest.goto(link);
    await expect(guest.getByTestId("wallet-request")).toBeVisible();
    await expect(guest.getByText("Open your wallet to answer")).toBeVisible();

    await guest.clock.fastForward("49:00:00");
    await expect(guest.getByRole("heading", { name: "This request is closed" })).toBeVisible();
    await expect(guest.getByTestId("wallet-request")).toHaveCount(0);
    const next = guest.getByTestId("closed-request-next");
    await expect(next).toContainText(/^Ended \w{3} \d{1,2} \w{3}( \d{4})? at \d\d:\d\d\. /);
    await expect(next).toContainText("Ask the merchant for a new link or QR code.");
    // A wallet can still be opened, for its own sake.
    await expect(
      guest.getByRole("heading", { name: "Open your wallet", exact: true }),
    ).toBeVisible();
    await expect(guest.getByText("Open your wallet to answer")).toHaveCount(0);

    // Opened late: the same, in Turkish.
    await guest.goto(`${link}&lang=tr`);
    await expect(guest.getByRole("heading", { name: "Bu istek kapandı" })).toBeVisible();
    await expect(guest.getByTestId("closed-request-next")).toContainText(
      "İşletmeden yeni bir bağlantı ya da QR kod isteyin.",
    );
  });

  test("closes for a signed-in guest too", async ({ page, context }) => {
    const link = await createRequest(page);
    const guest = await context.newPage();
    await guest.clock.install();
    await guest.goto(link);
    await guest.getByRole("button", { name: /demo wallet/ }).click();
    await expect(guest.getByRole("button", { name: "Review and approve" })).toBeVisible();
    await guest.clock.fastForward("49:00:00");
    await expect(guest.getByRole("heading", { name: "This request is closed" })).toBeVisible();
    await expect(guest.getByRole("button", { name: "Review and approve" })).toHaveCount(0);
  });
});

test("only an address that names a request can hold a broken request link", async ({ page }) => {
  const refused = page.getByText(/This hold request link is not valid|bağlantısı geçerli değil/);
  for (const query of ["?lang=en", "?lang=tr", "?handoff=h1.x", "?utm_source=mail"]) {
    await page.goto(`/wallet${query}`);
    await expect(page.getByRole("button", { name: /demo wallet|demo cüzdan/i })).toBeVisible();
    // Long enough for the page to have tried the address.
    await page.waitForTimeout(600);
    await expect(refused, query).toHaveCount(0);
  }
  for (const query of ["?hold=nothing", "?req=garbage", "?req=", "?req=garbage&lang=tr"]) {
    await page.goto(`/wallet${query}`);
    await expect(refused, query).toBeVisible();
  }
});

/** Every phone width the finding named, and the ones around it. */
const WIDTHS = [320, 360, 375, 393, 412, 430] as const;

test.describe("How it works, on the real screens", () => {
  for (const lang of LANGS) {
    test(`the step names have room on every phone (${lang})`, async ({ page }) => {
      await page.goto(`/how-it-works?lang=${lang}`);
      const stage = page.getByTestId("hold-stage");
      // Motion on: its pause button shares the controls with the steps.
      await expect(stage.getByTestId("motion-toggle")).toBeVisible();
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 780 });
        const m = await stage.evaluate((el) => {
          const text = (n: Element) => {
            const r = document.createRange();
            r.selectNodeContents(n);
            return r.getBoundingClientRect();
          };
          const pause = el.querySelector("[data-testid=motion-toggle]");
          const phone = el.querySelector(".stage-phone");
          if (!pause || !phone) throw new Error("the stage's controls and the guest's phone");
          const boxes = [...[...el.querySelectorAll(".stage-step-name")].map(text), text(pause)];
          const gaps: number[] = [];
          boxes.forEach((a, i) => {
            for (const b of boxes.slice(i + 1)) {
              const x = Math.max(a.left, b.left) - Math.min(a.right, b.right);
              const y = Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom);
              gaps.push(Math.max(x, y));
            }
          });
          return {
            gap: Math.min(...gaps),
            left: Math.min(...boxes.map((b) => b.left)),
            right: Math.max(...boxes.map((b) => b.right)),
            phone: phone.getBoundingClientRect().right,
          };
        });
        expect(m.gap, `step names at ${width}`).toBeGreaterThanOrEqual(4);
        expect(m.left, `left edge at ${width}`).toBeGreaterThanOrEqual(0);
        expect(m.right, `right edge at ${width}`).toBeLessThanOrEqual(width);
        expect(m.phone, `the guest's phone at ${width}`).toBeLessThanOrEqual(width);
      }
    });

    test(`the desk card shows both lines of its last step (${lang})`, async ({ page }) => {
      // Reduced motion rests on the last step: "Charged $140" and "Released $60".
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(`/how-it-works?lang=${lang}`);
      await expect(page.getByTestId("hold-stage")).toHaveAttribute("data-step", "3");
      const desk = page.locator(".stage-laptop");
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 780 });
        const cut = await desk.evaluate((el) => el.scrollHeight - el.clientHeight);
        expect(cut, `at ${width}`).toBeLessThanOrEqual(0);
      }
    });
  }
});

test.describe("the pause control on a phone", () => {
  for (const paused of [false, true]) {
    test(`the landing's first still is clear of the bar and the pause (${paused ? "paused" : "reduced motion"})`, async ({
      page,
    }) => {
      if (paused) await page.addInitScript(() => localStorage.setItem("arrha-motion", "paused"));
      else await page.emulateMedia({ reducedMotion: "reduce" });
      for (const lang of LANGS) {
        await page.goto(`/?lang=${lang}`);
        const frame = page.locator(".st-still-frame").first();
        await expect(frame).toBeVisible();
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: 667 });
          const top = (await frame.boundingBox())?.y ?? 0;
          const bar = await page.locator(".topbar").boundingBox();
          const pause = await page.getByTestId("motion-switch").boundingBox();
          expect(top, `under the bar at ${width}`).toBeGreaterThan(
            (bar?.y ?? 0) + (bar?.height ?? 999),
          );
          expect(top, `under the pause at ${width}`).toBeGreaterThan(
            (pause?.y ?? 0) + (pause?.height ?? 999),
          );
        }
      }
    });
  }

  for (const path of [
    "/",
    "/how-it-works",
    "/use-cases",
    "/safety",
    "/ledger",
    "/developers",
    "/faq",
    "/brand",
    "/roadmap",
    "/privacy",
    "/terms",
    "/no-such-page",
  ]) {
    test(`${path}: it covers no text, scrolls away, and stays in the menu`, async ({ page }) => {
      for (const lang of LANGS) {
        await page.goto(`${path}?lang=${lang}`);
        const pause = page.getByTestId("motion-switch");
        for (const text of ["as it is", "wide"]) {
          // A phone or a computer with a wider font (Linux in CI) sets the same words wider.
          if (text === "wide") {
            await page.evaluate(() => {
              const wide = new CSSStyleSheet();
              wide.replaceSync("body * { letter-spacing: 0.1em !important; }");
              document.adoptedStyleSheets.push(wide);
            });
          }
          for (const width of [320, 375, 412]) {
            await page.setViewportSize({ width, height: 667 });
            await expect(pause).toBeInViewport();
            const covered = await pause.evaluate((el) => {
              const b = el.getBoundingClientRect();
              const main = document.querySelector("main");
              const hit: string[] = [];
              const walk = document.createTreeWalker(main ?? document.body, NodeFilter.SHOW_TEXT);
              for (let n = walk.nextNode(); n; n = walk.nextNode()) {
                const p = n.parentElement;
                if (!n.textContent?.trim() || !p || p.closest(".sr-only, svg")) continue;
                const r = document.createRange();
                r.selectNodeContents(n);
                for (const t of r.getClientRects()) {
                  if (t.width === 0 || t.right <= b.left || t.left >= b.right) continue;
                  if (t.bottom > b.top && t.top < b.bottom) hit.push(n.textContent.trim());
                }
              }
              return hit;
            });
            expect(covered, `${lang} at ${width}, ${text}`).toEqual([]);
          }
        }
        await page.evaluate(() => window.scrollTo({ top: 500, behavior: "instant" }));
        await expect(pause).not.toBeInViewport();
      }
      // Still one tap from anywhere: the menu in the bar has the same control.
      await page.getByTestId("menu-button").click();
      const inMenu = page.getByTestId("menu-motion-switch");
      await expect(inMenu).toHaveAccessibleName("Hareketi duraklat");
      await inMenu.click();
      await expect(inMenu).toHaveAccessibleName("Hareketi oynat");
      await expect(page.locator("html")).toHaveAttribute("data-motion", "paused");
      await inMenu.click();
      await expect(page.locator("html")).not.toHaveAttribute("data-motion", "paused");
    });
  }
});

test("a ledger row keeps its whole link inside the card on every phone", async ({ page }) => {
  const item = (i: number, kind: string, more: object = {}) => ({
    id: `e${String(i)}`,
    kind,
    amount: "600000000",
    account: "C".padEnd(56, "A"),
    merchant: "G".padEnd(56, "B"),
    at: "2026-12-24T09:33:00Z",
    txHash: "ab".repeat(32),
    ...more,
  });
  await page.route("**/api/chain/ledger", (route) =>
    route.fulfill({
      json: {
        ok: true,
        fetchedAt: "2026-12-24T09:34:00Z",
        items: [
          item(1, "release"),
          item(2, "capture", { remaining: "600000000" }),
          item(3, "hold"),
        ],
      },
    }),
  );
  for (const lang of LANGS) {
    await page.goto(`/ledger?lang=${lang}`);
    const feed = page.getByTestId("ledger-feed");
    await expect(feed).toHaveAttribute("data-state", "ready");
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 667 });
      const rows = await feed.locator(".feed-row").evaluateAll((els) =>
        els.map((el) => {
          const box = (s: string) => {
            const n = el.querySelector(s);
            if (!n) throw new Error(s);
            return n.getBoundingClientRect();
          };
          const link = box(".tx-link");
          return {
            room: el.getBoundingClientRect().right - parseFloat(getComputedStyle(el).paddingRight),
            right: Math.max(link.right, box(".tx-link svg, .tx-link > :last-child").right),
            gap: link.left - box(".feed-time").right,
          };
        }),
      );
      expect(rows).toHaveLength(3);
      for (const r of rows) {
        expect(r.right, `${lang} at ${width}`).toBeLessThanOrEqual(r.room + 0.5);
        expect(r.gap, `${lang} at ${width}, beside the time`).toBeGreaterThanOrEqual(4);
      }
    }
  }
});

test("the pause is a 44 px target on a touch screen", async ({ page }) => {
  await page.goto("/privacy");
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    const box = await page.getByTestId("motion-switch").boundingBox();
    expect(Math.min(box?.width ?? 0, box?.height ?? 0), `at ${width}`).toBeGreaterThanOrEqual(44);
  }
});

test("the footer's links are 44 px targets, and its lists stay short", async ({ page }) => {
  for (const lang of LANGS) {
    await page.goto(`/privacy?lang=${lang}`);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      const m = await page.locator("footer").evaluate((el) => ({
        small: [...el.querySelectorAll("a")]
          .filter((a) => a.getBoundingClientRect().height < 44)
          .map((a) => a.textContent),
        lists: el.querySelector(".footer-cols")?.getBoundingClientRect().height ?? 999,
      }));
      expect(m.small, `${lang} at ${width}`).toEqual([]);
      // 362 px with the 32 px links they had, 430 px now.
      expect(m.lists, `${lang} at ${width}`).toBeLessThan(440);
    }
  }
});
