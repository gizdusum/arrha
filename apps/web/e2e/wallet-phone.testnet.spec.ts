import { devices, expect, test, type Page } from "@playwright/test";
import { addVirtualAuthenticator } from "./helpers/webauthn";
import { openApprovalSheet, pageSettled } from "./helpers/wallet";

/**
 * Beta UX phase 2 with a real passkey wallet on Stellar TESTNET, on the two phones: the sheet's
 * button names this device's unlock ("Approve with Face ID", "Approve with fingerprint") with
 * the line where the passkey is saved under it, and the main path shows no wallet-kind badge
 * and no "Updated" time (both live under Account details). The faucet's $250 is the balance.
 *
 * Opt-in and slow: pnpm --filter @arrha/web test:e2e:testnet. Set ARRHA_SHOTS to a folder to
 * save the screens (the Next dev indicator is hidden in them).
 */
test.skip(!process.env.E2E_TESTNET, "run with pnpm --filter @arrha/web test:e2e:testnet");

const CHAIN_STEP = { timeout: 120_000 };
const SHOTS = process.env.ARRHA_SHOTS;

const PHONES = [
  {
    name: "iphone",
    width: 390,
    height: 844,
    userAgent: devices["iPhone 14"].userAgent,
    button: "Approve with Face ID",
    saved: "Your passkey is saved in your iCloud Keychain.",
  },
  {
    name: "android",
    width: 412,
    height: 915,
    userAgent: devices["Pixel 7"].userAgent,
    button: "Approve with fingerprint",
    saved: "Your passkey is saved in your Google Password Manager.",
  },
] as const;

async function shot(page: Page, name: string) {
  if (SHOTS) {
    await pageSettled(page);
    await page.screenshot({ path: `${SHOTS}/${name}.png`, style: "nextjs-portal{display:none}" });
  }
}

for (const phone of PHONES) {
  test.describe(`${phone.name} ${String(phone.width)}x${String(phone.height)} on testnet`, () => {
    test.use({
      viewport: { width: phone.width, height: phone.height },
      userAgent: phone.userAgent,
      hasTouch: true,
      isMobile: true,
    });

    test("a passkey wallet: device wording, one confirmation, no badge, $140 charged", async ({
      page,
      context,
    }) => {
      const tag = `${String(phone.width)}-${phone.name}`;
      // --- The desk: a fresh demo key, then a $200 request for one hour.
      await page.goto("/merchant");
      await page
        .getByRole("button", { name: "Set up the front desk", exact: true })
        .click(CHAIN_STEP);
      await page.getByLabel("Reference", { exact: true }).fill("Room 204");
      await page.getByLabel("Amount ($, test USDC)", { exact: true }).fill("200");
      await page.getByRole("radio", { name: "1 hour (demo)" }).check();
      await page
        .getByRole("button", { name: "Create hold request", exact: true })
        .click(CHAIN_STEP);
      await expect(page.getByTestId("share-link")).toHaveValue(/\/wallet\?/, CHAIN_STEP);
      const link = await page.getByTestId("share-link").inputValue();

      // --- The guest: a new passkey wallet, then the faucet's $250.
      const guest = await context.newPage();
      await addVirtualAuthenticator(guest);
      await guest.goto(link);
      await expect(guest.getByTestId("wallet-request")).toContainText(
        "Asks you to hold up to $200",
      );
      await shot(guest, `${tag}-1-request`);
      await guest.getByRole("button", { name: /^Create wallet with / }).click();
      // The wait is a ghost of the wallet with Arri, not a bare "Creating" label (PR C).
      const ghost = guest.getByTestId("wallet-ghost");
      await expect(ghost).toBeVisible();
      await expect(ghost.getByRole("status")).toHaveText(/wallet|Hang tight|Almost|Still working/);
      await expect(ghost.getByRole("status")).toBeFocused();
      // Arri's entrance and the line's fade take 0.6 s (the shimmer loops, so no settled()).
      await guest.waitForTimeout(800);
      await shot(guest, `${tag}-1b-creating`);
      // The wallet is deployed through the relay first; reloading before that would cut it off.
      await expect(guest.getByTestId("account-details")).toContainText(
        "Passkey wallet on Stellar testnet",
        CHAIN_STEP,
      );
      // The faucet's note, or the money itself: the note goes once it is in (Android QA, 22 Dec).
      await expect(
        guest
          .getByText(/Test USDC is on its way/)
          .or(guest.getByText("$250 free to use"))
          .first(),
      ).toBeVisible(CHAIN_STEP);
      await expect
        .poll(
          async () => {
            await guest.reload();
            const total = guest.getByTestId("balance-total");
            await expect(total).toContainText("$", { timeout: 30_000 });
            return (await total.textContent()) ?? "";
          },
          { timeout: 150_000, intervals: [3_000] },
        )
        .toContain("$250");

      // The main path: no wallet-kind badge, no "Updated" time; both are under Account details.
      const main = guest.locator("main");
      await expect(main.getByText(/passkey\s*·\s*testnet/i)).toHaveCount(0);
      await expect(guest.getByTestId("account-details")).not.toHaveAttribute("open");
      await expect(guest.getByText(/^Updated /)).toBeHidden();

      // The sheet: this device's unlock on the button, where the passkey is saved under it.
      const sheet = await openApprovalSheet(guest);
      const approve = sheet.getByRole("button", { name: phone.button, exact: true });
      await expect(approve).toBeEnabled(CHAIN_STEP);
      await expect(sheet.getByTestId("sheet-hint")).toContainText(phone.saved);
      await shot(guest, `${tag}-2-sheet`);
      await approve.click();

      // One confirmation: the receipt, no second "approved" chip.
      await expect(guest.getByTestId("wallet-receipt")).toContainText("Held $200", CHAIN_STEP);
      await expect(guest.getByTestId("seal-press")).toHaveCount(0);
      await expect(guest.getByTestId("active-hold")).toContainText("$200", CHAIN_STEP);
      await expect(guest.getByTestId("balances")).toContainText("$50 free to use", CHAIN_STEP);
      await expect(main.getByText(/passkey\s*·\s*testnet/i)).toHaveCount(0);
      await expect(guest.getByText(/^Updated /)).toBeHidden();
      await guest.evaluate(() => {
        window.scrollTo(0, 0);
      });
      await shot(guest, `${tag}-3-approved`);
      await guest.getByTestId("active-hold").scrollIntoViewIfNeeded();
      await shot(guest, `${tag}-4-timeline`);

      // --- The desk charges $140 once the hold is verified on chain.
      await page.reload();
      const hold = page.getByTestId("merchant-hold").filter({ hasText: "Room 204" }).first();
      await expect(hold.getByTestId("verification")).toContainText(
        "Approved by the guest",
        CHAIN_STEP,
      );
      await hold.getByLabel("Amount to charge ($, test USDC)", { exact: true }).fill("140");
      await hold.getByRole("button", { name: "Charge", exact: true }).click();
      await hold.getByRole("button", { name: "Charge $140", exact: true }).click();
      await expect(hold).toContainText("Charged $140", CHAIN_STEP);

      // --- The guest: the plain result, $110 left.
      await guest.reload();
      await expect(guest.getByTestId("hold-result")).toContainText(
        "$140 charged, $60 back in your balance",
        CHAIN_STEP,
      );
      await expect(guest.getByTestId("balance-total")).toContainText("$110", CHAIN_STEP);
      await shot(guest, `${tag}-5-result`);
      const more = guest.getByTestId("wallet-more");
      await more.scrollIntoViewIfNeeded();
      await shot(guest, `${tag}-6-more`);
    });
  });
}
