import { devices, expect, test, type Page } from "@playwright/test";
import { openApprovalSheet } from "./helpers/wallet";

/** The last look at the phone screens, 25 Dec 2026 (docs/sealed-fixes.md). */
test.use({
  viewport: { width: 402, height: 780 },
  userAgent: devices["iPhone 15 Pro"].userAgent,
  hasTouch: true,
  isMobile: true,
});

async function createRequest(page: Page, amount: string): Promise<string> {
  await page.goto("/merchant");
  await page.getByLabel("Amount ($, test USDC)", { exact: true }).fill(amount);
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  await expect(page.getByTestId("share-link")).toHaveValue(/\/wallet\?hold=/);
  return page.getByTestId("share-link").inputValue();
}

/** The guest's page with a $20 request open. */
async function openRequest(page: Page): Promise<void> {
  const link = await createRequest(page, "20");
  await page.goto(link);
  await page.getByRole("button", { name: /demo wallet/ }).click();
  await expect(page.getByTestId("wallet-request")).toBeVisible();
}

test("one tap on the approval receipt's × puts it away", async ({ page }) => {
  await openRequest(page);
  // As on the network: the request is read as being approved while the approval is on its way,
  // and the read that shows the hold comes after the approval's own answer.
  await page.evaluate(() => {
    window.localStorage.setItem("arrha.mock-latency", "1200");
    window.localStorage.setItem("arrha.mock-read-latency", "400");
  });
  const sheet = await openApprovalSheet(page);
  await sheet.getByRole("button", { name: "Approve hold", exact: true }).click();
  const receipt = page.getByTestId("wallet-receipt");
  await expect(receipt).toContainText("$20");
  await expect(page.getByRole("heading", { name: "Active holds (1)" })).toBeVisible();
  await receipt.getByRole("button", { name: "Dismiss" }).click();
  await expect(receipt).toHaveCount(0);
});
