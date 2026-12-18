import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { addVirtualAuthenticator } from "./helpers/webauthn";

test("landing links to both personas", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Card-style holds");
  // The hero and the closing band both carry the two links (audit A2-13).
  await expect(page.getByRole("link", { name: "Open the merchant console" })).toHaveCount(2);
  await expect(page.getByRole("link", { name: "Open the guest wallet" }).first()).toBeVisible();
  await expect(page.getByText("Built on Stellar")).toBeVisible();
});

test("merchant console loads on the mock backend", async ({ page }) => {
  await page.goto("/merchant");
  await expect(page.getByRole("heading", { name: "Front desk", exact: true })).toBeVisible();
  await expect(page.getByTestId("mock-banner")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Create hold request", exact: true }),
  ).toBeEnabled();
});

test("guest wallet loads and offers passkey and demo sign-in", async ({ page }) => {
  await page.goto("/wallet");
  await expect(page.getByRole("heading", { name: "Your wallet", exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Create wallet with passkey", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "I already have a wallet", exact: true }),
  ).toBeEnabled();
  await expect(page.getByRole("button", { name: /demo wallet/ })).toBeVisible();
});

test("full mock flow: request, approve, partial capture, remainder released", async ({
  page,
  context,
}) => {
  // Merchant creates a 200 USDC hold request.
  await page.goto("/merchant");
  await page.getByLabel("Amount (USDC)", { exact: true }).fill("200");
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  const link = await page.getByTestId("share-link").inputValue();
  expect(link).toContain("/wallet?hold=");

  // Guest opens the link in another tab (same browser: mock state is shared via localStorage).
  const guest = await context.newPage();
  await guest.goto(link);
  // The request is shown before sign-in (audit W-01).
  await expect(guest.getByTestId("wallet-request")).toContainText("200.00 USDC");
  await expect(guest.getByTestId("wallet-request")).toContainText("Up to 200.00 USDC");
  // One mock banner; a badge only where behaviour differs (the demo wallet button).
  await expect(guest.getByTestId("mock-banner")).toHaveCount(1);
  await expect(guest.getByTestId("mock-badge")).toHaveCount(1);
  await guest.getByRole("button", { name: /demo wallet/ }).click();
  const request = guest.getByTestId("wallet-request").first();
  await expect(request).toContainText("200.00 USDC");
  await request.getByRole("button", { name: "Approve hold", exact: true }).click();
  await expect(guest.getByTestId("receipt").first()).toContainText(
    "Held 200.00 USDC for Hotel Galata",
  );
  await expect(guest.getByTestId("wallet-request")).toHaveCount(0);
  await expect(guest.getByTestId("balances")).toContainText("300.00"); // free
  await expect(guest.getByTestId("balances")).toContainText("200.00"); // held

  // Guest cannot send held funds, can send the free part (through execute in the real wallet).
  await guest.getByRole("button", { name: "Send USDC", exact: true }).click();
  await guest.getByLabel(/^To/).fill("GFRIENDXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX");
  await guest.getByLabel("Send amount (USDC)", { exact: true }).fill("301");
  await guest.getByRole("button", { name: "Send", exact: true }).click();
  const refused = guest.getByTestId("send-refused");
  await expect(refused).toContainText("You can send up to 300.00 USDC.");
  await expect(refused).toContainText("200.00 USDC for Hotel Galata");
  await expect(refused).toContainText("Nothing moved.");
  await refused.getByRole("button", { name: "Send 300.00 instead" }).click();
  await expect(guest.getByLabel("Send amount (USDC)", { exact: true })).toHaveValue("300.00");
  await guest.getByLabel("Send amount (USDC)", { exact: true }).fill("100");
  await guest.getByRole("button", { name: "Send", exact: true }).click();
  await expect(guest.getByTestId("receipt").filter({ hasText: "Sent 100.00 USDC" })).toBeVisible();
  await expect(guest.getByTestId("balances")).toContainText("400.00"); // total
  // The send is in the history as a signed row (W-10), and the figures say how fresh they are.
  await expect(guest.getByTestId("history-send")).toHaveCount(1);
  await expect(guest.getByTestId("history-send")).toContainText("−100.00");
  await expect(guest.getByTestId("balances-updated")).toHaveText(/^Updated (just now|\d+ s ago)$/);

  // The guest tab goes to the background: nothing is read while it is hidden (C-06).
  await setHidden(guest, true);

  // Merchant captures 150 and releases the rest.
  await page.reload();
  const hold = page.getByTestId("merchant-hold").first();
  await expect(hold).toContainText("Held");
  await hold.getByLabel("Capture amount (USDC)", { exact: true }).fill("150");
  await hold.getByRole("button", { name: "Capture", exact: true }).click();
  // Nothing moves before the confirmation, which states the outcome.
  await expect(hold.getByTestId("confirm-action")).toContainText(
    "Capture 150.00 USDC and release 50.00 to the guest?",
  );
  await hold.getByRole("button", { name: "Capture 150.00", exact: true }).click();
  const closed = page.getByTestId("merchant-hold").filter({ hasText: "Captured 150.00" });
  await expect(closed.getByTestId("outcome")).toHaveText("Captured 150.00 · released 50.00");
  await expect(closed.getByTestId("receipt")).toContainText("Captured 150.00 USDC.");
  await expect(closed.getByTestId("receipt")).toContainText("50.00 released to the guest.");

  await guest.waitForTimeout(1_000);
  await expect(guest.getByTestId("balances")).toContainText("400.00"); // not read while hidden
  await setHidden(guest, false);
  await expect(guest.getByTestId("balances")).toContainText("250.00"); // read on return
  await guest.reload();
  await expect(guest.getByTestId("balances")).toContainText("250.00"); // total and available
  await expect(guest.getByText(/released the rest/)).toBeVisible();
  await expect(guest.getByText("−150.00", { exact: true })).toBeVisible();
  // A capture is the merchant's, not a send by the guest.
  await expect(guest.getByTestId("history-send")).toHaveCount(1);
});

/** Merchant creates a hold request; the guest opens its link with a fresh demo wallet. */
async function requestAndOpen(page: Page, context: BrowserContext, amount: string) {
  await page.goto("/merchant");
  await page.getByLabel("Amount (USDC)", { exact: true }).fill(amount);
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  const link = await page.getByTestId("share-link").inputValue();
  const guest = await context.newPage();
  await guest.goto(link);
  await guest.getByRole("button", { name: /demo wallet/ }).click();
  await expect(guest.getByTestId("balances")).toContainText("500.00");
  return guest;
}

test("a failed approve shows an error and leaves the request open", async ({ page, context }) => {
  // 600 USDC is more than the demo wallet's 500.
  const guest = await requestAndOpen(page, context, "600");
  const request = guest.getByTestId("wallet-request").first();

  // Said before the guest tries, and again with "nothing moved" after the refusal.
  await expect(request).toContainText("You have 500.00 USDC free; this hold needs 600.00.");
  await request.getByRole("button", { name: "Approve hold", exact: true }).click();
  const progress = request.getByTestId("chain-progress");
  await expect(progress).toContainText(
    "You have 500.00 USDC free, less than the 600.00 USDC needed. Add USDC and try again. Nothing moved.",
  );
  await expect(progress.locator(".chain-status")).toBeFocused();
  await expect(request.getByRole("button", { name: "Try again", exact: true })).toBeEnabled();
  await expect(guest.getByTestId("balances")).toContainText("0.00"); // nothing held
  await expect(guest.getByRole("heading", { name: "Active holds (0)", exact: true })).toBeVisible();
});

test("a failed capture shows an error and moves no funds", async ({ page, context }) => {
  const guest = await requestAndOpen(page, context, "200");
  await guest
    .getByTestId("wallet-request")
    .first()
    .getByRole("button", { name: "Approve hold", exact: true })
    .click();
  await expect(guest.getByRole("heading", { name: "Active holds (1)", exact: true })).toBeVisible();

  await page.reload();
  const hold = page.getByTestId("merchant-hold").first();
  await expect(hold).toContainText("Held");
  await hold.getByLabel("Capture amount (USDC)", { exact: true }).fill("250");
  await expect(
    hold.getByText("More than the 200.00 left. The network will refuse it."),
  ).toBeVisible();
  await hold.getByRole("button", { name: "Try anyway (will be refused)", exact: true }).click();
  await expect(hold.getByTestId("confirm-action")).toContainText(
    "The hold contract will refuse it",
  );
  await hold.getByRole("button", { name: "Capture 250.00", exact: true }).click();

  const failure = hold.getByTestId("chain-progress");
  await expect(failure).toHaveAttribute("data-step", "failed");
  await expect(failure).toContainText("Capture is larger than what the payer approved");
  await expect(failure).toContainText("Nothing moved.");
  // Back to the form: the typed amount survives the failed attempt.
  await hold.getByRole("button", { name: "Back", exact: true }).click();
  await expect(hold.getByLabel("Capture amount (USDC)", { exact: true })).toHaveValue("250");
  await expect(hold).toContainText("Held");
  await expect(hold).not.toContainText("captured");

  await guest.reload();
  await expect(guest.getByRole("heading", { name: "Active holds (1)", exact: true })).toBeVisible();
  await expect(guest.getByText("Captured", { exact: true })).toHaveCount(0);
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
  await guest
    .getByTestId("wallet-request")
    .first()
    .getByRole("button", { name: "Approve hold", exact: true })
    .click();
  await expect(guest.getByTestId("hold-slots")).toHaveText("1 of 14 slots used");
  // Active: nothing to remove, and no empty Closed holds card (audit W-06).
  await expect(guest.getByRole("heading", { name: /^Closed holds/ })).toHaveCount(0);
  await expect(guest.getByRole("button", { name: /^Remove/ })).toHaveCount(0);

  // The merchant captures it in full, which closes it.
  await page.reload();
  const hold = page.getByTestId("merchant-hold").first();
  await hold.getByLabel("Capture amount (USDC)", { exact: true }).fill("50");
  await hold.getByRole("button", { name: "Capture", exact: true }).click();
  await hold.getByRole("button", { name: "Capture 50.00", exact: true }).click();
  await expect(page.getByTestId("outcome").first()).toHaveText("Captured 50.00");

  await guest.reload();
  await expect(guest.getByTestId("closed-hold")).toHaveCount(1);
  await guest.getByRole("button", { name: "Remove 1 closed hold", exact: true }).click();
  // A confirmation step comes first, and can be backed out of.
  await guest.getByRole("button", { name: "Keep them", exact: true }).click();
  await expect(guest.getByTestId("closed-hold")).toHaveCount(1);
  await guest.getByRole("button", { name: "Remove 1 closed hold", exact: true }).click();
  await expect(
    guest.getByText("Remove 1 closed hold from your wallet?", { exact: true }),
  ).toBeFocused();
  await expect(guest.getByTestId("closed-hold")).toContainText("took 50.00 USDC.");
  await guest.getByRole("button", { name: "Remove 1 hold", exact: true }).click();
  await expect(guest.getByText("Removed 1 closed hold.", { exact: true })).toBeVisible();
  await expect(guest.getByTestId("closed-hold")).toHaveCount(0);
  await expect(guest.getByTestId("hold-slots")).toHaveText("0 of 14 slots used");

  // The merchant still sees the hold it captured.
  await page.reload();
  await expect(page.getByTestId("merchant-hold").first()).toContainText("Captured");
});

test("merchant desk: a request is listed at once and its QR stays reachable after Done", async ({
  page,
}) => {
  await page.goto("/merchant");
  await page.getByLabel("Reference", { exact: true }).fill("Room 512");
  await page.getByLabel("Amount (USDC)", { exact: true }).fill("80");
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  // Focus moves to the share card (M-05).
  await expect(page.getByRole("heading", { name: "Show this to the guest" })).toBeFocused();
  const row = page.getByTestId("merchant-hold").filter({ hasText: "Room 512" });
  await expect(row).toContainText("Waiting for guest");
  // Time left reads as a sentence, with the exact end on screen (A2-33, A2-39).
  await expect(row.getByTestId("time-left")).toHaveText(
    /^\d+ days?( \d+ h)? left to approve$|^\d+ h( \d+ min)? left to approve$/,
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
  await page.getByLabel("Amount (USDC)", { exact: true }).fill("abc");
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  const amount = page.getByLabel("Amount (USDC)", { exact: true });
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
  await guest
    .getByTestId("wallet-request")
    .first()
    .getByRole("button", { name: "Approve hold", exact: true })
    .click();
  await expect(guest.getByRole("heading", { name: "Active holds (1)", exact: true })).toBeVisible();

  await page.reload();
  const hold = page.getByTestId("merchant-hold").first();
  await expect(hold).toContainText("Held");
  await hold.getByRole("button", { name: "Release all", exact: true }).click();
  await expect(hold.getByTestId("confirm-action")).toContainText(
    "Release 120.00 USDC to the guest and close the hold?",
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
  await hold.getByRole("button", { name: "Release 120.00", exact: true }).click();
  await expect(page.getByTestId("outcome").first()).toHaveText("Released 120.00 to the guest");
  await expect(page.getByTestId("desk-receipt").first()).toBeFocused();
  await expect(page.getByTestId("receipt").first()).toContainText(
    "Released 120.00 USDC to the guest.",
  );
});

test("merchant desk: a hidden desk reads nothing, then shows the approval on return", async ({
  page,
  context,
}) => {
  const guest = await requestAndOpen(page, context, "90");
  const row = page.getByTestId("merchant-hold").first();
  await expect(row).toContainText("Waiting for guest");
  await setHidden(page, true);
  await guest
    .getByTestId("wallet-request")
    .first()
    .getByRole("button", { name: "Approve hold", exact: true })
    .click();
  await expect(guest.getByRole("heading", { name: "Active holds (1)", exact: true })).toBeVisible();
  await page.waitForTimeout(1_000);
  await expect(row).toContainText("Waiting for guest"); // not read while hidden
  await setHidden(page, false);
  await expect(page.getByTestId("merchant-hold").first()).toContainText("Held"); // read on return
});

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
  const amount = page.getByLabel("Amount (USDC)", { exact: true });
  await amount.fill("");
  await amount.pressSequentially("12");

  // Another tab of this desk creates a request; this tab's list picks it up.
  const other = await context.newPage();
  await other.goto("/merchant");
  await other.getByLabel("Reference", { exact: true }).fill("Room 9");
  await other.getByLabel("Amount (USDC)", { exact: true }).fill("40");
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
