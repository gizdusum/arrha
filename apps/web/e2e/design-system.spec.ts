import { expect, test, type Page } from "@playwright/test";

/**
 * Opens /design-system and waits until React has hydrated it. On a cold dev server the HTML
 * arrives long before the handlers, and a click or key press sent in between is lost.
 */
async function openDesignSystem(page: Page) {
  await page.goto("/design-system");
  await expect(page.getByTestId("ds-root")).toHaveAttribute("data-ready", "true", {
    timeout: 30_000,
  });
}

test("skip link is first in tab order and moves focus to the main content", async ({ page }) => {
  await page.goto("/wallet");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main")).toBeFocused();
});

test("the nav marks the current page", async ({ page }) => {
  await page.goto("/merchant");
  const nav = page.getByRole("navigation", { name: "Beta app" });
  await expect(nav.getByRole("link", { name: "Front desk" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(nav.getByRole("link", { name: "Guest wallet" })).not.toHaveAttribute(
    "aria-current",
    /.*/,
  );
});

test("the top bar stays on one row on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/wallet");
  const bar = await page.locator(".topbar-inner").boundingBox();
  expect(bar?.height ?? 0).toBeLessThanOrEqual(64);
});

test.describe("a reader in another time zone than the server", () => {
  // Both ends of the clock: at least one of them is not the zone this machine's server runs in.
  for (const timezoneId of ["Pacific/Kiritimati", "America/Los_Angeles"]) {
    test(`times are the reader's, and the page hydrates cleanly (${timezoneId})`, async ({
      browser,
    }) => {
      const context = await browser.newContext({ timezoneId });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await openDesignSystem(page);
      const time = page.getByTestId("ds-receipt").locator("time").first();
      const at = (await time.getAttribute("datetime")) ?? "";
      const local = new Intl.DateTimeFormat("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: timezoneId,
      }).format(new Date(at));
      await expect(time).toHaveText(local);
      expect(errors.filter((e) => /hydrat/i.test(e))).toEqual([]);
      await context.close();
    });
  }
});

test("design system page renders every component", async ({ page }) => {
  await page.goto("/design-system");
  for (const id of [
    "tokens",
    "mock-banner",
    "buttons",
    "address",
    "pills",
    "hold-bar",
    "chain-progress",
    "receipt",
    "confirm",
  ]) {
    await expect(page.getByTestId(`ds-${id}`)).toBeVisible();
  }
  await expect(page.getByRole("img", { name: "$300 free, $200 held (test USDC)" })).toBeVisible();
  await expect(page.getByText("Charged $140.").first()).toBeVisible();
});

test("chain progress announces each state through the one live region", async ({ page }) => {
  await openDesignSystem(page);
  await expect(page.getByRole("status")).toHaveCount(1);
  await page.getByTestId("ds-run").click();
  const live = page.getByTestId("live-region");
  await expect(live).toHaveText("Sending. This takes about 5 seconds.");
  await expect(live).toHaveText("Charged $140. $60 released to the guest.", {
    timeout: 5_000,
  });
  await expect(page.getByTestId("ds-run")).toHaveText("Charge $140");
});

test("a failed action moves focus to the message and says nothing moved", async ({ page }) => {
  await openDesignSystem(page);
  const demo = page.getByTestId("ds-chain-demo");
  await demo.getByRole("button", { name: "Fail it" }).click();
  const status = demo.locator(".chain-failed .chain-status");
  await expect(status).toBeVisible();
  await expect(status).toBeFocused();
  await expect(status).toContainText("Nothing moved.");
});

test("confirm action asks with the amounts and Escape goes back", async ({ page }) => {
  await openDesignSystem(page);
  const confirm = page.getByTestId("confirm-action");
  const question = confirm.getByText("Charge $140 and release $60 to the guest?");
  await expect(confirm.getByRole("button", { name: "Charge $140" })).toBeEnabled();
  // Escape is handled inside the panel, so wait until focus has really landed on the question.
  await expect(question).toBeFocused();
  await question.press("Escape");
  await expect(confirm).toHaveCount(0);
  await expect(
    page.getByTestId("ds-confirm").getByRole("button", { name: "Charge $140" }),
  ).toBeVisible();
});

test("a progress rendered already failed does not take focus", async ({ page }) => {
  await openDesignSystem(page);
  // The confirm panel's question has focus on load, not the static failed examples.
  await expect(
    page.getByTestId("confirm-action").locator(".confirm-action-question"),
  ).toBeFocused();
});

test("buttons, inputs and nav links show the focus ring", async ({ page }) => {
  await page.goto("/merchant");
  const input = page.getByLabel("Amount ($, test USDC)", { exact: true });
  await input.focus();
  await expect(input).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Tab");
  const focused = page.locator(":focus");
  await expect(focused).toHaveCSS("outline-style", "solid");
});

test("the address copy button is a 44px control that announces the copy", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openDesignSystem(page);
  const button = page
    .getByTestId("ds-address")
    .getByRole("button", { name: /^Copy merchant address G/ });
  const box = await button.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(44);
  expect(box?.height).toBeGreaterThanOrEqual(44);
  await button.click();
  await expect(page.getByTestId("live-region")).toHaveText("Merchant address copied.");
  await expect(
    page.getByTestId("ds-address").getByRole("button", { name: "merchant address copied" }),
  ).toBeVisible();
});

test("on the mock backend chain progress never mentions Stellar", async ({ page }) => {
  await openDesignSystem(page);
  const mock = page
    .getByTestId("ds-chain-progress")
    .locator(".chain")
    .filter({ hasText: "offline demo" });
  await expect(mock.first()).toBeVisible();
  for (const el of await mock.all()) await expect(el).not.toContainText(/Stellar|on chain/);
});

test("the tokens section reads the live palette with contrast ratios (A2-42)", async ({ page }) => {
  await openDesignSystem(page);
  const tokens = page.getByTestId("ds-tokens");
  await expect(tokens).toContainText("--yellow");
  await expect(tokens).toContainText("#ffc629 11.7:1");
  await expect(tokens).toContainText("--dur-sheet");
  await expect(tokens).toContainText("240ms");
});

test("every button variant is shown in every state, disabled solid (A2-43)", async ({ page }) => {
  await openDesignSystem(page);
  const table = page.getByTestId("ds-buttons").locator(".ds-states");
  await expect(table.locator("tbody tr")).toHaveCount(3);
  await expect(table.locator("tbody tr").first().locator("button")).toHaveCount(5);
  // One look for every variant: same fill, border and text colour.
  const looks = await table.locator("button:disabled").evaluateAll((bs) =>
    bs.map((b) => {
      const c = getComputedStyle(b);
      return [c.backgroundColor, c.borderTopStyle, c.borderTopColor, c.color, c.opacity].join();
    }),
  );
  expect(looks).toHaveLength(3);
  expect(new Set(looks).size).toBe(1);
  expect(looks[0]).toContain("solid");
});

test("dashed borders mean mock and nothing else (A2-09)", async ({ page }) => {
  await openDesignSystem(page);
  const dashed = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("body *")]
      .filter((el) => getComputedStyle(el).borderTopStyle === "dashed")
      .filter((el) => !el.closest(".badge-mock, .mock-banner"))
      .map((el) => el.className),
  );
  expect(dashed).toEqual([]);
});

test("an ending receipt has a neutral mark, not the capture check (A2-40)", async ({ page }) => {
  await openDesignSystem(page);
  const receipts = page.getByTestId("ds-receipt");
  const mark = (kind: string) =>
    receipts
      .locator(`.receipt-${kind} .receipt-mark`)
      .first()
      .evaluate((el) => {
        const a = getComputedStyle(el, "::after");
        return { transform: a.transform, bg: a.backgroundColor, border: a.borderRightWidth };
      });
  const capture = await mark("capture");
  expect(capture.transform).not.toBe("none");
  for (const kind of ["decline", "cancel", "expire", "remove"]) {
    if ((await receipts.locator(`.receipt-${kind}`).count()) === 0) continue;
    const m = await mark(kind);
    expect(m.transform).toBe("none");
    expect(m.border).toBe("0px");
  }
});

test("a short address opens in place to the full value (G-08)", async ({ page }) => {
  await openDesignSystem(page);
  const reveal = page.getByTestId("ds-address").getByTestId("address-reveal");
  await expect(reveal).toHaveAttribute("aria-expanded", "false");
  await expect(reveal).toHaveAccessibleName(/^Show full merchant address: GAI2MV/);
  await reveal.click();
  await expect(reveal).toHaveAttribute("aria-expanded", "true");
  await expect(reveal).toContainText("GAI2MVH2XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX5L34");
  const box = await reveal.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
});

test("the wallet ghost: its status line is the only thing read out (PR C)", async ({ page }) => {
  await openDesignSystem(page);
  const ghost = page.getByTestId("ds-wallet-ghost").getByTestId("wallet-ghost");
  await expect(ghost.getByTestId("wallet-ghost-line")).toHaveText("Setting up your wallet…");
  // The page keeps one live region: the specimen is silent (the real ghost's line is a status).
  await expect(ghost.getByRole("status")).toHaveCount(0);
  await expect(ghost.locator(".gw-ghost-wallet")).toHaveAttribute("aria-hidden", "true");
  await expect(ghost.locator("[style]")).toHaveCount(0);
  // One Arri at a time: he stands in front of it, not inside it (e2e/arri-work.spec.ts).
  await expect(ghost.locator("[data-arri]")).toHaveCount(0);
  // The specimen does not take focus from the page.
  await expect(ghost.getByTestId("wallet-ghost-line")).not.toBeFocused();
});
