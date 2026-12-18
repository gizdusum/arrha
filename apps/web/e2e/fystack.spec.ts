/**
 * Fystack settlement on the mock adapter (ARRHA_FYSTACK_MODE=mock, offline demo backend): the
 * desk sends USDC to its Fystack wallet, a signed deposit webhook arrives, the desk shows
 * "Received in Fystack wallet". No Fystack account, no network.
 */
import { expect, test } from "@playwright/test";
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
  await expect(row).toContainText("waiting for Fystack");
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
