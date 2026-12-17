import { expect, test } from "@playwright/test";
import { addVirtualAuthenticator } from "./helpers/webauthn";

test("landing links to both personas", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Card-style holds");
  await expect(page.getByRole("link", { name: /Merchant console/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Guest wallet/ }).first()).toBeVisible();
  await expect(page.getByText("Built on Stellar")).toBeVisible();
});

test("merchant console loads on the mock backend", async ({ page }) => {
  await page.goto("/merchant");
  await expect(page.getByRole("heading", { name: "Merchant console" })).toBeVisible();
  await expect(page.getByTestId("mock-badge").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Create hold request" })).toBeEnabled();
});

test("guest wallet loads and offers passkey and demo sign-in", async ({ page }) => {
  await page.goto("/wallet");
  await expect(page.getByRole("heading", { name: "Your wallet" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create wallet with passkey" })).toBeVisible();
  await expect(page.getByRole("button", { name: "I already have a wallet" })).toBeEnabled();
  await expect(page.getByRole("button", { name: /demo wallet/ })).toBeVisible();
});

test("full mock flow: request, approve, partial capture, remainder released", async ({ page, context }) => {
  // Merchant creates a 200 USDC hold request.
  await page.goto("/merchant");
  await page.getByLabel("Amount (USDC)").fill("200");
  await page.getByRole("button", { name: "Create hold request" }).click();
  const link = await page.getByTestId("share-link").inputValue();
  expect(link).toContain("/wallet?hold=");

  // Guest opens the link in another tab (same browser: mock state is shared via localStorage).
  const guest = await context.newPage();
  await guest.goto(link);
  await guest.getByRole("button", { name: /demo wallet/ }).click();
  const request = guest.getByTestId("wallet-request").first();
  await expect(request).toContainText("200.00 USDC");
  await request.getByRole("button", { name: "Approve hold" }).click();
  await expect(guest.getByTestId("balances")).toContainText("300.00"); // available
  await expect(guest.getByTestId("balances")).toContainText("200.00"); // held

  // Guest cannot send held funds, can send the free part (through execute in the real wallet).
  await guest.getByLabel(/^To/).fill("GFRIENDXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX");
  await guest.getByLabel("Send amount (USDC)").fill("301");
  await guest.getByRole("button", { name: "Send" }).click();
  await expect(guest.getByText("That would dip into funds held for a merchant")).toBeVisible();
  await guest.getByLabel("Send amount (USDC)").fill("100");
  await guest.getByRole("button", { name: "Send" }).click();
  await expect(guest.getByText("Sent 100.00 USDC")).toBeVisible();
  await expect(guest.getByTestId("balances")).toContainText("400.00"); // total

  // Merchant captures 150 and releases the rest.
  await page.reload();
  const hold = page.getByTestId("merchant-hold").first();
  await expect(hold).toContainText("Held");
  await hold.getByLabel("Capture amount (USDC)").fill("150");
  await hold.getByRole("button", { name: "Capture" }).click();
  await expect(page.getByText("Captured", { exact: true })).toBeVisible();

  await guest.reload();
  await expect(guest.getByTestId("balances")).toContainText("250.00"); // total and available
  await expect(guest.getByText("Released to you")).toBeVisible();
});

test("virtual WebAuthn authenticator is available for passkey tests", async ({ page }) => {
  await page.goto("/wallet");
  const auth = await addVirtualAuthenticator(page);
  const supported = await page.evaluate(
    () => typeof PublicKeyCredential !== "undefined" && PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(),
  );
  expect(supported).toBe(true);
  expect(await auth.credentials()).toHaveLength(0);
  await auth.remove();
});
