import { devices, expect, test, type Locator, type Page } from "@playwright/test";
import { LOCALE_COOKIE } from "../src/lib/i18n/locale";
import { openApprovalSheet, settled } from "./helpers/wallet";

/** The last look at the phone screens, 25 Dec 2026 (docs/sealed-fixes.md). */
test.use({
  viewport: { width: 402, height: 780 },
  userAgent: devices["iPhone 15 Pro"].userAgent,
  hasTouch: true,
  isMobile: true,
});

async function createRequest(page: Page, amount: string): Promise<string> {
  await page.goto("/merchant");
  await page.getByLabel("Amount ($, test USDC)", { exact: true }).fill(amount);
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  await expect(page.getByTestId("share-link")).toHaveValue(/\/wallet\?hold=/);
  return page.getByTestId("share-link").inputValue();
}

/** The guest's page with a $20 request open. */
async function openRequest(page: Page): Promise<void> {
  const link = await createRequest(page, "20");
  await page.goto(link);
  await page.getByRole("button", { name: /demo wallet/ }).click();
  await expect(page.getByTestId("wallet-request")).toBeVisible();
}

test("one tap on the approval receipt's × puts it away", async ({ page }) => {
  await openRequest(page);
  // As on the network: the request is read as being approved while the approval is on its way,
  // and the read that shows the hold comes after the approval's own answer.
  await page.evaluate(() => {
    window.localStorage.setItem("arrha.mock-latency", "1200");
    window.localStorage.setItem("arrha.mock-read-latency", "400");
  });
  const sheet = await openApprovalSheet(page);
  await sheet.getByRole("button", { name: "Approve hold", exact: true }).click();
  const receipt = page.getByTestId("wallet-receipt");
  await expect(receipt).toContainText("$20");
  await expect(page.getByRole("heading", { name: "Active holds (1)" })).toBeVisible();
  await receipt.getByRole("button", { name: "Dismiss" }).click();
  await expect(receipt).toHaveCount(0);
});

/** The guided demo up to the desk's charge screen, with $200 held. */
async function demoCharge(page: Page): Promise<void> {
  await page.goto("/app/demo");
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

/**
 * Everything the page ever showed that matches `wrong`, from now on: a line that stands for a
 * second between two steps is what this is about, and a plain look could miss it.
 */
async function watchFor(page: Page, wrong: string): Promise<() => Promise<string[]>> {
  await page.evaluate((source) => {
    const w = window as unknown as { __wrong: string[] };
    w.__wrong = [];
    const look = () => {
      const hit = new RegExp(source).exec(document.querySelector("main")?.innerText ?? "");
      if (hit) w.__wrong.push(hit[0]);
    };
    new MutationObserver(look).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }, wrong);
  return () => page.evaluate(() => (window as unknown as { __wrong: string[] }).__wrong);
}

/** As on the network: each of the charge's two transactions takes a moment, and so does a read. */
const slowNetwork = (page: Page) =>
  page.evaluate(() => {
    window.localStorage.setItem("arrha.mock-latency", "1500");
    window.localStorage.setItem("arrha.mock-read-latency", "400");
  });

for (const lang of ["en", "tr"] as const) {
  test(`the demo's desk never offers the rest while the final charge runs, ${lang}`, async ({
    page,
  }) => {
    await demoCharge(page);
    if (lang === "tr") {
      await page.context().addCookies([{ name: LOCALE_COOKIE, value: "tr", url: page.url() }]);
      await page.reload();
      await expect(page.getByTestId("story-approved")).toBeVisible();
    }
    await slowNetwork(page);
    const seen = await watchFor(
      page,
      lang === "tr" ? "60\\s\\$ (sizin|h)[^.]*bloke" : "\\$60 is[^.]*held",
    );
    await page.locator(".demo-money input").fill("140");
    await page.locator(".demo-foot .gw-big-btn").click();
    await page.getByTestId("confirm-action").locator(".btn-primary").click();
    // The charge itself has landed by now; the rest is not released yet.
    await expect(page.getByTestId("story-approved")).toContainText(
      lang === "tr" ? "200 $" : "$200",
    );
    await expect(page.getByTestId("story-charged")).toBeVisible();
    expect(await seen()).toEqual([]);
  });
}

test("the front desk never offers the rest while the final charge runs", async ({ page }) => {
  await openRequest(page);
  const sheet = await openApprovalSheet(page);
  await sheet.getByRole("button", { name: "Approve hold", exact: true }).click();
  await expect(page.getByTestId("wallet-receipt")).toBeVisible();
  await page.goto("/merchant");
  const row = page.getByTestId("merchant-hold").first();
  await expect(row).toContainText("$20 held");
  await slowNetwork(page);
  const seen = await watchFor(page, "\\$6 held");
  await row.getByLabel("Amount to charge ($, test USDC)").fill("14");
  await row.getByRole("button", { name: "Charge", exact: true }).click();
  await row.getByRole("button", { name: /^Charge \$14/ }).click();
  await expect(row.getByTestId("outcome")).toHaveText("Charged $14 · released $6");
  expect(await seen()).toEqual([]);
});

test("home: a request whose time is over no longer waits for the guest", async ({ page }) => {
  await page.clock.install();
  await createRequest(page, "20");
  await page.goto("/app");
  const list = page.getByTestId("recent-holds");
  await expect(list).toContainText("Waiting for the guest");
  // On the network nothing closes such a request, so no read ever says that it is over.
  await page.evaluate(() => {
    window.localStorage.setItem("arrha.mock-read-latency", "2000000000");
  });
  await page.clock.fastForward(8 * 24 * 60 * 60 * 1000);
  await expect(list).toContainText("Expired");
  await expect(list).not.toContainText("Waiting for the guest");
});

test("an error and a filled-in amount follow a change of language", async ({ page }) => {
  await openRequest(page);
  const sheet = await openApprovalSheet(page);
  await sheet.getByRole("button", { name: "Approve hold", exact: true }).click();
  await expect(page.getByTestId("wallet-receipt")).toBeVisible();
  await page.goto("/merchant");
  // A charge that keeps the hold open, so that what is left has cents.
  const row = page.getByTestId("merchant-hold").first();
  await row.getByLabel("Amount to charge ($, test USDC)").fill("4.50");
  await row.getByLabel("Release the rest").uncheck();
  await row.getByRole("button", { name: "Charge", exact: true }).click();
  await row.getByRole("button", { name: /^Charge \$4/ }).click();
  const field = row.locator("input[inputmode=decimal]");
  await expect(field).toHaveValue("15.50");
  await page.getByRole("button", { name: "Türkçeye geç" }).click();
  await expect(field).toHaveValue("15,50");
  // What the merchant typed stays as typed.
  await field.fill("7");
  await page.getByRole("button", { name: "Switch to English" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(field).toHaveValue("7");

  await page.goto("/wallet");
  const panel = page.getByTestId("send-panel");
  await panel.locator("button[aria-expanded]").click();
  const to = page.getByLabel("Send to (Stellar address)");
  await to.fill("X");
  await to.blur();
  const error = page.getByTestId("send-to-error");
  await panel.getByRole("button", { name: "Max", exact: true }).click();
  const amount = panel.locator("input[inputmode=decimal]");
  const max = await amount.inputValue();
  expect(max).toMatch(/\.\d\d$/);
  await expect(error).toHaveText("A Stellar address starts with G or C.");
  await page.getByRole("button", { name: "Türkçeye geç" }).click();
  await expect(error).toHaveText(/G ya da C ile başlar/);
  await expect(amount).toHaveValue(max.replace(".", ","));
});

test("the desk's openers are underlined, as the app's others are", async ({ page }) => {
  await createRequest(page, "20");
  const underlined = (l: Locator) => expect(l).toHaveCSS("text-decoration-line", "underline");
  await underlined(page.getByTestId("merchant-hold").first().locator("summary").first());
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await underlined(page.locator("summary", { hasText: "Name shown to the guest" }));
});

test("the demo-only box keeps its top line under the charge question", async ({ page }) => {
  await demoCharge(page);
  await page.locator(".demo-money input").fill("140");
  await page.locator(".demo-foot .gw-big-btn").click();
  const question = page.getByTestId("confirm-action");
  await expect(question).toBeVisible();
  await settled(question);
  // The question paints the page's colour this far below itself, over whatever is there.
  const painted = await question.evaluate((el) => {
    const px = (
      /(-?[\d.]+)px (-?[\d.]+)px (-?[\d.]+)px (-?[\d.]+)px/.exec(getComputedStyle(el).boxShadow) ??
      []
    )
      .slice(1)
      .map(Number);
    return (px[1] ?? 0) + (px[3] ?? 0);
  });
  expect(painted).toBeGreaterThan(0);
  const gap = await page.evaluate(() => {
    const box = (s: string) => document.querySelector(s)?.getBoundingClientRect();
    window.scrollTo(0, document.documentElement.scrollHeight);
    return (box(".demo-box")?.top ?? 0) - (box(".confirm-action")?.bottom ?? 0);
  });
  expect(gap).toBeGreaterThan(painted - 0.5);
});

const atDawn = (page: Page) =>
  page.addInitScript(() => {
    window.localStorage.setItem("arrha-theme", "dawn");
  });

test("dawn: the step numbers of how it works are in the gold ink", async ({ page }) => {
  await atDawn(page);
  await page.goto("/how-it-works");
  // --amber at dawn, 7:1 on the paper; the yellow was 1.6:1.
  await expect(page.locator(".close-step-n").first()).toHaveCSS("color", "rgb(107, 80, 0)");
});

for (const height of [664, 780]) {
  test(`dawn: Arri stays off the wordmark and its light off the slogan, ${String(height)} px high`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height });
    await atDawn(page);
    await page.goto("/");
    const stage = page.locator(".st-stage[data-live]");
    await expect(stage).toBeVisible();
    // How far down the last letter's line the picture's box ends. Its lowest tip is above the
    // box's edge, and the letter starts at about 0.4 of its line: up to 0.6 nothing touches.
    const reach = () =>
      stage.evaluate((s) => {
        const glass = s.querySelector(".ha-move")?.getBoundingClientRect();
        const letters = s.querySelectorAll(".st-letter");
        const last = letters[4]?.getBoundingClientRect();
        return glass && last ? (glass.bottom - last.top) / last.height : 9;
      });
    await expect.poll(reach).toBeLessThan(0.6);
    // The light on the water has no dark ripple lines, which struck the slogan through.
    const sea = stage.locator(".ha-sea");
    await expect(sea).not.toHaveCSS("background-image", /repeating-linear-gradient/);
  });
}

test("dawn: the quay in a page's head is a faint shade, not a white block", async ({ page }) => {
  await atDawn(page);
  await page.goto("/how-it-works");
  const fill = (part: string) =>
    page
      .locator(part)
      .first()
      .evaluate((el) => getComputedStyle(el).fill);
  // Seen through: "color(srgb … / 0.16)". The water is the page's own sea.
  expect(await fill(".hs-skyline")).toMatch(/\/ 0\.\d+\)$/);
  expect(await fill(".hs-water rect")).toBe("rgba(0, 0, 0, 0)");
});

for (const press of ["mouse", "finger"] as const) {
  test(`Send with a bad address: the first tap on Max and on Send counts (${press})`, async ({
    page,
  }) => {
    await page.goto("/wallet");
    await page.getByRole("button", { name: /demo wallet/ }).click();
    await expect(page.getByTestId("balances")).toBeVisible();
    const panel = page.getByTestId("send-panel");
    await panel.locator("button[aria-expanded]").click();
    const to = page.getByLabel("Send to (Stellar address)");
    const error = page.getByTestId("send-to-error");
    // Where the button is when the finger comes down; no waiting for it to stand still.
    const tap = async (l: Locator) => {
      await l.scrollIntoViewIfNeeded();
      const b = await l.boundingBox();
      if (!b) throw new Error("not on the page");
      const at = [b.x + b.width / 2, b.y + b.height / 2] as const;
      if (press === "finger") return page.touchscreen.tap(...at);
      await page.mouse.move(...at);
      await page.mouse.down();
      // A slow press: nothing may move until it is over.
      await page.waitForTimeout(600);
      await expect(error).toHaveCount(0);
      await page.mouse.up();
    };
    await to.fill("X");
    await tap(panel.getByRole("button", { name: "Max", exact: true }));
    await expect(panel.locator("input[inputmode=decimal]")).toHaveValue(/^\d/);
    await expect(error).toBeVisible();

    await to.fill("XY");
    await expect(error).toHaveCount(0);
    await tap(panel.locator("button[type=submit]"));
    // Send itself takes the focus back to the address; leaving the field does not.
    await expect(to).toBeFocused();
    await expect(error).toBeVisible();
  });
}

test("a failed decline's message follows a change of language", async ({ page }) => {
  await openRequest(page);
  await page.getByRole("button", { name: "Türkçeye geç" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "tr");
  await page.evaluate(() => {
    // The language is kept in a cookie, so refusing every save touches only the decline.
    Storage.prototype.setItem = () => {
      throw new Error("Hold not found");
    };
  });
  await page.getByRole("button", { name: "Reddet", exact: true }).click();
  await page.getByRole("button", { name: "İsteği reddet", exact: true }).click();
  await expect(page.getByText("Ön provizyon bulunamadı. İstek hâlâ açık.")).toBeVisible();
  await page.getByRole("button", { name: "Switch to English" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByText("Hold not found. The request is still open.")).toBeVisible();
});
