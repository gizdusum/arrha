/**
 * Fystack settlement on the mock adapter (ARRHA_FYSTACK_MODE=mock, offline demo backend): the
 * desk sends USDC to its Fystack wallet, a signed deposit webhook arrives, the desk shows
 * "Received in Fystack wallet". No Fystack account, no network.
 */
import { type Page, expect, test } from "@playwright/test";
import { depositEvent, signWebhook } from "./helpers/fystack";
import {
  MOCK_DEPOSIT_ADDRESS,
  MOCK_USDC_ASSET_ID,
  MOCK_WALLET_ID,
} from "../src/lib/fystack/config";

test("settle to the Fystack wallet, confirmed by a signed webhook", async ({ page, request }) => {
  await page.goto("/merchant");
  const panel = page.getByTestId("fystack-panel");
  await expect(panel.getByRole("heading", { name: "Settlement wallet (Fystack)" })).toBeVisible();
  await expect(panel.getByTestId("fystack-address")).toContainText(MOCK_DEPOSIT_ADDRESS.slice(-6));

  await panel.getByLabel("Amount to settle (USDC)").fill("12.5");
  await panel.getByRole("button", { name: "Send to Fystack wallet" }).click();
  const row = panel.getByTestId("fystack-settlement").first();
  await expect(row).toContainText("12.50 USDC");
  // The (mock) network takes a moment; then the desk waits for Fystack's webhook.
  await expect(row).toContainText("waiting for Fystack", { timeout: 10_000 });
  const txHash = (await row.getByTestId("fystack-mock-tx").getAttribute("data-tx")) ?? "";
  expect(txHash).toMatch(/^[0-9a-f]{64}$/);

  const event = depositEvent({
    txHash,
    toAddress: MOCK_DEPOSIT_ADDRESS,
    walletId: MOCK_WALLET_ID,
    assetId: MOCK_USDC_ASSET_ID,
  });

  // Unsigned and wrongly signed deliveries are refused and change nothing.
  const unsigned = await request.post("/api/fystack/webhook", { data: event });
  expect(unsigned.status()).toBe(401);
  const forged = await request.post("/api/fystack/webhook", {
    data: event,
    headers: { "x-webhook-signature": signWebhook(event, "33".repeat(32)) },
  });
  expect(forged.status()).toBe(401);
  const before = await request.get(`/api/fystack/settlement?tx=${txHash}`);
  expect(await before.json()).toEqual({ received: false });

  const signed = { "x-webhook-signature": signWebhook(event) };
  const ok = await request.post("/api/fystack/webhook", { data: event, headers: signed });
  expect(ok.status()).toBe(200);
  // Replayed: acknowledged, counted once.
  const replay = await request.post("/api/fystack/webhook", { data: event, headers: signed });
  expect(await replay.json()).toEqual({ ok: true, duplicate: true });

  await expect(row.getByTestId("fystack-received")).toHaveText("Received in Fystack wallet", {
    timeout: 15_000,
  });
});

async function openDesk(page: Page) {
  await page.goto("/merchant");
  const panel = page.getByTestId("fystack-panel");
  await expect(panel.getByTestId("fystack-address")).toBeVisible();
  return panel;
}

test("two desk tabs cannot both pay: one payment, the other tab waits", async ({ context }) => {
  const a = await openDesk(await context.newPage());
  const b = await openDesk(await context.newPage());
  await a.getByLabel("Amount to settle (USDC)").fill("3");
  await b.getByLabel("Amount to settle (USDC)").fill("4");

  // Both press Send at the same moment, before either tab has heard of the other's payment.
  await Promise.all([
    a.getByRole("button", { name: "Send to Fystack wallet" }).click(),
    b.getByRole("button", { name: "Send to Fystack wallet" }).click(),
  ]);

  // Exactly one payment, seen by both tabs; the other tab says why it did not send.
  for (const panel of [a, b]) {
    await expect(panel.getByTestId("fystack-settlement")).toHaveCount(1);
  }
  const refusal = "Another payment from this desk is still unconfirmed";
  await expect
    .poll(async () => (await a.getByText(refusal).count()) + (await b.getByText(refusal).count()))
    .toBe(1);

  // While it is unresolved, neither tab can send; once it lands, both can again. Read the line
  // and the button in one step: the mock payment lands after a few seconds.
  for (const panel of [a, b]) {
    const state = await panel.evaluate((el) => ({
      unresolved: el.querySelector('[data-testid="fystack-unresolved"]') !== null,
      disabled: el.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled ?? false,
    }));
    expect(state.disabled || !state.unresolved).toBe(true);
  }
  for (const panel of [a, b]) {
    await expect(panel.getByTestId("fystack-unresolved")).toHaveCount(0, { timeout: 10_000 });
    await expect(panel.getByTestId("fystack-settlement")).toContainText("waiting for Fystack");
  }
  await b.getByLabel("Amount to settle (USDC)").fill("4");
  await expect(b.getByRole("button", { name: "Send to Fystack wallet" })).toBeEnabled();
});
