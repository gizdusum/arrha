/**
 * TESTNET (docs/sealed-fixes.md): the desk's page is reloaded while its test account is being set
 * up. The desk keeps its key, says what happened and finishes with one more tap, or simply opens
 * when the first try landed after all. Never a second desk.
 */
import { expect, test, type Page } from "@playwright/test";

test.skip(!process.env.E2E_TESTNET, "Testnet run: pnpm --filter @arrha/web test:e2e:testnet");

const CHAIN_STEP = { timeout: 90_000 };
const SHOTS = process.env.ARRHA_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const deskKey = () => sessionStorage.getItem("arrha.demo-merchant-key.v1");

for (const cut of ["friendbot.stellar.org", "sendTransaction"] as const)
  test(`a reload during the desk's setup, at ${cut}`, async ({ page }) => {
    await page.goto("/merchant");
    const setUp = page.getByRole("button", { name: "Set up the front desk", exact: true });
    await expect(setUp).toBeEnabled(CHAIN_STEP);
    // In sight, not inside "Details" (docs/sealed-fixes.md).
    await expect(page.getByTestId("desk-tab-hint")).toBeVisible();
    const key = await page.evaluate(deskKey);
    const reached = page.waitForRequest(
      (r) => r.url().includes(cut) || (r.postData() ?? "").includes(cut),
      CHAIN_STEP,
    );
    await setUp.click();
    await reached;
    await page.reload();

    const notice = page.getByTestId("setup-interrupted");
    const form = page.getByRole("heading", { name: "Open holds" });
    await expect(notice.or(form).first()).toBeVisible(CHAIN_STEP);
    if (cut === "friendbot.stellar.org") {
      await expect(notice).toContainText("The page was reloaded before the front desk was ready.");
      await shot(page, "reload-desk");
      await page.getByRole("button", { name: "Finish setting up", exact: true }).click();
    }
    await expect(form).toBeVisible(CHAIN_STEP);
    expect((await page.evaluate(deskKey)) === key, "the same desk key").toBe(true);

    // A ready desk has nothing left to say about it.
    await page.reload();
    await expect(form).toBeVisible(CHAIN_STEP);
    await expect(notice).toHaveCount(0);
  });

test("a reload while the guided demo sets the desk up, on a phone, in Turkish", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("arrha-theme", "dawn"));
  await page.goto("/app/demo?lang=tr");
  const go = page.locator(".demo-foot .btn-primary");
  await go.click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("204");
  await expect(go).toBeEnabled(CHAIN_STEP);
  const key = await page.evaluate(deskKey);
  const reached = page.waitForRequest((r) => r.url().includes("friendbot"), CHAIN_STEP);
  await go.click();
  await reached;
  await page.reload();

  await expect(page.getByTestId("setup-interrupted")).toContainText(
    "Resepsiyon hazır olmadan sayfa yenilendi.",
    CHAIN_STEP,
  );
  await shot(page, "reload-demo");
  // The same button finishes the setup and sends the request.
  await go.click();
  await expect(page.getByTestId("story-waiting")).toBeVisible(CHAIN_STEP);
  expect((await page.evaluate(deskKey)) === key, "the same desk key").toBe(true);
});
