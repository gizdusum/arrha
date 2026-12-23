import { devices, expect, test, type Locator, type Page } from "@playwright/test";
import { approveHold, openApprovalSheet, pageSettled, settled } from "./helpers/wallet";

/**
 * Beta UX phase 2 on the two phones the judges hold: iPhone Safari at 390 x 844 and Android
 * Chrome at 412 x 915. The guest wallet reads as a story (balance, hold timeline, plain result),
 * the approval is a bottom sheet clear of the home indicator, and the header is the mark, a
 * small testnet chip and "More". Set ARRHA_SHOTS to a folder to save the screens.
 */
const PHONES = [
  { name: "iphone", width: 390, height: 844, userAgent: devices["iPhone 14"].userAgent },
  { name: "android", width: 412, height: 915, userAgent: devices["Pixel 7"].userAgent },
] as const;

const SHOTS = process.env.ARRHA_SHOTS;

async function shot(page: Page, name: string) {
  if (SHOTS) {
    await pageSettled(page);
    await page.screenshot({ path: `${SHOTS}/${name}.png`, style: "nextjs-portal{display:none}" });
  }
}

async function box(l: Locator) {
  const b = await l.boundingBox();
  if (!b) throw new Error("not rendered");
  return { top: b.y, bottom: b.y + b.height, left: b.x, right: b.x + b.width };
}

async function createRequest(page: Page, amount: string): Promise<string> {
  await page.goto("/merchant");
  await page.getByLabel("Amount ($, test USDC)", { exact: true }).fill(amount);
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  await expect(page.getByTestId("share-link")).toHaveValue(/\/wallet\?/);
  return page.getByTestId("share-link").inputValue();
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(over).toBeLessThanOrEqual(0);
}

for (const phone of PHONES) {
  test.describe(`${phone.name} ${String(phone.width)}x${String(phone.height)}`, () => {
    test.use({
      viewport: { width: phone.width, height: phone.height },
      userAgent: phone.userAgent,
      hasTouch: true,
      isMobile: true,
    });

    test("the header is the mark, a small testnet chip and More", async ({ page }) => {
      await page.goto("/wallet");
      const bar = page.locator(".app-bar");
      await expect(bar.getByRole("link", { name: /Arrha/ })).toBeVisible();
      await expect(bar.locator(".badge-net")).toBeVisible();
      await expect(bar.locator(".app-nav")).toBeHidden();
      await expect(bar.getByTestId("leave-beta")).toBeHidden();
      const more = bar.getByTestId("app-more");
      await expect(more).toBeVisible();
      await more.click();
      const menu = page.getByRole("dialog", { name: "More" });
      await expect(menu).toBeVisible();
      await expect(menu.getByRole("link", { name: /Guest wallet/ })).toHaveAttribute(
        "aria-current",
        "page",
      );
      await expect(menu.getByTestId("leave-beta")).toBeVisible();
      await settled(menu);
      const m = await box(menu);
      expect(m.bottom).toBeLessThanOrEqual(phone.height + 1);
      await shot(page, `${String(phone.width)}-${phone.name}-menu`);
      await page.keyboard.press("Escape");
      await expect(menu).toBeHidden();
      await expect(more).toBeFocused();
    });

    test("the whole hold story: request, sheet, approved, charged, $60 back", async ({
      page,
      context,
    }) => {
      const link = await createRequest(page, "200");
      const guest = await context.newPage();
      await guest.goto(link);
      const request = guest.getByTestId("wallet-request");
      await expect(request).toContainText("Asks you to hold up to $200");
      await guest.getByRole("button", { name: /demo wallet/ }).click();
      await expect(guest.getByTestId("balances")).toContainText("$250");
      await noSideScroll(guest);
      await shot(guest, `${String(phone.width)}-${phone.name}-1-request`);

      // The sheet: who asks, up to how much, until when, the promise, one button, Cancel.
      const sheet = await openApprovalSheet(guest);
      await expect(sheet).toContainText("asks for a hold, Room 204");
      await expect(sheet).toContainText("Up to");
      // The merchant decides the amount, and says so (beta tester, 23 Dec).
      await expect(sheet).toContainText(
        "The merchant sets the final amount, never more than $200. The rest stays yours.",
      );
      const s = await box(sheet);
      const cancel = await box(sheet.getByRole("button", { name: "Cancel", exact: true }));
      // A bottom sheet: it meets the bottom of the screen, Cancel inside it.
      expect(Math.abs(s.bottom - phone.height)).toBeLessThanOrEqual(1);
      expect(cancel.bottom).toBeLessThanOrEqual(phone.height);
      await shot(guest, `${String(phone.width)}-${phone.name}-2-sheet`);
      await sheet.getByRole("button", { name: "Approve hold", exact: true }).click();

      // Approved: the seal, the hold with its timeline and time left, the wallet bar.
      await expect(guest.getByTestId("wallet-receipt")).toContainText("Held $200");
      await expect(guest.getByTestId("seal-press")).toHaveCount(0);
      const held = guest.getByTestId("active-hold");
      await expect(held).toContainText("$200");
      await expect(held.getByTestId("still-yours")).toBeVisible();
      await expect(held.getByTestId("hold-countdown")).toContainText(/Hold ends by itself in \d/);
      await expect(guest.getByTestId("balances")).toContainText(
        "$200 on hold for Hotel Galata, front desk",
      );
      await expect(guest.getByTestId("balances")).toContainText("$50 free to use");
      // The noise left the main path: no passkey badge line, no "Updated just now".
      await expect(guest.getByText("Passkey · testnet")).toHaveCount(0);
      await expect(guest.getByTestId("balances-updated")).toBeHidden();
      await noSideScroll(guest);
      await guest.evaluate(() => window.scrollTo(0, 0));
      await shot(guest, `${String(phone.width)}-${phone.name}-3-approved`);
      await held.scrollIntoViewIfNeeded();
      await shot(guest, `${String(phone.width)}-${phone.name}-4-timeline`);

      // The desk charges $140; the guest sees the plain result.
      await page.reload();
      const hold = page.getByTestId("merchant-hold").first();
      await hold.getByLabel("Amount to charge ($, test USDC)", { exact: true }).fill("140");
      await hold.getByRole("button", { name: "Charge", exact: true }).click();
      await hold.getByRole("button", { name: "Charge $140", exact: true }).click();
      await expect(page.getByTestId("outcome").first()).toContainText("Charged $140");

      // One current state, live, without a reload (owner's iPhone, 22 Dec): the charge's result
      // replaces the approval's receipt; they are never on screen together.
      const result = guest.getByTestId("hold-result");
      await expect(result).toBeVisible({ timeout: 30_000 });
      await expect(guest.getByTestId("wallet-receipt")).toHaveCount(0);
      await expect(guest.getByText("Nothing was sent", { exact: false })).toHaveCount(0);

      await guest.reload();
      await expect(result.getByRole("heading", { level: 2 })).toHaveText(
        "$140 charged, $60 back in your balance",
      );
      await expect(result.getByTestId("hold-timeline").locator('[data-state="done"]')).toHaveCount(
        3,
      );
      await expect(guest.getByTestId("balances")).toContainText("$110");
      await expect(guest.getByTestId("balances")).toContainText("$110 free to use");
      await noSideScroll(guest);
      await shot(guest, `${String(phone.width)}-${phone.name}-5-result`);

      // Everything else is under More: send, history, closed holds, details, sign out.
      const more = guest.getByTestId("wallet-more");
      await expect(more.getByRole("button", { name: "Send USDC", exact: true })).toBeVisible();
      await expect(more.getByTestId("history-fold")).toBeVisible();
      await expect(more.getByTestId("closed-fold")).toContainText("Closed holds (1)");
      await expect(more.getByTestId("account-details")).toBeVisible();
      await expect(more.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
      await more.scrollIntoViewIfNeeded();
      await shot(guest, `${String(phone.width)}-${phone.name}-6-more`);
      await more.getByTestId("account-details").locator("summary").click();
      await expect(more.getByTestId("balances-updated")).toBeVisible();

      // A dismissed result stays dismissed on this page.
      await result.getByRole("button", { name: "Dismiss", exact: true }).click();
      await expect(guest.getByTestId("hold-result")).toHaveCount(0);
    });

    test("Cancel and the close button leave the request as it was", async ({ page, context }) => {
      const link = await createRequest(page, "80");
      const guest = await context.newPage();
      await guest.goto(link);
      await guest.getByRole("button", { name: /demo wallet/ }).click();
      const sheet = await openApprovalSheet(guest);
      await sheet.getByRole("button", { name: "Close", exact: true }).click();
      await expect(sheet).toBeHidden();
      await expect(
        guest.getByRole("button", { name: "Review and approve", exact: true }),
      ).toBeFocused();
      await approveHold(guest);
      await expect(guest.getByTestId("wallet-receipt")).toContainText("Held $80");
    });
  });
}

test.describe("desktop 1440", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the same wallet on a wide screen: side rail, centred sheet, no phone menu", async ({
    page,
    context,
  }) => {
    const link = await createRequest(page, "200");
    const guest = await context.newPage();
    await guest.goto(link);
    await guest.getByRole("button", { name: /demo wallet/ }).click();
    await expect(guest.getByTestId("app-more")).toBeHidden();
    await expect(guest.getByRole("navigation", { name: "Beta app" })).toBeVisible();
    await shot(guest, "1440-1-request");
    const sheet = await openApprovalSheet(guest);
    const s = await box(sheet);
    // Centred, not a bottom sheet.
    expect(s.bottom).toBeLessThan(900);
    expect(Math.abs(s.left + s.right - 1440)).toBeLessThanOrEqual(2);
    await shot(guest, "1440-2-sheet");
    await sheet.getByRole("button", { name: "Approve hold", exact: true }).click();
    await expect(guest.getByTestId("active-hold")).toBeVisible();
    await guest.evaluate(() => window.scrollTo(0, 0));
    await settled(guest.getByTestId("wallet-receipt"));
    await shot(guest, "1440-3-approved");
  });
});
