import { expect, test } from "@playwright/test";
import { addVirtualAuthenticator } from "./helpers/webauthn";

/**
 * "Send to a demo hotel" on Stellar TESTNET is a real transaction: a passkey wallet sends test
 * USDC through its `execute`, signed with the passkey and sponsored by the relay, to Arrha's
 * test account (the sponsor's public key unless ARRHA_DEMO_RECIPIENT is set). The transaction
 * is then read back from Horizon: successful, and the test USDC went to that account.
 *
 *   pnpm --filter @arrha/web test:e2e:testnet e2e/send-demo-recipient.testnet.spec.ts
 */
test.skip(!process.env.E2E_TESTNET, "run with pnpm --filter @arrha/web test:e2e:testnet");

const CHAIN_STEP = { timeout: 120_000 };
const HORIZON = "https://horizon-testnet.stellar.org";

test("a guest sends $3 to the demo hotel: a real testnet transfer to Arrha's test account", async ({
  page,
}) => {
  await addVirtualAuthenticator(page);
  await page.goto("/wallet");
  await page.getByRole("button", { name: /^Create wallet with / }).click();
  // The faucet's note, or the money itself: the note goes once it is in (Android QA, 22 Dec).
  await expect(
    page
      .getByText(/Test USDC is on its way/)
      .or(page.getByText("$250 free to use"))
      .first(),
  ).toBeVisible(CHAIN_STEP);
  await expect
    .poll(
      async () => {
        await page.reload();
        const box = page.getByTestId("balances");
        await expect(box).not.toContainText("…", { timeout: 30_000 });
        return (await page.getByTestId("balance-total").textContent())?.trim();
      },
      { timeout: 90_000, intervals: [3_000] },
    )
    .toMatch(/^\$250/);

  await page.getByRole("button", { name: "Send USDC", exact: true }).click();
  await page.getByTestId("send-demo-chip").click();
  const picked = page.getByTestId("send-demo-picked");
  await expect(picked).toContainText("Send to Demo Hotel, test only");
  await picked.locator("summary").click();
  const recipient = await picked.locator(".address code").first().getAttribute("title");
  expect(recipient).toMatch(/^[GC][A-Z2-7]{55}$/);
  console.log(`[testnet] demo recipient: ${recipient ?? "?"}`);

  await page.getByLabel("Send amount ($, test USDC)", { exact: true }).fill("3");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const receipt = page.getByTestId("receipt").filter({ hasText: "Sent $3" });
  await expect(receipt).toBeVisible(CHAIN_STEP);
  await expect(receipt).toContainText("Demo Hotel, test only");
  const href = await receipt.getByTestId("tx-link").getAttribute("href");
  const hash = /tx\/([0-9a-f]{64})/.exec(href ?? "")?.[1];
  expect(hash, `tx link: ${href ?? "none"}`).toBeTruthy();
  console.log(`[testnet] demo send tx: ${hash ?? "?"}`);

  // Horizon: the transaction succeeded and moved 3 test USDC to the demo recipient.
  const tx = (await (await fetch(`${HORIZON}/transactions/${hash ?? ""}`)).json()) as {
    successful?: boolean;
  };
  expect(tx.successful).toBe(true);
  const ops = (await (await fetch(`${HORIZON}/transactions/${hash ?? ""}/operations`)).json()) as {
    _embedded: {
      records: {
        type: string;
        asset_balance_changes?: { asset_code?: string; to?: string; amount?: string }[];
      }[];
    };
  };
  const changes = ops._embedded.records.flatMap((r) => r.asset_balance_changes ?? []);
  expect(changes).toContainEqual(
    expect.objectContaining({ asset_code: "USDC", to: recipient, amount: "3.0000000" }),
  );
});
