import { expect, test, type Page } from "@playwright/test";

/** What the iPhone-size test of 24 Dec 2026 found on the live site (docs/sealed-fixes.md). */
test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });

const LANGS = ["en", "tr"] as const;

async function createRequest(page: Page): Promise<string> {
  await page.goto("/merchant");
  await page.getByLabel("Amount ($, test USDC)", { exact: true }).fill("20");
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  await expect(page.getByTestId("share-link")).toHaveValue(/\/wallet\?hold=/);
  return page.getByTestId("share-link").inputValue();
}

test.describe("a request that ran out", () => {
  test("closes on the open page of a guest without a wallet, with its date the next day", async ({
    page,
    context,
  }) => {
    const link = await createRequest(page);
    const guest = await context.newPage();
    await guest.clock.install();
    await guest.goto(link);
    await expect(guest.getByTestId("wallet-request")).toBeVisible();
    await expect(guest.getByText("Open your wallet to answer")).toBeVisible();

    await guest.clock.fastForward("49:00:00");
    await expect(guest.getByRole("heading", { name: "This request is closed" })).toBeVisible();
    await expect(guest.getByTestId("wallet-request")).toHaveCount(0);
    const next = guest.getByTestId("closed-request-next");
    await expect(next).toContainText(/^Ended \w{3} \d{1,2} \w{3}( \d{4})? at \d\d:\d\d\. /);
    await expect(next).toContainText("Ask the merchant for a new link or QR code.");
    // A wallet can still be opened, for its own sake.
    await expect(
      guest.getByRole("heading", { name: "Open your wallet", exact: true }),
    ).toBeVisible();
    await expect(guest.getByText("Open your wallet to answer")).toHaveCount(0);

    // Opened late: the same, in Turkish.
    await guest.goto(`${link}&lang=tr`);
    await expect(guest.getByRole("heading", { name: "Bu istek kapandı" })).toBeVisible();
    await expect(guest.getByTestId("closed-request-next")).toContainText(
      "İşletmeden yeni bir bağlantı ya da QR kod isteyin.",
    );
  });

  test("closes for a signed-in guest too", async ({ page, context }) => {
    const link = await createRequest(page);
    const guest = await context.newPage();
    await guest.clock.install();
    await guest.goto(link);
    await guest.getByRole("button", { name: /demo wallet/ }).click();
    await expect(guest.getByRole("button", { name: "Review and approve" })).toBeVisible();
    await guest.clock.fastForward("49:00:00");
    await expect(guest.getByRole("heading", { name: "This request is closed" })).toBeVisible();
    await expect(guest.getByRole("button", { name: "Review and approve" })).toHaveCount(0);
  });
});

test("only an address that names a request can hold a broken request link", async ({ page }) => {
  const refused = page.getByText(/This hold request link is not valid|bağlantısı geçerli değil/);
  for (const query of ["?lang=en", "?lang=tr", "?handoff=h1.x", "?utm_source=mail"]) {
    await page.goto(`/wallet${query}`);
    await expect(page.getByRole("button", { name: /demo wallet|demo cüzdan/i })).toBeVisible();
    // Long enough for the page to have tried the address.
    await page.waitForTimeout(600);
    await expect(refused, query).toHaveCount(0);
  }
  for (const query of ["?hold=nothing", "?req=garbage", "?req=", "?req=garbage&lang=tr"]) {
    await page.goto(`/wallet${query}`);
    await expect(refused, query).toBeVisible();
  }
});
