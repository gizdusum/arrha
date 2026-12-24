import { devices, expect, test, type Page } from "@playwright/test";

/**
 * Sealed (docs/sealed-fixes.md): a wallet a retired factory deployed lands on the
 * "new wallet" card on load, on the real testnet check (the current factory's
 * `is_arrha_account`), and never shows a raw code. The offline spec (stale-wallet.spec.ts)
 * seeds the saved verdict instead; this one lets the app reach it by itself.
 *
 *   pnpm --filter @arrha/web test:e2e:testnet e2e/stale-wallet.testnet.spec.ts
 */
test.skip(!process.env.E2E_TESTNET, "run with pnpm --filter @arrha/web test:e2e:testnet");

/**
 * One wallet from each retired factory (docs/testnet.md, "Superseded deployments"): its own
 * factory vouches for it, the current one does not.
 */
const RETIRED = [
  {
    factory: "CCDOAQUIJYZTAODTW3LU5ZKNOLPXPMQPMSFNJKKG5SGIZAWFZ5GVRH5B", // 17 Dec, audit 3 F1
    wallet: "CCUNXZJJIHOHAIO5N4UK2Y5CZ3FWARK7MDPXJ3QLQBKFLWHI7LTWYR3W",
  },
  {
    factory: "CAAXCL6R3ITX4MZ7DQAWI3PVWENQVUVROGBJ2OSXA2VJWAALHC7LAEA4", // 21 Dec, audit 4 F1
    wallet: "CCZCVYWSXRSOIDA4LSUZBQHCTXDRFNKAMCZF5JKVPP4W6U6CPIYPVXNP",
  },
] as const;

async function openSavedOldWallet(page: Page, wallet: string) {
  await page.addInitScript((address) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.removeItem("arrha.wallet-stale.v1");
    localStorage.setItem(
      "arrha.wallet-session.v1",
      JSON.stringify({ mode: "passkey", address, credentialId: "old-passkey" }),
    );
  }, wallet);
  await page.goto("/wallet");
}

for (const phone of [
  { name: "iPhone 390", viewport: { width: 390, height: 844 }, ua: devices["iPhone 14"].userAgent },
  { name: "Android 412", viewport: { width: 412, height: 915 }, ua: devices["Pixel 7"].userAgent },
]) {
  test.describe(phone.name, () => {
    test.use({ viewport: phone.viewport, userAgent: phone.ua, hasTouch: true, isMobile: true });

    for (const old of RETIRED)
      test(`a wallet from the retired factory ${old.factory.slice(0, 8)}… gets the new-wallet card`, async ({
        page,
      }) => {
        await openSavedOldWallet(page, old.wallet);
        const card = page.getByTestId("stale-wallet");
        await expect(card).toBeVisible({ timeout: 60_000 });
        await expect(card).toContainText(
          "This test wallet is from an older version of Arrha, or from before the test network was reset.",
        );
        expect(await page.locator("main").innerText()).not.toMatch(/\b[A-Z]{2,}_[A-Z_]+\b/);
        await expect(page.getByRole("button", { name: "Get test USDC" })).toHaveCount(0);
        // The verdict is saved: a reload shows the card again.
        await page.reload();
        await expect(page.getByTestId("stale-wallet")).toBeVisible({ timeout: 30_000 });
      });
  });
}
