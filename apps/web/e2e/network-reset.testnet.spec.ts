/**
 * TESTNET (docs/sealed-fixes.md): what an old browser shows after Stellar resets its test network.
 * The desk part runs on the real testnet, with this browser's scan position put millions of
 * ledgers ahead, as a reset leaves it. The wallet part answers "no such entry" for every ledger
 * entry, as the network does until the contracts are put back.
 */
import { expect, test, type Page } from "@playwright/test";
import { addVirtualAuthenticator } from "./helpers/webauthn";

test.skip(!process.env.E2E_TESTNET, "Testnet run: pnpm --filter @arrha/web test:e2e:testnet");

const CHAIN_STEP = { timeout: 90_000 };
const SHOTS = process.env.ARRHA_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
const OLD_WALLET = "CCZCVYWSXRSOIDA4LSUZBQHCTXDRFNKAMCZF5JKVPP4W6U6CPIYPVXNP";

test("a desk with holds from before the reset says so once and works on", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/merchant");
  const setUp = page.getByRole("button", { name: "Set up the front desk", exact: true });
  await expect(setUp).toBeEnabled(CHAIN_STEP);
  await setUp.click();
  await page.getByRole("heading", { name: "Open holds" }).waitFor(CHAIN_STEP);
  // The desk's first look at the network leaves its position in this browser.
  const position = await page.waitForFunction(
    () => {
      const saved = JSON.parse(localStorage.getItem("arrha.smart-account-backend.v1") ?? "{}") as {
        scans?: Record<string, unknown>;
      };
      return Object.keys(saved.scans ?? {})[0];
    },
    undefined,
    CHAIN_STEP,
  );
  const merchant = await position.jsonValue();

  await page.evaluate(
    ([m, payer]) => {
      const at = new Date().toISOString();
      const request = {
        v: 1,
        id: "before-reset",
        merchant: m,
        merchantName: "Hotel",
        reference: "Old room",
        token: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
        amount: "2000000000",
        expiresAt: new Date(Date.now() + 5 * 86_400_000).toISOString(),
      };
      localStorage.setItem(
        "arrha.smart-account-backend.v1",
        JSON.stringify({
          requests: {
            [request.id]: {
              request,
              status: "approved",
              payer,
              ruleId: 1,
              createdAt: at,
              updatedAt: at,
              rev: 1,
              events: [{ kind: "approved", at }],
            },
          },
          scans: { [m ?? ""]: { fromLedger: 400_000_000, holds: [] } },
          steps: {},
          sent: {},
        }),
      );
    },
    [merchant, OLD_WALLET] as const,
  );
  await page.reload();
  const card = page.getByTestId("network-reset");
  await expect(card).toBeVisible(CHAIN_STEP);
  await expect(card).toContainText("Test money only, nothing real is lost.");
  await expect(page.getByText("Old room")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shot(page, "reset-desk");
  await page.getByRole("button", { name: "Got it" }).click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("Live · checks every 15 s")).toBeVisible(CHAIN_STEP);
  await expect(card).toHaveCount(0);
});

test("before the contracts are back: the new-wallet card, then a plain reason", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await addVirtualAuthenticator(page);
  await page.route("https://soroban-testnet.stellar.org/**", async (route) => {
    const body = route.request().postDataJSON() as { id: unknown; method: string } | null;
    if (body?.method !== "getLedgerEntries") return route.continue();
    await route.fulfill({
      json: { jsonrpc: "2.0", id: body.id, result: { entries: [], latestLedger: 5_000 } },
    });
  });
  await page.addInitScript((address) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem(
      "arrha.wallet-session.v1",
      JSON.stringify({ mode: "passkey", address, credentialId: "old-passkey" }),
    );
  }, OLD_WALLET);
  await page.goto("/wallet");
  await expect(page.getByTestId("stale-wallet")).toContainText(
    "from before the test network was reset",
    CHAIN_STEP,
  );
  await shot(page, "reset-wallet");
  await page.getByRole("button", { name: "Create a new wallet" }).click();
  await expect(page.locator("main")).toContainText(
    "contracts are not on the test network right now",
    CHAIN_STEP,
  );
  await shot(page, "reset-create");
  expect(await page.locator("main").innerText()).not.toMatch(/\b[A-Z]{2,}_[A-Z_]+\b/);
});
