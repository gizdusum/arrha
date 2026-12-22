import { devices, expect, test, type Page } from "@playwright/test";
import { approveHold, pageSettled, watchForTestId } from "./helpers/wallet";

/**
 * The Android QA run of 22 Dec (Pixel 7, Chrome, real testnet), sealed on the offline demo at
 * the two phone sizes: one current state when a second request arrives (A), Send in $ with its
 * own title (G), and no stale "Sending" in the live region (H). Set ARRHA_SHOTS to save shots.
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

async function createRequest(page: Page, amount: string): Promise<string> {
  await page.goto("/merchant");
  await page.getByLabel("Amount ($, test USDC)", { exact: true }).fill(amount);
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  await expect(page.getByTestId("share-link")).toHaveValue(/\/wallet\?/);
  return page.getByTestId("share-link").inputValue();
}

for (const phone of PHONES) {
  test.describe(`${phone.name} ${String(phone.width)}`, () => {
    test.use({
      viewport: { width: phone.width, height: phone.height },
      userAgent: phone.userAgent,
      hasTouch: true,
      isMobile: true,
    });

    test("A: a second request on the same wallet shows only the new request, and stays so", async ({
      page,
      context,
    }) => {
      const tag = `${String(phone.width)}-${phone.name}`;
      // First hold: approved, then $140 charged and $60 back.
      const first = await createRequest(page, "200");
      const guest = await context.newPage();
      await guest.goto(first);
      await guest.getByRole("button", { name: /demo wallet/ }).click();
      await approveHold(guest);
      await expect(guest.getByTestId("wallet-receipt")).toContainText("Held $200");
      await page.reload();
      const hold = page.getByTestId("merchant-hold").first();
      await hold.getByLabel("Amount to charge ($, test USDC)", { exact: true }).fill("140");
      await hold.getByRole("button", { name: "Charge", exact: true }).click();
      await hold.getByRole("button", { name: "Charge $140", exact: true }).click();
      await expect(page.getByTestId("outcome").first()).toContainText("Charged $140");
      const result = guest.getByTestId("hold-result");
      await expect(result).toContainText("$140 charged", { timeout: 30_000 });
      // H: the action is over, so nothing in the live region says it is still sending.
      await expect(guest.getByTestId("live-region")).not.toContainText("Sending");
      await expect(page.getByTestId("live-region")).not.toContainText("Sending");

      // A new link on the same wallet: only the new request, no past result above it.
      const second = await createRequest(page, "50");
      // Live, 22 Dec: the past result must never stand in while the new link opens.
      const watch = await watchForTestId(guest, "hold-result");
      await guest.goto(second);
      await expect(guest.getByTestId("wallet-request")).toContainText("$50");
      await expect(guest.getByTestId("hold-result")).toHaveCount(0);
      expect(await watch.everShown()).toBe(false);
      await expect(guest.getByTestId("wallet-receipt")).toHaveCount(0);
      await shot(guest, `${tag}-A1-second-request`);

      // Declined: only the decline's receipt, with honest words about the desk (I).
      await guest.getByRole("button", { name: "Decline", exact: true }).click();
      await guest.getByRole("button", { name: "Decline request", exact: true }).click();
      const receipt = guest.getByTestId("wallet-receipt");
      await expect(receipt).toContainText("You declined the request.");
      await expect(receipt).toContainText("screen is not told");
      await expect(guest.getByTestId("hold-result")).toHaveCount(0);
      await shot(guest, `${tag}-A2-declined`);

      // The past result never comes back: not after dismissing the receipt, not after a reload.
      await receipt.getByRole("button", { name: "Dismiss", exact: true }).click();
      await expect(guest.getByTestId("hold-result")).toHaveCount(0);
      await guest.reload();
      await expect(guest.getByTestId("balances")).toContainText("$110");
      await expect(guest.getByTestId("hold-result")).toHaveCount(0);
      // It lives in Closed holds.
      await expect(guest.getByTestId("closed-fold")).toContainText("Closed holds (1)");
    });

    test("G: Send speaks in $ and keeps its title and Close at the top", async ({ page }) => {
      await page.goto("/wallet");
      await page.getByRole("button", { name: /demo wallet/ }).click();
      await expect(page.getByTestId("balances")).toContainText("$250");
      const panel = page.getByTestId("send-panel");
      await panel.getByRole("button", { name: "Send USDC", exact: true }).click();
      await expect(panel.getByRole("heading", { name: "Send USDC", level: 2 })).toBeVisible();
      const close = panel.getByRole("button", { name: "Close", exact: true });
      await expect(close).toBeVisible();
      // Close sits in the header row with the title, not alone under the balance.
      const title = await panel.getByRole("heading", { name: "Send USDC" }).boundingBox();
      const btn = await close.boundingBox();
      expect(title && btn && Math.abs(title.y - btn.y)).toBeLessThan(24);
      await expect(panel.getByText("Amount ($, test USDC)", { exact: true })).toBeVisible();
      await expect(panel).toContainText("Up to $250 free to send. Money on hold stays put.");
      await expect(panel).not.toContainText("Held USDC");
      await panel.scrollIntoViewIfNeeded();
      await shot(page, `${String(phone.width)}-${phone.name}-G-send`);
    });
  });
}
