/**
 * The first outside tester's notes (23 Dec 2026), sealed on the offline demo: the name's caveat is
 * in sight before approving, the merchant is said to set the amount, and a charged hold is
 * "Charged", not "Released". The desk's reload is in desk-setup.test.ts and, on testnet,
 * desk-reload.testnet.spec.ts. Set ARRHA_SHOTS to save shots.
 */
import { expect, test, type Page } from "@playwright/test";
import { openApprovalSheet, pageSettled } from "./helpers/wallet";

const SHOTS = process.env.ARRHA_SHOTS;
const TEXT = {
  en: {
    amount: "Amount ($, test USDC)",
    create: "Create hold request",
    notice: "Name not verified",
    lede: "The merchant sets the final amount, never above the limit.",
    promise: "The merchant sets the final amount, never more than $200. The rest stays yours.",
    demo: /demo wallet/,
    review: "Review and approve",
    approve: "Approve hold",
  },
  tr: {
    amount: /^Tutar/,
    create: "Ön provizyon isteği oluştur",
    notice: "Ad doğrulanmadı",
    lede: "Kesin tutarı işletme belirler, limiti aşamaz.",
    promise: "Kesin tutarı işletme belirler, en fazla 200 $ olabilir. Kalanı sizde kalır.",
    demo: /demo cüzdan/i,
    review: "İncele ve onayla",
    approve: "Ön provizyonu onayla",
  },
} as const;

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await pageSettled(page);
  await page.screenshot({ path: `${SHOTS}/${name}.png`, style: "nextjs-portal{display:none}" });
}

for (const [width, height, lang, theme] of [
  [390, 844, "en", "night"],
  [390, 844, "tr", "dawn"],
  [360, 640, "en", "dawn"],
  [360, 640, "tr", "night"],
  [1280, 720, "en", "night"],
] as const)
  test(`the name's caveat stands above the approve button, unopened, at ${String(width)} px (${lang})`, async ({
    page,
  }) => {
    const x = TEXT[lang];
    const tag = `${String(width)}-${lang}`;
    await page.addInitScript((t) => {
      if (t === "dawn") localStorage.setItem("arrha-theme", "dawn");
    }, theme);
    await page.setViewportSize({ width, height });
    await page.goto(`/merchant?lang=${lang}`);
    await page.getByLabel(x.amount).first().fill("200");
    await page.getByRole("button", { name: x.create, exact: true }).click();
    await expect(page.getByTestId("share-link")).toHaveValue(/\/wallet\?/);
    await page.goto(await page.getByTestId("share-link").inputValue());

    // Before sign-in, beside the name.
    const request = page.getByTestId("wallet-request");
    await expect(request.getByTestId("name-notice")).toHaveText(x.notice);
    await expect(request.getByTestId("name-notice")).toBeInViewport({ ratio: 1 });
    await expect(request).toContainText(x.lede);
    await shot(page, `${tag}-1-request`);
    await page.getByRole("button", { name: x.demo }).click();
    await expect(request.getByTestId("name-notice")).toBeInViewport({ ratio: 1 });

    const sheet =
      lang === "en"
        ? await openApprovalSheet(page)
        : (await page.getByRole("button", { name: x.review, exact: true }).click(),
          page.getByTestId("approval-sheet"));
    await pageSettled(page);
    // In the sheet, with nothing opened or scrolled: the caveat and, below it, the button.
    const notice = sheet.getByTestId("name-notice");
    const approve = sheet.getByRole("button", { name: x.approve, exact: true });
    await expect(notice).toBeInViewport({ ratio: 1 });
    await expect(approve).toBeInViewport({ ratio: 1 });
    expect(await notice.evaluate((e) => e.closest("details"))).toBeNull();
    const [n, b] = [await notice.boundingBox(), await approve.boundingBox()];
    expect((n?.y ?? 0) + (n?.height ?? 0)).toBeLessThan(b?.y ?? 0);
    await expect(sheet).toContainText(x.promise);
    await shot(page, `${tag}-2-sheet`);
  });

test("a charged hold is Charged at the desk, in the wallet and at home, however it closed", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/merchant");
  await page.getByLabel("Amount ($, test USDC)", { exact: true }).fill("200");
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  await expect(page.getByTestId("share-link")).toHaveValue(/\/wallet\?/);
  const link = await page.getByTestId("share-link").inputValue();
  const guest = await context.newPage();
  await guest.setViewportSize({ width: 390, height: 844 });
  await guest.goto(link);
  await guest.getByRole("button", { name: /demo wallet/ }).click();
  const sheet = await openApprovalSheet(guest);
  await sheet.getByRole("button", { name: "Approve hold", exact: true }).click();
  await expect(guest.getByTestId("active-hold")).toContainText("The merchant sets the amount");

  // Charge $50 and keep the rest held: still "Held" at the desk, and $150 held at home.
  await page.reload();
  const hold = page.getByTestId("merchant-hold").first();
  await hold.getByLabel("Amount to charge ($, test USDC)", { exact: true }).fill("50");
  await hold.getByRole("checkbox").uncheck();
  await hold.getByRole("button", { name: "Charge", exact: true }).click();
  await hold.getByRole("button", { name: "Charge $50", exact: true }).click();
  await expect(hold.locator(".pill")).toHaveText("Held");
  await expect(hold).toContainText("$150");
  const home = await context.newPage();
  await home.setViewportSize({ width: 390, height: 844 });
  await home.goto("/app");
  const row = home.getByTestId("recent-holds").locator("[data-state=ready] li").first();
  await expect(row.locator(".home-activity-state")).toHaveText("Held");
  await expect(row.locator(".home-activity-amount")).toHaveText("$150");

  // Then release the rest: the chain's word for this is "released", ours is what was charged.
  await hold.getByRole("button", { name: "Release all", exact: true }).click();
  await hold.getByRole("button", { name: "Release $150", exact: true }).click();
  await expect(page.getByTestId("outcome").first()).toHaveText("Charged $50 · released $150");
  await expect(hold.locator(".pill")).toHaveText("Charged $50");
  await shot(page, "390-3-desk-charged");
  await home.reload();
  await expect(row.locator(".home-activity-state")).toHaveText("Charged $50");
  await expect(row.locator(".home-activity-amount")).toHaveText("$200");
  await row.scrollIntoViewIfNeeded();
  await shot(home, "390-4-home-charged");
  await expect(guest.getByTestId("hold-result")).toContainText("$50 charged, $150 back", {
    timeout: 30_000,
  });
});
