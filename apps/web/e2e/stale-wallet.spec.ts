import { devices, expect, test, type Page } from "@playwright/test";

/**
 * A wallet saved before the last redeploy (24 Dec) belongs to a retired factory, and the relay
 * refuses it (NOT_ARRHA_WALLET). The wallet page shows one calm card instead of the account,
 * with the code only under Details. The offline build cannot ask the chain, so the verdict the
 * live check saves (`arrha.wallet-stale.v1`) is seeded here; the check and the refusal mapping
 * are unit tested (stale-wallet.test.ts).
 */
const OLD_WALLET = "CAAXCL6R3ITX4MZ7DQAWI3PVWENQVUVROGBJ2OSXA2VJWAALHC7LAEA4";

const PHONES = [
  { name: "iPhone 390", viewport: { width: 390, height: 844 }, ua: devices["iPhone 14"].userAgent },
  { name: "Android 412", viewport: { width: 412, height: 915 }, ua: devices["Pixel 7"].userAgent },
];

async function seedStaleWallet(page: Page) {
  await page.addInitScript((address) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem(
      "arrha.wallet-session.v1",
      JSON.stringify({ mode: "passkey", address, credentialId: "old-passkey" }),
    );
    localStorage.setItem("arrha.wallet-stale.v1", address);
  }, OLD_WALLET);
}

for (const phone of PHONES) {
  test.describe(phone.name, () => {
    test.use({ viewport: phone.viewport, userAgent: phone.ua, hasTouch: true, isMobile: true });

    test("an old wallet gets one calm card, not the account or a raw code", async ({ page }) => {
      await seedStaleWallet(page);
      await page.goto("/wallet");
      const card = page.getByTestId("stale-wallet");
      await expect(card).toContainText(
        "This test wallet is from an older version of Arrha, or from before the test network was reset.",
      );
      await expect(card).toContainText("Test money only, nothing real is lost.");
      await expect(page.getByRole("button", { name: "Get test USDC" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Create a new wallet" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
      // No code on screen until Details is opened.
      expect(await page.locator("main").innerText()).not.toContain("NOT_ARRHA_WALLET");
      await page.getByTestId("stale-details").locator("summary").click();
      await expect(page.getByTestId("stale-details")).toContainText("NOT_ARRHA_WALLET");
      // Nothing scrolls sideways, and both buttons fit the phone.
      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(wide).toBeLessThanOrEqual(phone.viewport.width);
      for (const name of ["Create a new wallet", "Sign out"]) {
        const b = await page.getByRole("button", { name }).boundingBox();
        expect(b && b.x + b.width).toBeLessThanOrEqual(phone.viewport.width);
      }
    });

    test("Create a new wallet forgets the old one and opens the sign-in", async ({ page }) => {
      await seedStaleWallet(page);
      await page.goto("/wallet");
      await page.getByRole("button", { name: "Create a new wallet" }).click();
      // The offline build cannot make passkey wallets: its sign-in offers the demo wallet.
      await expect(page.getByRole("button", { name: /Try with a demo wallet/ })).toBeVisible();
      await expect(page.getByTestId("stale-wallet")).toHaveCount(0);
      const stored = await page.evaluate(() => [
        localStorage.getItem("arrha.wallet-session.v1"),
        localStorage.getItem("arrha.wallet-stale.v1"),
      ]);
      expect(stored).toEqual([null, null]);
      await page.reload();
      await expect(page.getByTestId("stale-wallet")).toHaveCount(0);
    });

    test("Sign out leaves the old wallet behind", async ({ page }) => {
      await seedStaleWallet(page);
      await page.goto("/wallet");
      await page.getByRole("button", { name: "Sign out" }).click();
      await expect(page.getByRole("button", { name: /Try with a demo wallet/ })).toBeVisible();
      expect(await page.evaluate(() => localStorage.getItem("arrha.wallet-stale.v1"))).toBeNull();
    });
  });
}

test("a wallet with no stale mark still opens as usual", async ({ page }) => {
  await page.goto("/wallet");
  await page.getByRole("button", { name: /Try with a demo wallet/ }).click();
  await expect(page.getByTestId("stale-wallet")).toHaveCount(0);
  await expect(page.locator("main")).toContainText("$250");
});
