import { expect, test } from "@playwright/test";
import { addVirtualAuthenticator } from "./helpers/webauthn";

/**
 * Creates a real passkey smart account on Stellar TESTNET with a virtual
 * authenticator. Network-dependent and slow, so opt-in:
 *   E2E_TESTNET=1 NEXT_PUBLIC_RELAYER_URL=... NEXT_PUBLIC_ARRHA_POLICY_ID=... \
 *   NEXT_PUBLIC_USDC_SAC_ID=... pnpm --filter @arrha/web test:e2e passkey-testnet
 * Needs a relayer (fee sponsor): smart-account-kit 0.11.1 will not deploy
 * from its shared default deployer. Needs the policy: the guard is installed
 * as a constructor policy.
 */
test.skip(
  !process.env.E2E_TESTNET ||
    !process.env.NEXT_PUBLIC_RELAYER_URL ||
    !process.env.NEXT_PUBLIC_ARRHA_POLICY_ID ||
    !process.env.NEXT_PUBLIC_USDC_SAC_ID,
  "set E2E_TESTNET=1, NEXT_PUBLIC_RELAYER_URL, NEXT_PUBLIC_ARRHA_POLICY_ID and NEXT_PUBLIC_USDC_SAC_ID",
);

test("create a passkey wallet on testnet", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/wallet");
  const auth = await addVirtualAuthenticator(page);
  await page.getByRole("button", { name: "Create wallet with passkey" }).click();
  await expect(page.getByText("Passkey · testnet")).toBeVisible({ timeout: 90_000 });
  expect(await auth.credentials()).toHaveLength(1);
  const address = await page.locator(".account .address").getAttribute("title");
  expect(address).toMatch(/^C[A-Z2-7]{55}$/);
  console.log("testnet smart account:", address);
});
