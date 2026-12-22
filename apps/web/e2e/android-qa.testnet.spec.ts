import { devices, expect, test, type Page } from "@playwright/test";
import { addVirtualAuthenticator } from "./helpers/webauthn";
import { openApprovalSheet, pageSettled, watchForTestId } from "./helpers/wallet";

/**
 * The Android QA run of 22 Dec, on Stellar TESTNET at Android's 412 px: after one demo ($140
 * charged, $110 left) a second request on the same wallet shows only that request (A), the
 * faucet's note is gone once the money is in (C), and the $200 hold that $110 cannot cover
 * offers "Top up test dollars", which brings the wallet back to $250 so it can be approved (B).
 *
 * Opt-in and slow: pnpm --filter @arrha/web test:e2e:testnet. ARRHA_SHOTS saves the screens.
 */
test.skip(!process.env.E2E_TESTNET, "run with pnpm --filter @arrha/web test:e2e:testnet");

const CHAIN_STEP = { timeout: 120_000 };
const SHOTS = process.env.ARRHA_SHOTS;

async function shot(page: Page, name: string) {
  if (SHOTS) {
    await pageSettled(page);
    await page.screenshot({ path: `${SHOTS}/${name}.png`, style: "nextjs-portal{display:none}" });
  }
}

async function request(page: Page, reference: string, amount: string): Promise<string> {
  await page.goto("/merchant");
  await page.getByLabel("Reference", { exact: true }).fill(reference, CHAIN_STEP);
  await page.getByLabel("Amount ($, test USDC)", { exact: true }).fill(amount);
  await page.getByRole("radio", { name: "1 hour (demo)" }).check();
  await page.getByRole("button", { name: "Create hold request", exact: true }).click(CHAIN_STEP);
  await expect(page.getByTestId("share-link")).toHaveValue(/\/wallet\?/, CHAIN_STEP);
  return page.getByTestId("share-link").inputValue();
}

test.use({
  viewport: { width: 412, height: 915 },
  userAgent: devices["Pixel 7"].userAgent,
  hasTouch: true,
  isMobile: true,
});

test("the same wallet twice: only the new request, then a top-up to $250 and approve", async ({
  page,
  context,
}) => {
  test.setTimeout(900_000);
  await page.goto("/merchant");
  await page.getByRole("button", { name: "Set up the front desk", exact: true }).click(CHAIN_STEP);
  // Setup funds the desk on chain; leaving the page before it ends would cut it off.
  await expect(page.getByLabel("Reference", { exact: true })).toBeVisible(CHAIN_STEP);
  const first = await request(page, "Room 204", "200");

  // --- The guest: a new passkey wallet and the faucet's $250, without a reload.
  const guest = await context.newPage();
  await addVirtualAuthenticator(guest);
  await guest.goto(first);
  await guest.getByRole("button", { name: /^Create wallet with / }).click();
  await expect(guest.getByTestId("account-details")).toContainText(
    "Passkey wallet on Stellar testnet",
    CHAIN_STEP,
  );
  await expect(guest.getByTestId("balances")).toContainText("$250 free to use", {
    timeout: 180_000,
  });
  // C: the money is in, so the faucet's note is gone.
  await expect(guest.getByTestId("wallet-notice")).toHaveCount(0);

  // First demo: approve $200, the desk charges $140.
  let sheet = await openApprovalSheet(guest);
  await sheet.getByRole("button", { name: "Approve with fingerprint", exact: true }).click();
  await expect(guest.getByTestId("wallet-receipt")).toContainText("Held $200", CHAIN_STEP);
  await page.reload();
  const hold = page.getByTestId("merchant-hold").filter({ hasText: "Room 204" }).first();
  await expect(hold.getByTestId("verification")).toContainText("Approved by the guest", CHAIN_STEP);
  await hold.getByLabel("Amount to charge ($, test USDC)", { exact: true }).fill("140");
  await hold.getByRole("button", { name: "Charge", exact: true }).click();
  await hold.getByRole("button", { name: "Charge $140", exact: true }).click();
  await expect(hold).toContainText("Charged $140", CHAIN_STEP);
  await guest.reload();
  await expect(guest.getByTestId("hold-result")).toContainText("$140 charged", CHAIN_STEP);
  await expect(guest.getByTestId("balance-total")).toContainText("$110", CHAIN_STEP);

  // --- A: a second request on the same wallet shows only the new request.
  const second = await request(page, "Room 305", "200");
  // Live, 22 Dec: the request shows as soon as it is stored, well before the 15 s poll, and the
  // past "$140 charged" result never stands in for it meanwhile.
  const watch = await watchForTestId(guest, "hold-result");
  await guest.goto(second);
  await expect(guest.getByTestId("wallet-request")).toContainText("$200", { timeout: 10_000 });
  expect(await watch.everShown()).toBe(false);
  await expect(guest.getByTestId("balance-total")).toContainText("$110", CHAIN_STEP);
  await expect(guest.getByTestId("hold-result")).toHaveCount(0);
  await expect(guest.getByTestId("wallet-receipt")).toHaveCount(0);
  await shot(guest, "testnet-412-A-second-request");

  // --- B: $110 cannot cover $200; the sheet offers a top-up back to $250.
  sheet = await openApprovalSheet(guest);
  await expect(sheet.getByTestId("sheet-shortfall")).toContainText(
    "You have $110 free; this hold needs $200.",
  );
  const topUp = sheet.getByRole("button", { name: "Top up test dollars", exact: true });
  await expect(topUp).toBeEnabled();
  await shot(guest, "testnet-412-B-top-up-offer");
  await topUp.click();
  await expect(sheet.getByTestId("sheet-shortfall")).toContainText("on their way", CHAIN_STEP);
  // The balance comes in through the live poll; the shortfall then leaves and Approve opens.
  const approve = sheet.getByRole("button", { name: "Approve with fingerprint", exact: true });
  await expect(approve).toBeEnabled({ timeout: 180_000 });
  await expect(sheet.getByTestId("sheet-shortfall")).toHaveCount(0);
  await shot(guest, "testnet-412-B-topped-up");
  await approve.click();
  await expect(guest.getByTestId("wallet-receipt")).toContainText("Held $200", CHAIN_STEP);
  await expect(guest.getByTestId("balances")).toContainText("$50 free to use", CHAIN_STEP);
  await expect(guest.getByTestId("hold-result")).toHaveCount(0);
});
