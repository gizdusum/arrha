import { devices, expect, test, type Page } from "@playwright/test";

/**
 * "Send to a demo hotel": a tester can try Send with one tap, without a Stellar address. The
 * recipient reads as "Demo Hotel, test only"; its address is only under Details. This offline
 * build sends to its made-up address in the mock; the testnet build sends a real passkey-signed
 * transaction to Arrha's test account (send-demo-recipient.testnet.spec.ts).
 * Set ARRHA_SHOTS to a folder to save the screens.
 */
const SHOTS = process.env.ARRHA_SHOTS;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

const MOCK_RECIPIENT = "GBUBEI34QYB2ISEKU2FLYWIBCO4AQKOO5UZQTVDSJBW2ZQGG5ZVOW46E";

for (const phone of [
  {
    name: "iPhone 390",
    tag: "iphone-390",
    viewport: { width: 390, height: 844 },
    ua: devices["iPhone 14"].userAgent,
  },
  {
    name: "Android 412",
    tag: "android-412",
    viewport: { width: 412, height: 915 },
    ua: devices["Pixel 7"].userAgent,
  },
]) {
  test.describe(phone.name, () => {
    test.use({ viewport: phone.viewport, userAgent: phone.ua, hasTouch: true, isMobile: true });

    test("one tap picks the demo hotel and the send goes to it", async ({ page }) => {
      await page.goto("/wallet");
      await page.getByRole("button", { name: /Try with a demo wallet/ }).click();
      await expect(page.getByTestId("balances")).toContainText("$250");
      await page.getByRole("button", { name: "Send USDC", exact: true }).click();

      const chip = page.getByTestId("send-demo-chip");
      await expect(chip).toHaveText("Send to a demo hotel");
      await chip.scrollIntoViewIfNeeded();
      await shot(page, `${phone.tag}-1-chip`);
      await expect(page.getByTestId("send-panel")).toContainText(
        "Test money goes back to Arrha's test pool.",
      );
      await chip.click();
      const picked = page.getByTestId("send-demo-picked");
      await expect(picked).toContainText("Send to Demo Hotel, test only");
      await expect(page.getByLabel("Send to (Stellar address)", { exact: true })).toHaveCount(0);
      // The raw address is only under Details.
      expect(await page.locator("main").innerText()).not.toContain(MOCK_RECIPIENT);
      await picked.locator("summary").click();
      await picked.getByTestId("address-reveal").click();
      await expect(picked.locator("details")).toContainText(MOCK_RECIPIENT);
      await picked.scrollIntoViewIfNeeded();
      await shot(page, `${phone.tag}-2-picked-details`);

      await page.getByLabel("Send amount ($, test USDC)", { exact: true }).fill("5");
      await page.getByRole("button", { name: "Send", exact: true }).click();
      const receipt = page.getByTestId("receipt").filter({ hasText: "Sent $5" });
      await expect(receipt).toBeVisible();
      await expect(receipt).toContainText("Demo Hotel, test only");
      await expect(page.getByTestId("balances")).toContainText("$245");
      await receipt.scrollIntoViewIfNeeded();
      await shot(page, `${phone.tag}-3-sent`);

      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(wide).toBeLessThanOrEqual(phone.viewport.width);
    });

    test("a comma amount sends, and no field is small enough for iOS to zoom the page", async ({
      page,
    }) => {
      const small = () =>
        page.evaluate(() =>
          [...document.querySelectorAll("input:not([type=checkbox]):not([type=radio]), select")]
            .map((e) => ({ id: e.id, px: parseFloat(getComputedStyle(e).fontSize) }))
            .filter((e) => e.px < 16),
        );
      await page.goto("/wallet");
      await page.getByRole("button", { name: /Try with a demo wallet/ }).click();
      await page.getByRole("button", { name: "Send USDC", exact: true }).click();
      await expect(page.getByLabel("Send to (Stellar address)", { exact: true })).toBeVisible();
      expect(await small()).toEqual([]);
      await page.getByTestId("send-demo-chip").click();
      await page.getByLabel("Send amount ($, test USDC)", { exact: true }).fill("12,5");
      await page.getByRole("button", { name: "Send", exact: true }).click();
      await expect(page.getByTestId("receipt").filter({ hasText: "Sent $12.50" })).toBeVisible();

      await page.goto("/merchant");
      await expect(page.locator("input[inputmode=decimal]").first()).toBeVisible();
      expect(await small()).toEqual([]);
    });

    test("the address field is still there: Use another address brings it back", async ({
      page,
    }) => {
      await page.goto("/wallet");
      await page.getByRole("button", { name: /Try with a demo wallet/ }).click();
      await page.getByRole("button", { name: "Send USDC", exact: true }).click();
      await page.getByTestId("send-demo-chip").click();
      await page.getByRole("button", { name: "Use another address" }).click();
      const to = page.getByLabel("Send to (Stellar address)", { exact: true });
      await expect(to).toBeVisible();
      await expect(to).toHaveValue("");
      await expect(page.getByTestId("send-demo-chip")).toBeVisible();
    });
  });
}
