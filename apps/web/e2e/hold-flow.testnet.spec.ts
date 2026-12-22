import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import type { VirtualAuthenticator } from "./helpers/webauthn";
import { addVirtualAuthenticator } from "./helpers/webauthn";
import { approveHold } from "./helpers/wallet";

/**
 * The whole hold flow on Stellar TESTNET, through the real relay:
 * merchant setup → request → passkey wallet + faucet drip → approve (passkey) → payer spend via
 * execute → partial capture → over-capture refused by the network → release.
 *
 * Opt-in and slow (every step waits for ledgers):
 *   pnpm --filter @arrha/web test:e2e:testnet
 * Uses playwright.testnet.config.ts, which starts the app on the smart-account backend.
 */
test.skip(!process.env.E2E_TESTNET, "run with pnpm --filter @arrha/web test:e2e:testnet");

const CHAIN_STEP = { timeout: 120_000 };

/** Logs the step's on-chain identifiers so a run leaves evidence in its output. */
function note(label: string, value: string | null) {
  console.log(`[testnet] ${label}: ${value ?? "?"}`);
}

/** The guest's balances once they have loaded ("…" while loading). */
async function balances(page: Page) {
  const box = page.getByTestId("balances");
  await expect(box).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
  // Phase 2 card: "$250" plus a "test USDC" tag, then legend lines "$50 free to use" and
  // "$200 on hold for …" (the held line only while something is held).
  const money = (text: string | null, after = "") =>
    new RegExp(`(\\$[\\d,.]+)${after}`).exec(text ?? "")?.[1] ?? "$0";
  const legend = (await box.locator(".gw-legend").textContent()) ?? "";
  return {
    available: money(legend, " free"),
    held: money(legend, " on hold"),
    total: money(await box.getByTestId("balance-total").textContent()),
  };
}

/**
 * A second browser context (no localStorage, no IndexedDB from the first) whose authenticator
 * holds a copy of the guest's passkey, as a synced passkey would be on another device. "I
 * already have a wallet" must find and open the same wallet from the passkey alone.
 */
async function openOnSecondDevice(
  other: BrowserContext,
  auth: VirtualAuthenticator,
  wallet: string,
): Promise<Page> {
  const [credential] = await auth.exportCredentials();
  if (!credential?.isResidentCredential) throw new Error("expected one discoverable passkey");
  const page = await other.newPage();
  const otherAuth = await addVirtualAuthenticator(page, other);
  await otherAuth.importCredential(credential);
  await page.goto("/wallet");
  await page.getByRole("button", { name: "I already have a wallet", exact: true }).click();
  await expect(page.getByTestId("account-details")).toContainText(
    "Passkey wallet on Stellar testnet",
    CHAIN_STEP,
  );
  // The address is folded under "Details" (beta UX phase 1); the attribute is read all the same.
  expect(
    await page
      .getByTestId("account-details")
      .locator(".address code")
      .first()
      .getAttribute("title"),
  ).toBe(wallet);
  note("opened on a second device", wallet);
  return page;
}

test("hold flow on testnet: approve, partial capture, over-capture refused, release", async ({
  page,
  context,
  browser,
}) => {
  // --- Merchant: a fresh demo key, funded by friendbot, with a USDC trustline.
  await page.goto("/merchant");
  await page.getByRole("button", { name: "Set up the front desk", exact: true }).click(CHAIN_STEP);
  const deskAddress = page.getByTestId("desk-address").locator(".address code");
  // The desk's address is folded under "Desk details" (beta UX phase 1).
  await page.getByText("Desk details", { exact: true }).click(CHAIN_STEP);
  await expect(deskAddress).toBeVisible(CHAIN_STEP);
  note("merchant", await deskAddress.getAttribute("title"));

  await page.getByLabel("Reference", { exact: true }).fill("Room 204");
  await page.getByLabel("Amount ($, test USDC)", { exact: true }).fill("20");
  await page.getByRole("radio", { name: "1 hour (demo)" }).check();
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  // The chosen hour reaches the request (the iPhone bug of 20 Dec sent "1 night").
  await expect(page.getByTestId("share-ends")).toHaveText(/^Ends (today|tomorrow) at \d{2}:\d{2}$/);
  // The link waits for its beta guest pass (none when the gate is off).
  await expect(page.getByTestId("share-link")).toHaveValue(/\/wallet\?/);
  const link = await page.getByTestId("share-link").inputValue();
  expect(link).toContain("/wallet?req=");

  // --- Guest: opens the link, creates a passkey wallet (factory.deploy through the relay; the
  // factory installs the guard on rule 0),
  // and gets test USDC from the faucet (ARRHA_FAUCET_AMOUNT, default 250).
  const guest = await context.newPage();
  const auth = await addVirtualAuthenticator(guest);
  await guest.goto(link);
  // The request is shown before sign-in, with the address it pays to (audit W-01, W-13).
  const preview = guest.getByTestId("wallet-request");
  await expect(preview).toContainText("$20");
  await preview.getByTestId("request-details").getByText("Details", { exact: true }).click();
  await expect(preview.getByTestId("pays-to")).toBeVisible();
  await expect(preview.getByTestId("request-ends")).toHaveText(
    (await page.getByTestId("share-ends").textContent()) ?? "",
  );
  await guest.getByRole("button", { name: /^Create wallet with / }).click();
  await expect(guest.getByTestId("account-details")).toContainText(
    "Passkey wallet on Stellar testnet",
    CHAIN_STEP,
  );
  expect(await auth.credentials()).toHaveLength(1);
  const wallet = await guest
    .getByTestId("account-details")
    .locator(".address code")
    .first()
    .getAttribute("title");
  expect(wallet).toMatch(/^C[A-Z2-7]{55}$/);
  note("guest wallet", wallet);
  // The faucet's note, or the money itself: the note goes once it is in (Android QA, 22 Dec).
  await expect(
    guest
      .getByText(/Test USDC is on its way/)
      .or(guest.getByText("$250 free to use"))
      .first(),
  ).toBeVisible(CHAIN_STEP);
  await expect
    .poll(async () => (await guest.reload(), (await balances(guest)).total), {
      timeout: 90_000,
      intervals: [3_000],
    })
    .toBe("$250");

  // --- Guest approves the hold with the passkey: a context rule with the Hold policy.
  const request = guest.getByTestId("wallet-request").first();
  await expect(request).toContainText("$20");
  // 22 Dec (sealed-fixes.md): approving on a funded wallet must make no faucet call. The reload
  // above reset this tab's "dripped" mark, as on the owner's iPhone.
  const faucetCalls: string[] = [];
  guest.on("request", (r) => {
    if (r.url().includes("/api/faucet")) faucetCalls.push(r.url());
  });
  // Phase 2: Review and approve opens the sheet; its one button names this device's unlock.
  await approveHold(guest, /^Approve with /);
  // The passkey step, then the network, then a receipt with the transaction (audit W-08, C-02).
  await expect(guest.getByTestId("receipt").first()).toContainText("Held $20", CHAIN_STEP);
  note(
    "approve tx",
    await guest.getByTestId("receipt").first().getByTestId("tx-link").getAttribute("href"),
  );
  await expect(guest.getByRole("heading", { name: "Active holds (1)", exact: true })).toBeVisible(
    CHAIN_STEP,
  );
  expect(await balances(guest)).toEqual({ available: "$230", held: "$20", total: "$250" });
  // A second tap where the Approve button was finds no faucet button, and nothing asked it.
  await expect(
    guest.getByTestId("approval-sheet").getByRole("button", { name: /test USDC/ }),
  ).toHaveCount(0);
  expect(faucetCalls).toEqual([]);
  await expect(guest.getByText(/faucet failed|already received test USDC/)).toHaveCount(0);
  // $250 in the wallet: the row states the top-up rule, never "once per wallet" (round 2).
  await expect(guest.getByTestId("faucet-had")).toContainText(
    "Tops up to $250 when you drop below $200, every 6 hours.",
  );
  await expect(guest.getByTestId("faucet-had")).not.toContainText("once");

  // --- Guest spends free funds through account.execute; held funds stay put.
  const merchantAddress = await deskAddress.getAttribute("title");
  await guest.getByRole("button", { name: "Send USDC", exact: true }).click();
  await guest.getByLabel("Send to (Stellar address)", { exact: true }).fill(merchantAddress ?? "");
  await guest.getByLabel("Send amount ($, test USDC)", { exact: true }).fill("231");
  await guest.getByRole("button", { name: "Send", exact: true }).click();
  const refused = guest.getByTestId("send-refused");
  await expect(refused).toContainText("You can send up to $230.", CHAIN_STEP);
  await expect(refused).toContainText("Nothing moved.");
  await guest.getByLabel("Send amount ($, test USDC)", { exact: true }).fill("1");
  await guest.getByRole("button", { name: "Send", exact: true }).click();
  const sent = guest.getByTestId("receipt").filter({ hasText: "Sent $1" });
  await expect(sent).toBeVisible(CHAIN_STEP);
  // The send is read back from the chain's transfer events into the history (W-10).
  await guest.getByTestId("history-fold").locator("summary").first().click();
  const sendRow = guest.getByTestId("history-send");
  await expect(sendRow).toContainText("−$1", CHAIN_STEP);
  await sendRow.getByText("Proof", { exact: true }).click();
  await expect(sendRow.getByTestId("tx-link")).toBeVisible();
  note("send tx", await sent.getByTestId("tx-link").getAttribute("href"));

  // --- Merchant: sees the hold, verified on chain.
  await page.reload();
  const hold = page.getByTestId("merchant-hold").filter({ hasText: "Room 204" }).first();
  await expect(hold).toContainText("Held", CHAIN_STEP);
  await expect(hold.getByTestId("verification")).toContainText("Approved by the guest", CHAIN_STEP);
  // The settled check is read out through the page's one polite live region (audit C-05).
  const live = page.getByRole("status").and(page.getByTestId("live-region"));
  await expect(live).toHaveAttribute("aria-live", "polite");
  await expect(live).toContainText("Room 204 is approved by the guest. You can charge it now.");

  // Partial capture: 5 of 20, keep the rest held.
  await hold.getByLabel("Amount to charge ($, test USDC)", { exact: true }).fill("5");
  await hold.getByRole("checkbox", { name: "Release the rest" }).uncheck();
  await hold.getByRole("button", { name: "Charge", exact: true }).click();
  await expect(hold.getByTestId("confirm-action")).toContainText(
    "Charge $5 to the guest? $15 stays held.",
  );
  await hold.getByRole("button", { name: "Charge $5", exact: true }).click();
  await expect(hold.getByTestId("chain-progress")).toBeVisible();
  await expect(hold).toContainText("charged $5 of $20", CHAIN_STEP);
  await expect(hold).toContainText("Held");
  // The transaction is folded under "Proof" (beta UX phase 1).
  await hold.getByTestId("receipt").getByText("Proof", { exact: true }).click(CHAIN_STEP);
  const captureTx = hold.getByTestId("receipt").getByRole("link", { name: /^Transaction / });
  await expect(captureTx).toHaveCount(1, CHAIN_STEP);
  note("capture tx", await captureTx.getAttribute("href"));

  // Over-capture: 16 > 15 left. The network refuses it, nothing moves.
  await expect(hold.getByTestId("verification")).toContainText("Approved by the guest", CHAIN_STEP);
  await hold.getByLabel("Amount to charge ($, test USDC)", { exact: true }).fill("16");
  await hold.getByRole("button", { name: "Try anyway (will be refused)", exact: true }).click();
  await expect(hold.getByTestId("confirm-action")).toContainText("more than the $15 left");
  await hold.getByRole("button", { name: "Charge $16", exact: true }).click();
  // One block for one refusal (Android QA, 22 Dec): the drawn refusal, the network's own words
  // folded under its Details, and no red progress panel repeating them.
  const overCapture = hold.getByTestId("over-capture-refused");
  await expect(overCapture).toContainText("The network said no. Nothing moved.", CHAIN_STEP);
  await expect(hold.getByTestId("chain-progress")).toHaveCount(0);
  await overCapture.getByText("Details", { exact: true }).click();
  await expect(overCapture).toContainText("larger than what is left of the hold (15.00 USDC)");
  await hold.getByRole("button", { name: "Back", exact: true }).click();
  await expect(hold).toContainText("charged $5 of $20");

  // Release the remaining 15.
  await hold.getByRole("button", { name: "Release all", exact: true }).click();
  await hold.getByRole("button", { name: "Release $15", exact: true }).click();
  const closed = page.getByTestId("merchant-hold").filter({ hasText: "Charged $5 · released $15" });
  await expect(closed.getByTestId("outcome")).toBeVisible(CHAIN_STEP);
  await closed.getByTestId("receipt").getByText("Proof", { exact: true }).click(CHAIN_STEP);
  const releaseTx = closed.getByTestId("receipt").getByRole("link", { name: /^Transaction / });
  await expect(releaseTx).toHaveCount(1, CHAIN_STEP);
  note("release tx", await releaseTx.getAttribute("href"));

  // --- Guest: 250 - 1 sent - 5 charged = 244, nothing held.
  await expect
    .poll(async () => (await guest.reload(), await balances(guest)), {
      timeout: 60_000,
      intervals: [3_000],
    })
    .toEqual({ available: "$244", held: "$0", total: "$244" });

  // --- The same passkey on a second device opens the same wallet and sees the same funds.
  const other = await browser.newContext();
  try {
    const second = await openOnSecondDevice(other, auth, wallet ?? "");
    expect(await balances(second)).toEqual({ available: "$244", held: "$0", total: "$244" });
    // Its sends come from the chain, not this browser's storage: the second device lists the
    // 1.00 send and not the merchant's capture.
    await expect(second.getByTestId("history-send")).toHaveCount(1, CHAIN_STEP);
    await expect(second.getByTestId("history-send")).toContainText("−$1");
  } finally {
    await other.close();
  }
});
