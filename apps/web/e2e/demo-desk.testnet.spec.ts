import { expect, test } from "@playwright/test";

/**
 * Sealed fix (docs/sealed-fixes.md, "Guided demo dead-ended at step 1"): a judge opening the
 * guided demo in a fresh tab has a new desk key with no test account. The demo must set the desk
 * up itself, on /app/demo, in the same tap as the request, and reach the guest's step without
 * ever leaving the page. Desktop (the phone sits beside the desk) and phone (one screen).
 *
 * Opt-in, on Stellar TESTNET: pnpm exec playwright test --config playwright.testnet.config.ts
 */
test.skip(!process.env.E2E_TESTNET, "run with playwright.testnet.config.ts");

const SETUP = { timeout: 180_000 };

for (const size of [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844 },
]) {
  test(`a fresh tab sets up the front desk inside the demo and reaches step 2 (${size.name})`, async ({
    browser,
  }) => {
    // A brand new context: no sessionStorage, so no desk key and no desk account.
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
    });
    const page = await context.newPage();
    const left: string[] = [];
    page.on("framenavigated", (f) => {
      if (f === page.mainFrame() && !new URL(f.url()).pathname.startsWith("/app/demo")) {
        left.push(f.url());
      }
    });
    await page.goto("/app/demo");
    await page.getByRole("button", { name: "Start at the front desk", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ask Room 204 for a hold");

    // No dead end: no link away to the desk page, and the button works from a fresh tab.
    await expect(page.getByRole("link", { name: /set up the front desk/i })).toHaveCount(0);
    const ask = page.getByRole("button", { name: "Ask to hold $200", exact: true });
    await expect(ask).toBeEnabled({ timeout: 60_000 });
    await ask.click();
    await expect(page.getByTestId("demo-ask-progress")).toBeVisible();

    await expect(page.getByTestId("story-waiting")).toContainText(
      "Waiting for the guest to approve $200",
      SETUP,
    );
    expect(left).toEqual([]);
    await expect(page).toHaveURL(/\/app\/demo/);
    await context.close();
  });
}
