import { devices, expect, test, type Page } from "@playwright/test";

/**
 * Sealed (docs/sealed-fixes.md): a wallet the retired factory deployed lands on the
 * "new wallet" card on load, on the real testnet check (the current factory's
 * `is_arrha_account`), and never shows a raw code. The offline spec (stale-wallet.spec.ts)
 * seeds the saved verdict instead; this one lets the app reach it by itself.
 *
 *   pnpm --filter @arrha/web test:e2e:testnet e2e/stale-wallet.testnet.spec.ts
 */
test.skip(!process.env.E2E_TESTNET, "run with pnpm --filter @arrha/web test:e2e:testnet");

/** Retired factory (replaced 21 Dec 2026, audit 3 F1; docs/testnet.md). */
const RETIRED_FACTORY = "CCDOAQUIJYZTAODTW3LU5ZKNOLPXPMQPMSFNJKKG5SGIZAWFZ5GVRH5B";
/**
 * A wallet RETIRED_FACTORY deployed on 17 Dec 2026 (factory.deploy through the relay); the
 * retired factory vouches for it, the current one does not.
 */
const OLD_WALLET = "CCUNXZJJIHOHAIO5N4UK2Y5CZ3FWARK7MDPXJ3QLQBKFLWHI7LTWYR3W";

async function openSavedOldWallet(page: Page) {
  await page.addInitScript((address) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.removeItem("arrha.wallet-stale.v1");
    localStorage.setItem(
      "arrha.wallet-session.v1",
      JSON.stringify({ mode: "passkey", address, credentialId: "old-passkey" }),
    );
  }, OLD_WALLET);
  await page.goto("/wallet");
}

for (const phone of [
  { name: "iPhone 390", viewport: { width: 390, height: 844 }, ua: devices["iPhone 14"].userAgent },
  { name: "Android 412", viewport: { width: 412, height: 915 }, ua: devices["Pixel 7"].userAgent },
]) {
  test.describe(phone.name, () => {
    test.use({ viewport: phone.viewport, userAgent: phone.ua, hasTouch: true, isMobile: true });

    test(`a wallet from the retired factory ${RETIRED_FACTORY.slice(0, 8)}… gets the new-wallet card`, async ({
      page,
    }) => {
      await openSavedOldWallet(page);
      const card = page.getByTestId("stale-wallet");
      await expect(card).toBeVisible({ timeout: 60_000 });
      await expect(card).toContainText("This test wallet is from an older version of Arrha.");
      expect(await page.locator("main").innerText()).not.toMatch(/\b[A-Z]{2,}_[A-Z_]+\b/);
      await expect(page.getByRole("button", { name: "Get test USDC" })).toHaveCount(0);
      // The verdict is saved: a reload shows the card again.
      await page.reload();
      await expect(page.getByTestId("stale-wallet")).toBeVisible({ timeout: 30_000 });
    });
  });
}
