import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { approveHold, openApprovalSheet } from "./helpers/wallet";
import { addVirtualAuthenticator } from "./helpers/webauthn";
import { holdScripts } from "./helpers/slow-scripts";

test("landing leads into the app and asks for a beta application", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Secure the promise, not the money.",
  );
  // Without a beta gate the hero opens the beta home; the beta section is the application.
  await expect(page.getByTestId("beta-cta")).toHaveText("Open the app");
  await expect(page.getByTestId("beta-cta")).toHaveAttribute("href", "/app");
  await expect(page.getByRole("button", { name: "Request a beta code" })).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Open the guest wallet" }).first()).toBeVisible();
  await expect(page.locator("main").getByText("Built on Stellar")).toBeVisible();
});

test("merchant console loads on the mock backend", async ({ page }) => {
  await page.goto("/merchant");
  await expect(page.getByRole("heading", { name: "Front desk", exact: true })).toBeVisible();
  await expect(page.getByTestId("mock-banner")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Create hold request", exact: true }),
  ).toBeEnabled();
});

test("offline demo: the demo wallet is the first and primary way in, no passkey dead ends", async ({
  page,
}) => {
  await page.goto("/wallet");
  await expect(page.getByRole("heading", { name: "Your wallet", exact: true })).toBeVisible();
  const card = page
    .locator("section.card")
    .filter({ has: page.getByRole("heading", { name: "Open your wallet", exact: true }) });
  // A2-18, A2-19: the one path that works here comes first; no passkey button that can only fail.
  const demo = card.getByRole("button", { name: /demo wallet/ });
  await expect(demo).toBeEnabled();
  await expect(demo).toHaveClass(/btn-primary/);
  await expect(card.getByRole("button")).toHaveCount(1);
  await expect(card).toContainText("Passkey wallets run on the testnet build");
  await expect(page.getByRole("button", { name: "I already have a wallet" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Create wallet with passkey" })).toHaveCount(0);
});

test("full mock flow: request, approve, partial capture, remainder released", async ({
  page,
  context,
}) => {
  // Merchant creates a 200 USDC hold request.
  await page.goto("/merchant");
  // The offline demo's default (testnet starts at 20: request-defaults.ts).
  await expect(page.getByLabel("Amount ($, test USDC)", { exact: true })).toHaveValue("200");
  await page.getByLabel("Amount ($, test USDC)", { exact: true }).fill("200");
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  // The link waits for its beta guest pass (none when the gate is off).
  await expect(page.getByTestId("share-link")).toHaveValue(/\/wallet\?/);
  const link = await page.getByTestId("share-link").inputValue();
  expect(link).toContain("/wallet?hold=");

  // Guest opens the link in another tab (same browser: mock state is shared via localStorage).
  const guest = await context.newPage();
  await guest.goto(link);
  // The request is shown before sign-in (audit W-01).
  await expect(guest.getByTestId("wallet-request")).toContainText("$200");
  await expect(guest.getByTestId("wallet-request")).toContainText("Asks you to hold up to $200");
  await expect(guest.getByTestId("wallet-request")).toContainText(
    "can take up to $200, never more",
  );
  // A quiet local-currency estimate under the amount: the mock's fixed, labelled demo rate
  // (1 EUR = 1.08 USD). Display only; the USDC figure is the one that is signed.
  await expect(guest.getByTestId("wallet-request").getByTestId("fx-estimate")).toHaveText(
    "≈ €185.19 (demo rate, not live)",
  );
  // One mock banner; a badge only where behaviour differs (the demo wallet button).
  await expect(guest.getByTestId("mock-banner")).toHaveCount(1);
  await expect(guest.getByTestId("mock-badge")).toHaveCount(1);
  await guest.getByRole("button", { name: /demo wallet/ }).click();
  const request = guest.getByTestId("wallet-request").first();
  await expect(request).toContainText("$200");
  await approveHold(guest);
  await expect(guest.getByTestId("receipt").first()).toContainText("Held $200 for Hotel Galata");
  // The seal presses only after the approval is confirmed; the sheet has closed.
  // One confirmation after approving: the receipt, no second "approved" chip (review of #10).
  await expect(guest.getByTestId("seal-press")).toHaveCount(0);
  await expect(guest.getByTestId("approval-sheet")).toHaveCount(0);
  // The hold reads as a story: approved, waiting on the charge, and the time it ends by itself.
  const held = guest.getByTestId("active-hold");
  await expect(held).toContainText("On hold for Hotel Galata, front desk");
  await expect(held.getByTestId("still-yours")).toContainText("It never left your wallet");
  await expect(held.getByTestId("hold-timeline").locator('[data-state="now"]')).toContainText(
    "Charged",
  );
  await expect(held.getByTestId("hold-countdown")).toContainText("Hold ends by itself in");
  await expect(guest.getByTestId("wallet-request")).toHaveCount(0);
  await expect(guest.getByTestId("balances")).toContainText("$50"); // free
  await expect(guest.getByTestId("balances")).toContainText("$200"); // held

  // Guest cannot send held funds, can send the free part (through execute in the real wallet).
  await guest.getByRole("button", { name: "Send USDC", exact: true }).click();
  await expect(guest.getByLabel("Send to (Stellar address)", { exact: true })).toBeFocused();
  // A2-32: a mistyped address is caught before any signing.
  const to = guest.getByLabel("Send to (Stellar address)", { exact: true });
  await to.fill("GFRIENDXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX");
  await guest.getByLabel("Send amount ($, test USDC)", { exact: true }).fill("1");
  await guest.getByRole("button", { name: "Send", exact: true }).click();
  await expect(guest.getByTestId("send-to-error")).toContainText("checksum");
  await expect(to).toBeFocused();
  await expect(to).toHaveAttribute("aria-invalid", "true");
  // A2-32: pasted in lower case, it is the same address, sent upper-case.
  await to.fill(FRIEND.toLowerCase());
  await guest.getByLabel("Send amount ($, test USDC)", { exact: true }).fill("51");
  await guest.getByRole("button", { name: "Send", exact: true }).click();
  const refused = guest.getByTestId("send-refused");
  await expect(refused).toContainText("You can send up to $50.");
  await expect(refused).toContainText("$200 for Hotel Galata");
  await expect(refused).toContainText("Nothing moved.");
  await refused.getByRole("button", { name: "Send 50.00 instead" }).click();
  await expect(guest.getByLabel("Send amount ($, test USDC)", { exact: true })).toHaveValue(
    "50.00",
  );
  await guest.getByLabel("Send amount ($, test USDC)", { exact: true }).fill("20");
  await guest.getByRole("button", { name: "Send", exact: true }).click();
  await expect(guest.getByTestId("receipt").filter({ hasText: "Sent $20" })).toBeVisible();
  await expect(guest.getByTestId("balances")).toContainText("$230"); // total
  // The send is in the history as a signed row (W-10), and the figures say how fresh they are.
  await expect(guest.getByTestId("history-send")).toHaveCount(1);
  await expect(guest.getByTestId("history-send")).toContainText("−$20");
  await expect(guest.getByTestId("history-send")).toContainText("You sent to GB6JZE…HZLCH");
  await expect(guest.getByTestId("balances-updated")).toHaveText(/^Updated (just now|\d+ s ago)$/);

  // The guest tab goes to the background: nothing is read while it is hidden (C-06).
  await setHidden(guest, true);

  // Merchant captures 150 and releases the rest.
  await page.reload();
  const hold = page.getByTestId("merchant-hold").first();
  await expect(hold).toContainText("Held");
  await expect(hold.getByTestId("fx-estimate")).toHaveText("≈ €185.19 (demo rate, not live)");
  await hold.getByLabel("Amount to charge ($, test USDC)", { exact: true }).fill("150");
  await hold.getByRole("button", { name: "Charge", exact: true }).click();
  // Nothing moves before the confirmation, which states the outcome.
  await expect(hold.getByTestId("confirm-action")).toContainText(
    "Charge $150 and release $50 to the guest?",
  );
  await hold.getByRole("button", { name: "Charge $150", exact: true }).click();
  const closed = page.getByTestId("merchant-hold").filter({ hasText: "Charged $150" });
  await expect(closed.getByTestId("outcome")).toHaveText("Charged $150 · released $50");
  // A closed hold shows no estimate: today's rate says nothing about a settled amount.
  await expect(closed.getByTestId("fx-estimate")).toHaveCount(0);
  await expect(closed.getByTestId("receipt")).toContainText("Charged $150.");
  await expect(closed.getByTestId("receipt")).toContainText("$50 released to the guest.");

  await guest.waitForTimeout(1_000);
  await expect(guest.getByTestId("balances")).toContainText("$230"); // not read while hidden
  await setHidden(guest, false);
  await expect(guest.getByTestId("balances")).toContainText("$80"); // read on return
  await guest.reload();
  await expect(guest.getByTestId("balances")).toContainText("$80"); // total and available
  // The history lives under More, folded (beta UX phase 2).
  await guest.getByTestId("history-fold").locator("summary").click();
  await expect(guest.getByText(/released the rest/)).toBeVisible();
  // W-10: the hold's events sit together under the merchant, oldest first.
  const story = guest.getByTestId("history-hold");
  await expect(story).toHaveCount(1);
  await expect(story.getByRole("heading", { level: 3 })).toHaveText("Hotel Galata, front desk");
  await expect(story.locator("li .history-text")).toHaveText([
    "You approved",
    "Merchant charged",
    "Merchant released the rest",
  ]);
  await expect(guest.getByText("−$150", { exact: true })).toBeVisible();
  // A capture is the merchant's, not a send by the guest.
  await expect(guest.getByTestId("history-send")).toHaveCount(1);
});

/** Merchant creates a hold request; the guest opens its link with a fresh demo wallet. */
async function requestAndOpen(page: Page, context: BrowserContext, amount: string) {
  await page.goto("/merchant");
  await page.getByLabel("Amount ($, test USDC)", { exact: true }).fill(amount);
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  // The link waits for its beta guest pass (none when the gate is off).
  await expect(page.getByTestId("share-link")).toHaveValue(/\/wallet\?/);
  const link = await page.getByTestId("share-link").inputValue();
  const guest = await context.newPage();
  await guest.goto(link);
  await guest.getByRole("button", { name: /demo wallet/ }).click();
  await expect(guest.getByTestId("balances")).toContainText("$250");
  return guest;
}

test("a known shortfall turns Approve off and says it once (A2-23)", async ({ page, context }) => {
  // 300 USDC is more than the demo wallet's 250.
  const guest = await requestAndOpen(page, context, "300");
  const request = guest.getByTestId("wallet-request").first();
  const sheet = await openApprovalSheet(guest);
  await expect(sheet.getByTestId("sheet-shortfall")).toHaveText(
    "You have $250 free; this hold needs $300. The demo wallet starts with $250 and cannot be topped up. Decline it, or ask Hotel Galata, front desk for a smaller amount.",
  );
  // No top-up button that can only fail: the way out is Decline.
  await expect(sheet.getByRole("button", { name: /test USDC/ })).toHaveCount(0);
  const approve = sheet.getByRole("button", { name: "Approve hold", exact: true });
  await expect(approve).toBeDisabled();
  await expect(approve).not.toHaveClass(/btn-primary/);
  await expect(sheet.getByText(/this hold needs \$300/)).toHaveCount(1);
  // Cancel closes the sheet; Decline still works.
  await sheet.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(request.getByRole("button", { name: "Decline", exact: true })).toBeEnabled();
  await expect(guest.getByRole("heading", { name: "Active holds (0)", exact: true })).toBeVisible();
});

test("an answered request leaves at once, before the next read (no second Decline or Approve)", async ({
  page,
  context,
}) => {
  const guest = await requestAndOpen(page, context, "70");
  await requestAndOpenSecond(page, guest, "40");
  // Hidden: no reads, so only the answer itself can remove the sheet.
  await setHidden(guest, true);
  const sheet = guest.getByTestId("wallet-request").first();
  await expect(sheet).toContainText("$70");
  await sheet.getByRole("button", { name: "Decline", exact: true }).click();
  await sheet.getByRole("button", { name: "Decline request", exact: true }).click();
  await expect(guest.getByTestId("wallet-receipt")).toContainText("You declined the request.");
  // The next open request takes its place; the declined one cannot be answered again.
  await expect(guest.getByTestId("wallet-request")).toHaveCount(1);
  await expect(guest.getByTestId("wallet-request")).toContainText("$40");
  await approveHold(guest);
  await expect(guest.getByTestId("wallet-receipt")).toContainText("Held $40");
  await expect(guest.getByTestId("wallet-request")).toHaveCount(0);
  await expect(guest.locator("main [role=alert]")).toHaveCount(0);
});

/** A second request from the merchant, seen by an already open wallet. */
async function requestAndOpenSecond(page: Page, guest: Page, amount: string) {
  await page.goto("/merchant");
  await page.getByLabel("Amount ($, test USDC)", { exact: true }).fill(amount);
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  await page.getByTestId("share-link").waitFor();
  await guest.reload();
  await expect(guest.getByText("Also waiting for you (1)")).toBeVisible();
}

test("an amount typed before the page's scripts arrive is the amount requested", async ({
  page,
}) => {
  const release = await holdScripts(page);
  await page.goto("/merchant", { waitUntil: "commit" });
  const amount = page.getByLabel("Amount ($, test USDC)", { exact: true });
  await amount.fill("40");
  await page.getByLabel("Reference", { exact: true }).fill("Room 7");
  release();
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  const hold = page.getByTestId("merchant-hold").first();
  await expect(hold).toContainText("$40");
  await expect(hold).toContainText("Room 7");
});

test("a failed capture shows an error and moves no funds", async ({ page, context }) => {
  const guest = await requestAndOpen(page, context, "200");
  await approveHold(guest);
  await expect(guest.getByRole("heading", { name: "Active holds (1)", exact: true })).toBeVisible();

  await page.reload();
  const hold = page.getByTestId("merchant-hold").first();
  await expect(hold).toContainText("Held");
  await hold.getByLabel("Amount to charge ($, test USDC)", { exact: true }).fill("250");
  await expect(
    hold.getByText("More than the $200 left. The network will refuse it."),
  ).toBeVisible();
  await hold.getByRole("button", { name: "Try anyway (will be refused)", exact: true }).click();
  await expect(hold.getByTestId("confirm-action")).toContainText("The network will refuse it");
  await hold.getByRole("button", { name: "Charge $250", exact: true }).click();

  // One block for one refusal (Android QA, 22 Dec): the drawn refusal, the network's words
  // under its Details, no red progress panel saying it again.
  const failure = hold.getByTestId("over-capture-refused");
  await expect(failure).toContainText("Nothing moved.");
  await expect(hold.getByTestId("chain-progress")).toHaveCount(0);
  await failure.getByText("Details", { exact: true }).click();
  await expect(failure).toContainText("Capture is larger than what the payer approved");
  // Back to the form: the typed amount survives the failed attempt.
  await hold.getByRole("button", { name: "Back", exact: true }).click();
  await expect(hold.getByLabel("Amount to charge ($, test USDC)", { exact: true })).toHaveValue(
    "250",
  );
  // Sealed: focus returns to the button that was pressed, whatever it reads (docs/sealed-fixes.md).
  await expect(
    hold.getByRole("button", { name: "Try anyway (will be refused)", exact: true }),
  ).toBeFocused();
  await expect(hold).toContainText("Held");
  await expect(hold).not.toContainText("charged");

  await guest.reload();
  await expect(guest.getByRole("heading", { name: "Active holds (1)", exact: true })).toBeVisible();
  // Nothing was charged: the timeline still waits on the charge.
  await expect(guest.getByTestId("hold-timeline").locator('[data-state="now"]')).toContainText(
    "Charged",
  );
});

test("virtual WebAuthn authenticator is available for passkey tests", async ({ page }) => {
  await page.goto("/wallet");
  const auth = await addVirtualAuthenticator(page);
  const supported = await page.evaluate(
    () =>
      typeof PublicKeyCredential !== "undefined" &&
      PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(),
  );
  expect(supported).toBe(true);
  expect(await auth.credentials()).toHaveLength(0);
  await auth.remove();
});

test("closed holds can be removed after a confirmation; active ones cannot", async ({
  page,
  context,
}) => {
  const guest = await requestAndOpen(page, context, "50");
  await approveHold(guest);
  // A2-27: the 14-hold limit is not shown far from it.
  await expect(guest.getByTestId("hold-slots")).toHaveCount(0);
  // Active: nothing to remove, and no empty Closed holds card (audit W-06).
  await expect(guest.getByRole("heading", { name: /^Closed holds/ })).toHaveCount(0);
  await expect(guest.getByRole("button", { name: /^Remove/ })).toHaveCount(0);

  // The merchant captures it in full, which closes it.
  await page.reload();
  const hold = page.getByTestId("merchant-hold").first();
  await hold.getByLabel("Amount to charge ($, test USDC)", { exact: true }).fill("50");
  await hold.getByRole("button", { name: "Charge", exact: true }).click();
  await hold.getByRole("button", { name: "Charge $50", exact: true }).click();
  await expect(page.getByTestId("outcome").first()).toHaveText("Charged $50");

  await guest.reload();
  await expect(guest.getByTestId("closed-hold")).toHaveCount(1);
  // Closed holds live under More, folded.
  await guest.getByTestId("closed-fold").locator("summary").click();
  await guest.getByRole("button", { name: "Remove 1 closed hold", exact: true }).click();
  // A confirmation step comes first, and can be backed out of.
  await guest.getByRole("button", { name: "Keep them", exact: true }).click();
  await expect(guest.getByTestId("closed-hold")).toHaveCount(1);
  await guest.getByRole("button", { name: "Remove 1 closed hold", exact: true }).click();
  await expect(
    guest.getByText("Remove 1 closed hold from your wallet?", { exact: true }),
  ).toBeFocused();
  await expect(guest.getByTestId("closed-hold")).toContainText("took $50.");
  await guest.getByRole("button", { name: "Remove 1 hold", exact: true }).click();
  await expect(guest.getByText("Removed 1 closed hold.", { exact: true })).toBeVisible();
  await expect(guest.getByTestId("closed-hold")).toHaveCount(0);

  // The merchant still sees the hold it captured.
  await page.reload();
  await expect(page.getByTestId("merchant-hold").first()).toContainText("Charged");
});

test("merchant desk: a request is listed at once and its QR stays reachable after Done", async ({
  page,
}) => {
  await page.goto("/merchant");
  await page.getByLabel("Reference", { exact: true }).fill("Room 512");
  await page.getByLabel("Amount ($, test USDC)", { exact: true }).fill("80");
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  // Focus moves to the share card (M-05).
  await expect(page.getByRole("heading", { name: "Guest scans this" })).toBeFocused();
  const row = page.getByTestId("merchant-hold").filter({ hasText: "Room 512" });
  await expect(row).toContainText("Waiting for guest");
  // Time left reads as a sentence, with the exact end on screen (A2-33, A2-39).
  await expect(row.getByTestId("time-left")).toHaveText(
    /^\d+ days?( \d+ h)? left to approve$|^\d+ h( \d+ min)? left to approve$|^\d+ min left to approve$/,
  );
  await expect(row).not.toContainText("valid for");
  await expect(row).toContainText(/· until \d{2} [A-Z][a-z]{2}/);
  // The offline demo leads with a guest tab, not a QR a phone cannot open (A2-41).
  await expect(page.getByTestId("open-as-guest")).toHaveAttribute("href", /\/wallet\?hold=/);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByTestId("share-card")).toHaveCount(0);
  await row.getByRole("button", { name: "Show QR", exact: true }).click();
  await expect(page.getByTestId("share-link")).toHaveValue(/\/wallet\?hold=/);
  // The large QR opens in a dialog and closes with Escape.
  await page.getByTestId("qr-enlarge").click();
  await expect(page.getByRole("dialog", { name: "Hold request QR code" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // The reference is cleared for the next guest (M-06).
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByLabel("Reference", { exact: true })).toHaveValue("");
  // A field-level amount error, attached to the input (M-10).
  await page.getByLabel("Amount ($, test USDC)", { exact: true }).fill("abc");
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  const amount = page.getByLabel("Amount ($, test USDC)", { exact: true });
  await expect(amount).toHaveAttribute("aria-invalid", "true");
  await expect(amount).toBeFocused();
  // Cancel asks first too, with its own words.
  await row.getByRole("button", { name: "Cancel request", exact: true }).click();
  await expect(row.getByTestId("confirm-action")).toContainText("Cancel this hold request?");
  await row.getByRole("button", { name: "Cancel request", exact: true }).click();
  await expect(row.getByTestId("outcome")).toContainText("Cancelled before the guest approved");
});

test("merchant desk: release asks first, Back moves nothing", async ({ page, context }) => {
  const guest = await requestAndOpen(page, context, "120");
  await approveHold(guest);
  await expect(guest.getByRole("heading", { name: "Active holds (1)", exact: true })).toBeVisible();

  await page.reload();
  const hold = page.getByTestId("merchant-hold").first();
  await expect(hold).toContainText("Held");
  await hold.getByRole("button", { name: "Release all", exact: true }).click();
  await expect(hold.getByTestId("confirm-action")).toContainText(
    "Release $120 to the guest and close the hold?",
  );
  await hold.getByRole("button", { name: "Back", exact: true }).click();
  await expect(hold.getByTestId("confirm-action")).toHaveCount(0);
  await expect(hold.getByRole("button", { name: "Release all", exact: true })).toBeFocused();
  await expect(hold).toContainText("Held");

  // Keyboard: Escape backs out of the confirmation too.
  await hold.getByRole("button", { name: "Release all", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(hold.getByTestId("confirm-action")).toHaveCount(0);

  await hold.getByRole("button", { name: "Release all", exact: true }).click();
  await hold.getByRole("button", { name: "Release $120", exact: true }).click();
  await expect(page.getByTestId("outcome").first()).toHaveText("Released $120 to the guest");
  await expect(page.getByTestId("desk-receipt").first()).toBeFocused();
  await expect(page.getByTestId("receipt").first()).toContainText("Released $120 to the guest.");
});

test("merchant desk: a hidden desk reads nothing, then shows the approval on return", async ({
  page,
  context,
}) => {
  const guest = await requestAndOpen(page, context, "90");
  const row = page.getByTestId("merchant-hold").first();
  await expect(row).toContainText("Waiting for guest");
  await setHidden(page, true);
  await approveHold(guest);
  await expect(guest.getByRole("heading", { name: "Active holds (1)", exact: true })).toBeVisible();
  await page.waitForTimeout(1_000);
  await expect(row).toContainText("Waiting for guest"); // not read while hidden
  await setHidden(page, false);
  await expect(page.getByTestId("merchant-hold").first()).toContainText("Held"); // read on return
});

const FRIEND = "GB6JZEEI2ANVXSO3FOBG7FOC5AVUCFL7X6TXHFFGIJQ5NO52JNNHZLCH";

/** Pretends the tab went to the background (or came back) and tells the page. */
async function setHidden(page: Page, hidden: boolean) {
  await page.evaluate((h) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => (h ? "hidden" : "visible"),
    });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}

test("merchant desk: typing in the amount field keeps focus when an open hold appears", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/merchant");
  const skip = page.getByTestId("skip-to-holds");
  await expect(skip).toHaveText("Go to open holds");
  const amount = page.getByLabel("Amount ($, test USDC)", { exact: true });
  await amount.fill("");
  await amount.pressSequentially("12");

  // Another tab of this desk creates a request; this tab's list picks it up.
  const other = await context.newPage();
  await other.goto("/merchant");
  await other.getByLabel("Reference", { exact: true }).fill("Room 9");
  await other.getByLabel("Amount ($, test USDC)", { exact: true }).fill("40");
  await other.getByRole("button", { name: "Create hold request", exact: true }).click();
  await other.close();

  await expect(page.getByTestId("merchant-hold").filter({ hasText: "Room 9" })).toBeVisible();
  await expect(skip).toHaveText("Go to open holds (1)");
  // The form was not moved or remounted: focus and the typed value stay (A2-38).
  await expect(amount).toBeFocused();
  await page.keyboard.type("5");
  await expect(amount).toHaveValue("125");
  // The skip link leads to the holds.
  await skip.click();
  await expect(page.getByRole("heading", { name: /^Open holds/ })).toBeFocused();
});

/** "17:20" for a time `ms` from now, as the page shows it (the run pins Europe/Istanbul). */
function clockIn(ms: number): string {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "Europe/Istanbul",
  }).format(new Date(Date.now() + ms));
}

test("the chosen expiry reaches the request: desk card and guest both say when it ends", async ({
  page,
  context,
}) => {
  await page.goto("/merchant");
  // Buttons, not a picker: one tap, and the end is said before the request is made.
  await page.getByRole("radio", { name: "3 nights" }).check();
  await expect(page.getByTestId("request-ends")).toContainText(
    /^Ends [A-Z][a-z]{2} \d+ [A-Z][a-z]{2} at/,
  );
  await page.getByRole("radio", { name: "1 hour (demo)" }).check();
  await expect(page.getByTestId("request-ends")).toHaveText(
    /^Ends (today|tomorrow) at \d{2}:\d{2}$/,
  );
  // Either side of a minute boundary, the end is one hour from now.
  const soon = [clockIn(3_600_000 - 60_000), clockIn(3_600_000), clockIn(3_600_000 + 60_000)];
  const endsAt = new RegExp(`^Ends (today|tomorrow) at (${soon.join("|")})$`);
  await page.getByLabel("Amount ($, test USDC)", { exact: true }).fill("90");
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  await expect(page.getByTestId("share-ends")).toHaveText(endsAt);
  const row = page.getByTestId("merchant-hold").filter({ hasText: "$90" });
  await expect(row.getByTestId("time-left")).toHaveText(
    /^(59|60) min left to approve$|^1 h left to approve$/,
  );

  // The link waits for its beta guest pass (none when the gate is off).
  await expect(page.getByTestId("share-link")).toHaveValue(/\/wallet\?/);
  const link = await page.getByTestId("share-link").inputValue();
  const guest = await context.newPage();
  await guest.goto(link);
  await guest.getByRole("button", { name: /demo wallet/ }).click();
  const sheet = guest.getByTestId("wallet-request").first();
  await expect(sheet.getByTestId("request-ends")).toHaveText(endsAt);
});

test("an over-capture is refused and drawn: the bar stops at what is left, nothing moved", async ({
  page,
  context,
}) => {
  const guest = await requestAndOpen(page, context, "200");
  await approveHold(guest);
  await expect(guest.getByTestId("wallet-receipt")).toContainText("Held $200");
  await page.reload();
  await expect(page.getByTestId("flow-steps")).toHaveAttribute("data-step", "2");
  const hold = page.getByTestId("merchant-hold").first();
  await hold.getByLabel("Amount to charge ($, test USDC)", { exact: true }).fill("201");
  await hold.getByRole("button", { name: "Try anyway (will be refused)", exact: true }).click();
  await hold.getByRole("button", { name: "Charge $201", exact: true }).click();
  const refused = hold.getByTestId("over-capture-refused");
  await expect(refused).toContainText("The network said no. Nothing moved.");
  await expect(refused).toContainText("Left to charge $200");
  await expect(refused).toContainText("Tried $201");
  await expect(refused.locator('[data-arri="refusing"]')).toBeVisible();
  // One block for one refusal (Android QA, 22 Dec): no red progress panel repeating it.
  await expect(hold.getByTestId("chain-progress")).toHaveCount(0);
  await expect(hold.getByText("Nothing moved.", { exact: false })).toHaveCount(1);
  await expect(refused).toBeFocused();
});
