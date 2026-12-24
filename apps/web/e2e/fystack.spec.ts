/**
 * Fystack settlement on the mock adapter (ARRHA_FYSTACK_MODE=mock, offline demo backend): the
 * desk sends USDC to its Fystack wallet, a signed deposit webhook arrives, the desk shows
 * "Received in Fystack wallet". No Fystack account, no network.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./helpers/client";
import { depositEvent, signWebhook } from "./helpers/fystack";
import {
  MOCK_DEPOSIT_ADDRESS,
  MOCK_USDC_ASSET_ID,
  MOCK_WALLET_ID,
} from "../src/lib/fystack/config";

test("the desk links to its own Settlement page, with the panel there only", async ({ page }) => {
  await page.goto("/merchant");
  await expect(page.getByTestId("fystack-panel")).toHaveCount(0);
  await page.getByTestId("settlement-link").click();
  await expect(page).toHaveURL(/\/merchant\/settlement$/);
  await expect(page.getByRole("heading", { name: "Settlement", exact: true })).toBeVisible();
  await expect(page.getByTestId("fystack-panel")).toBeVisible();
  await page.getByRole("link", { name: "← Front desk" }).click();
  await expect(page.getByRole("heading", { name: "Front desk", exact: true })).toBeVisible();
});

test("settle to the Fystack wallet, confirmed by a signed webhook", async ({ page, request }) => {
  await page.goto("/merchant/settlement");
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
  await page.goto("/merchant/settlement");
  const panel = page.getByTestId("fystack-panel");
  await expect(panel.getByTestId("fystack-address")).toBeVisible();
  return panel;
}

test("two desk tabs cannot both pay: one payment, the other tab waits", async ({ context }) => {
  const a = await openDesk(await context.newPage());
  const b = await openDesk(await context.newPage());
  await a.getByLabel("Amount to settle (USDC)").fill("3");
  await b.getByLabel("Amount to settle (USDC)").fill("4");

  // Both tabs submit at the same moment. A click is not enough: once tab A's pending record
  // reaches tab B (the storage event), B's button is disabled and Playwright's click waits until
  // A's payment has landed, and then a second payment is rightly allowed. Submitting the forms
  // directly bypasses the button, so this exercises the real guard: the cross-tab lock and the
  // re-read of storage before signing.
  await Promise.all(
    [a, b].map((panel) =>
      panel.evaluate((el) => {
        el.querySelector("form")?.requestSubmit();
      }),
    ),
  );

  // Exactly one payment, seen by both tabs, and it is still unresolved: both sends were decided
  // while it was pending, so the other tab was refused, not allowed after it landed.
  for (const panel of [a, b]) {
    await expect(panel.getByTestId("fystack-settlement")).toHaveCount(1);
  }
  const stored = await a.evaluate(
    () =>
      JSON.parse(window.localStorage.getItem("arrha.fystack-settlements.v2") ?? "[]") as {
        chain: string;
      }[],
  );
  expect(stored.map((s) => s.chain)).toEqual(["pending"]);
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

/** Puts one mock settlement whose outcome is "unknown" in the desk's storage, then reloads. */
async function seedUnknown(page: Page, txHash: string, sentAgoMs = 600_000) {
  await page.goto("/merchant/settlement");
  await page.evaluate(
    ([hash, ago]) => {
      window.localStorage.setItem(
        "arrha.fystack-settlements.v2",
        JSON.stringify([
          {
            txHash: hash,
            amount: "70000000",
            to: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
            sentAt: new Date(Date.now() - ago).toISOString(),
            mock: true,
            chain: "unknown",
            submittedLedger: 0,
            maxLedger: 0,
            received: null,
          },
        ]),
      );
    },
    [txHash, sentAgoMs] as const,
  );
  await page.reload();
  const panel = page.getByTestId("fystack-panel");
  await expect(panel.getByTestId("fystack-address")).toBeVisible();
  return panel;
}

test("an 'unknown' payment blocks sending until the chain proves it", async ({ page }) => {
  const panel = await seedUnknown(page, "a1".repeat(32));
  const unknown = panel.getByTestId("fystack-unknown");
  await expect(unknown).toContainText("7.00 USDC may have landed");
  await panel.getByLabel("Amount to settle (USDC)").fill("2");
  await expect(panel.getByRole("button", { name: "Send to Fystack wallet" })).toBeDisabled();

  // The (mock) chain finds it: proven, so the block lifts and nothing asks to send again.
  await unknown.getByRole("button", { name: "Check again" }).click();
  await expect(unknown).toHaveCount(0);
  await expect(panel.getByTestId("fystack-settlement")).toContainText("waiting for Fystack");
  await expect(panel.getByRole("button", { name: "Send to Fystack wallet" })).toBeEnabled();
});

test("an 'unknown' payment: a new send only after a deliberate acknowledgement", async ({
  page,
}) => {
  const panel = await seedUnknown(page, "b2".repeat(32));
  const unknown = panel.getByTestId("fystack-unknown");
  const allow = unknown.getByRole("button", { name: "Allow a new payment" });
  await expect(allow).toBeDisabled();
  await unknown
    .getByLabel(/did not land\. If it did, a new payment pays the Fystack wallet twice/)
    .check();
  await allow.click();

  await expect(unknown).toHaveCount(0);
  await expect(panel.getByTestId("fystack-settlement")).toContainText("you allowed a new payment");
  await panel.getByLabel("Amount to settle (USDC)").fill("2");
  await panel.getByRole("button", { name: "Send to Fystack wallet" }).click();
  await expect(panel.getByTestId("fystack-settlement")).toHaveCount(2);
  // The acknowledgement survives a reload.
  await page.reload();
  await expect(page.getByTestId("fystack-unknown")).toHaveCount(0);
});

test("the risk tick belongs to one check: 'Check again' clears it", async ({ page }) => {
  // Sent "in the future": the mock chain cannot find it, so it stays unknown.
  const panel = await seedUnknown(page, "c3".repeat(32), -3_600_000);
  const unknown = panel.getByTestId("fystack-unknown");
  const tick = unknown.getByRole("checkbox");
  await tick.check();
  await expect(unknown.getByRole("button", { name: "Allow a new payment" })).toBeEnabled();
  await unknown.getByRole("button", { name: "Check again" }).click();
  await expect(panel.getByText("Still no proof either way")).toBeVisible();
  await expect(tick).not.toBeChecked();
  await expect(unknown.getByRole("button", { name: "Allow a new payment" })).toBeDisabled();
});

test("an unreadable record fails closed: kept aside, Send off until set aside", async ({
  page,
}) => {
  await page.goto("/merchant/settlement");
  await page.evaluate(() => {
    window.localStorage.setItem("arrha.fystack-settlements.v2", "[{broken");
  });
  await page.reload();
  const panel = page.getByTestId("fystack-panel");
  await expect(panel.getByTestId("fystack-address")).toBeVisible();
  const corrupt = panel.getByTestId("fystack-corrupt");
  await expect(corrupt).toContainText("could not be read");
  await panel.getByLabel("Amount to settle (USDC)").fill("1");
  await expect(panel.getByRole("button", { name: "Send to Fystack wallet" })).toBeDisabled();
  // Kept aside at once, and the original is not touched.
  expect(
    await page.evaluate(() => [
      window.localStorage.getItem("arrha.fystack-settlements.v2"),
      window.localStorage.getItem("arrha.fystack-settlements.v2.unreadable"),
    ]),
  ).toEqual(["[{broken", "[{broken"]);

  const go = corrupt.getByRole("button", { name: "Keep it aside and start a new list" });
  await expect(go).toBeDisabled();
  await corrupt.getByRole("checkbox").check();
  await go.click();
  await expect(corrupt).toHaveCount(0);
  await expect(panel.getByText("kept under")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Send to Fystack wallet" })).toBeEnabled();
  expect(
    await page.evaluate(() =>
      window.localStorage.getItem("arrha.fystack-settlements.v2.unreadable"),
    ),
  ).toBe("[{broken");
});

test("the way back to the desk is a full tap target (iPhone test, 24 Dec)", async ({ page }) => {
  // The mock desk is always set up, so its empty state is put together here with the page's own
  // stylesheet: the sentence, and the link in it.
  await page.goto("/merchant/settlement");
  await expect(page.getByTestId("fystack-panel")).toBeVisible();
  const height = await page.evaluate(() => {
    const names = [...document.styleSheets].flatMap((sheet) =>
      [...sheet.cssRules].map((r) => (r instanceof CSSStyleRule ? r.selectorText : "")),
    );
    const name = names.map((s) => /^\.([\w-]*deskLink[\w-]*)$/.exec(s)?.[1]).find(Boolean);
    const p = document.createElement("p");
    const a = document.createElement("a");
    a.href = "/merchant";
    a.textContent = "Go to the front desk";
    if (name) a.className = name;
    p.append("Set up the front desk in this tab first, then come back here. ", a);
    document.querySelector("[data-testid=settlement-page]")?.append(p);
    return a.getBoundingClientRect().height;
  });
  expect(height).toBeGreaterThanOrEqual(44);
});
