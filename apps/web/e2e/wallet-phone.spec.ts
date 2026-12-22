import { expect, test, type Locator, type Page } from "@playwright/test";
import { openApprovalSheet } from "./helpers/wallet";

/**
 * The guest wallet on a 375x812 phone (design audit 2, P1s): after every tap the guest sees
 * what changed, nothing lands under the sticky top bar, and focus follows.
 */
test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

/**
 * Roughly what Safari leaves visible on an 812 px iPhone with its toolbars shown: the status
 * bar, the address bar and the bottom toolbar take about 150 px.
 */
const SAFARI_VISIBLE = 660;

async function createRequest(page: Page, amount: string): Promise<string> {
  await page.goto("/merchant");
  await page.getByLabel("Amount ($, test USDC)", { exact: true }).fill(amount);
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  await expect(page.getByTestId("share-link")).toHaveValue(/\/wallet\?/);
  return page.getByTestId("share-link").inputValue();
}

async function box(l: Locator) {
  const b = await l.boundingBox();
  if (!b) throw new Error("not rendered");
  return { top: b.y, bottom: b.y + b.height };
}

/** The bottom of the sticky top bar: nothing focused may start above it. */
async function barBottom(page: Page) {
  return (await box(page.locator(".topbar"))).bottom;
}

async function signInFromLink(page: Page, guest: Page, amount: string) {
  const link = await createRequest(page, amount);
  await guest.goto(link);
  const demo = guest.getByRole("button", { name: /demo wallet/ });
  // The guest scrolls down to the button, as on a phone.
  await demo.scrollIntoViewIfNeeded();
  expect(await guest.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await demo.click();
  return guest.getByTestId("wallet-request").first();
}

test("after sign-in the request starts at the top, with focus on it (A2-20, A2-22, A2-02)", async ({
  page,
  context,
}) => {
  const guest = await context.newPage();
  const sheet = await signInFromLink(page, guest, "200");
  const title = sheet.getByRole("heading", { level: 2 });
  await expect(title).toBeFocused();
  await expect.poll(() => guest.evaluate(() => window.scrollY)).toBe(0);

  const top = await barBottom(guest);
  const from = await box(sheet.locator(".gw-from-name"));
  const amount = await box(sheet.locator(".gw-ask-amount"));
  const review = await box(sheet.getByRole("button", { name: "Review and approve", exact: true }));
  expect(from.top).toBeGreaterThanOrEqual(top);
  expect(amount.bottom).toBeLessThanOrEqual(812);
  expect(review.bottom).toBeLessThanOrEqual(812);
});

test.describe("with Safari's toolbars shown", () => {
  // The same phone with less visible: the action bar sticks to the bottom of what is visible.
  test.use({ viewport: { width: 375, height: SAFARI_VISIBLE } });

  test("merchant, amount and Review are all on screen after sign-in (A2-22)", async ({
    page,
    context,
  }) => {
    const guest = await context.newPage();
    const sheet = await signInFromLink(page, guest, "200");
    await expect(sheet.getByRole("heading", { level: 2 })).toBeFocused();
    const review = await box(
      sheet.getByRole("button", { name: "Review and approve", exact: true }),
    );
    expect(review.bottom).toBeLessThanOrEqual(SAFARI_VISIBLE);
    expect((await box(sheet.locator(".gw-ask-amount"))).bottom).toBeLessThan(review.top);
    expect((await box(sheet.locator(".gw-from-name"))).top).toBeGreaterThanOrEqual(
      await barBottom(guest),
    );
  });

  test("the approval sheet fits: Approve and Cancel on screen, Escape closes it", async ({
    page,
    context,
  }) => {
    const guest = await context.newPage();
    await signInFromLink(page, guest, "200");
    const dialog = await openApprovalSheet(guest);
    const approve = await box(dialog.getByRole("button", { name: "Approve hold", exact: true }));
    const cancel = await box(dialog.getByRole("button", { name: "Cancel", exact: true }));
    expect(approve.bottom).toBeLessThanOrEqual(SAFARI_VISIBLE);
    expect(cancel.bottom).toBeLessThanOrEqual(SAFARI_VISIBLE);
    await guest.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(
      guest.getByRole("button", { name: "Review and approve", exact: true }),
    ).toBeVisible();
  });
});

test("after Approve the receipt is on screen and focused, below the bar (A2-21, A2-02)", async ({
  page,
  context,
}) => {
  const guest = await context.newPage();
  await signInFromLink(page, guest, "200");
  // The guest has scrolled down to read the terms before approving.
  await guest.evaluate(() => window.scrollTo(0, 400));
  const dialog = await openApprovalSheet(guest);
  await dialog.getByRole("button", { name: "Approve hold", exact: true }).click();

  const receipt = guest.getByTestId("wallet-receipt");
  await expect(receipt).toBeFocused();
  await expect(receipt).toContainText("Held $200 for Hotel Galata");
  await expect(guest.getByTestId("wallet-request")).toHaveCount(0);
  const r = await box(receipt);
  expect(r.top).toBeGreaterThanOrEqual(await barBottom(guest));
  expect(r.bottom).toBeLessThanOrEqual(SAFARI_VISIBLE);
});

test("Decline asks first; Back and Escape return focus to Decline (A2-29)", async ({
  page,
  context,
}) => {
  const guest = await context.newPage();
  const sheet = await signInFromLink(page, guest, "80");
  const decline = sheet.getByRole("button", { name: "Decline", exact: true });
  await decline.click();
  const confirm = sheet.getByTestId("decline-confirm");
  await expect(confirm).toContainText("Decline this request?");
  // Honest (Android QA, 22 Dec): a decline stays on this device, the desk is not told.
  await expect(confirm).toContainText(
    "Hotel Galata, front desk's screen is not told: it shows the request as waiting",
  );
  await expect(confirm.getByText("Decline this request?", { exact: true })).toBeFocused();
  await confirm.getByRole("button", { name: "Back", exact: true }).click();
  await expect(decline).toBeFocused();

  await decline.click();
  await guest.keyboard.press("Escape");
  await expect(decline).toBeFocused();

  await decline.click();
  await sheet.getByRole("button", { name: "Decline request", exact: true }).click();
  const receipt = guest.getByTestId("wallet-receipt");
  await expect(receipt).toBeFocused();
  await expect(receipt).toContainText("You declined the request.");
  // The old link no longer shows a stale "request is closed" card: it is this wallet's (A2-25).
  await guest.reload();
  await expect(guest.getByTestId("closed-request")).toHaveCount(0);
  await expect(guest.getByTestId("history-hold")).toContainText("You declined");
});

test("Send opens and closes without losing focus (A2-24)", async ({ page }) => {
  await page.goto("/wallet");
  await page.getByRole("button", { name: /demo wallet/ }).click();
  const toggle = page.getByRole("button", { name: "Send USDC", exact: true });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  const to = page.getByLabel("Send to (Stellar address)", { exact: true });
  await expect(to).toBeFocused();
  const to_ = await box(to);
  expect(to_.top).toBeGreaterThanOrEqual(await barBottom(page));
  const close = page.getByRole("button", { name: "Close", exact: true });
  await expect(close).toHaveAttribute("aria-expanded", "true");
  await close.click();
  await expect(page.getByRole("button", { name: "Send USDC", exact: true })).toBeFocused();
  await expect(to).toBeHidden();
});

test("the beta home on a phone: no QR of the phone itself, one direct button to the wallet", async ({
  page,
}) => {
  await page.goto("/app");
  await expect(page.getByTestId("guest-qr")).toBeHidden();
  await expect(page.getByRole("link", { name: /beside it/ })).toBeHidden();
  const direct = page.getByTestId("guest-direct");
  await expect(direct).toBeVisible();
  await expect(direct).toHaveAttribute("href", "/wallet");
  await expect(direct).not.toHaveAttribute("target", "_blank");
});

test("the share card: open as guest on this device, and Done says how to get the QR back", async ({
  page,
}) => {
  await createRequest(page, "200");
  const card = page.getByTestId("share-card");
  await expect(card.getByTestId("open-as-guest")).toHaveText(/Open as guest on this device/);
  await expect(card.getByTestId("share-done-note")).toContainText("Show QR");
  await card.getByRole("button", { name: "Done", exact: true }).click();
  await expect(
    page.getByTestId("merchant-hold").getByRole("button", { name: "Show QR" }),
  ).toBeVisible();
});
