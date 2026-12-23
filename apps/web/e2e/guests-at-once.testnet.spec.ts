import { expect, test } from "@playwright/test";
import { addVirtualAuthenticator } from "./helpers/webauthn";

/**
 * Three guests, three phones, one moment: each makes a passkey wallet on Stellar TESTNET and
 * gets its test USDC. All go through one sponsor account, and the network keeps one pending
 * transaction per account, so the relay has to let them follow each other (live, 23 Dec: the
 * second of two was told "The network is busy").
 *
 * Opt-in and slow: pnpm --filter @arrha/web test:e2e:testnet.
 */
test.skip(!process.env.E2E_TESTNET, "run with pnpm --filter @arrha/web test:e2e:testnet");

const GUESTS = 3;

test("three guests create wallets at the same moment", async ({ browser }) => {
  const guests = await Promise.all(
    Array.from({ length: GUESTS }, async () => {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      await addVirtualAuthenticator(page);
      return page;
    }),
  );
  // One after another, so a dev server has compiled the page before the race starts.
  for (const page of guests) {
    await page.goto("/wallet");
    await expect(page.getByRole("button", { name: /^Create wallet with / })).toBeEnabled({
      timeout: 60_000,
    });
  }

  const answers: string[][] = guests.map(() => []);
  const start = Date.now();
  const since = () => `${((Date.now() - start) / 1000).toFixed(1)} s`;
  guests.forEach((page, i) => {
    page.on("response", (res) => {
      const path = new URL(res.url()).pathname;
      if (path === "/api/relay" || path === "/api/faucet")
        answers[i]?.push(`${path} ${String(res.status())} at ${since()}`);
    });
  });

  await Promise.all(
    guests.map(async (page, i) => {
      await page.getByRole("button", { name: /^Create wallet with / }).click();
      await expect(page.getByTestId("account-details")).toContainText(
        "Passkey wallet on Stellar testnet",
        { timeout: 120_000 },
      );
      console.log(
        `guest ${String(i + 1)}: wallet open at ${since()}; ${(answers[i] ?? []).join("; ")}`,
      );
    }),
  );
  for (const page of guests)
    await expect
      .poll(
        async () => {
          await page.reload();
          const total = page.getByTestId("balance-total");
          await expect(total).toContainText("$", { timeout: 30_000 });
          return total.textContent();
        },
        { timeout: 90_000, intervals: [3_000] },
      )
      .toContain("$250");
  expect(
    answers.flat().filter((a) => !a.includes(" 200 ")),
    "no refusal on the way",
  ).toEqual([]);
  await Promise.all(guests.map((page) => page.context().close()));
});
