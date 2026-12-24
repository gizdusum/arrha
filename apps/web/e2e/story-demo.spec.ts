import { devices, expect, test, type Page } from "@playwright/test";
import { openApprovalSheet, pageSettled, settled } from "./helpers/wallet";

/**
 * The guided demo (beta UX phase 2, PR B): one hotel story at /app/demo. On a phone both roles
 * take turns on one screen, with "Step x of 4", a role badge and a "Switch to guest" handoff; on
 * a wide screen the guest's phone (the real wallet, framed) stands beside the desk. Every step is
 * the real flow: a real request, the guest's own approval, real captures the backend checks.
 * Set ARRHA_SHOTS to a folder to save the screens.
 */
const PHONES = [
  { name: "iphone", width: 390, height: 844, userAgent: devices["iPhone 14"].userAgent },
  { name: "android", width: 412, height: 915, userAgent: devices["Pixel 7"].userAgent },
] as const;

const SHOTS = process.env.ARRHA_SHOTS;

async function shot(page: Page, name: string) {
  if (SHOTS) {
    await pageSettled(page);
    await page.screenshot({ path: `${SHOTS}/${name}.png`, style: "nextjs-portal{display:none}" });
  }
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(over).toBeLessThanOrEqual(0);
}

for (const phone of PHONES) {
  test.describe(`${phone.name} ${String(phone.width)}x${String(phone.height)}`, () => {
    test.use({
      viewport: { width: phone.width, height: phone.height },
      userAgent: phone.userAgent,
      hasTouch: true,
      isMobile: true,
    });

    test("one phone plays both roles: ask, approve, overcharge refused, charge, $60 back", async ({
      page,
    }) => {
      const tag = `${String(phone.width)}-${phone.name}`;
      await page.goto("/app/demo");
      const story = page.getByTestId("story");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        "Try a hotel hold. You play both sides.",
      );
      await expect(
        page.getByRole("button", { name: "Start at the front desk", exact: true }),
      ).toBeEnabled();
      await expect(page.getByRole("heading", { level: 1 })).not.toBeFocused();
      await shot(page, `${tag}-demo-0-intro`);
      await page.getByRole("button", { name: "Start at the front desk", exact: true }).click();

      // Step 1, the desk: the request is filled in, one button sends it.
      const bar = page.getByTestId("story-bar");
      await expect(bar).toContainText("Step 1 of 4");
      await expect(page.getByTestId("story-role")).toHaveText("You are the front desk");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ask Room 204 for a hold");
      await noSideScroll(page);
      // Sealed: the demo never sends the judge away to set up the desk (docs/sealed-fixes.md).
      await expect(page.getByRole("link", { name: /set up the front desk/i })).toHaveCount(0);
      await shot(page, `${tag}-demo-1-ask`);
      await page.getByRole("button", { name: "Ask to hold $200", exact: true }).click();
      await expect(page.getByTestId("story-waiting")).toContainText(
        "Waiting for the guest to approve $200",
      );
      await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
      await shot(page, `${tag}-demo-2-waiting`);

      // Step 2, the guest: the same phone, the real wallet link.
      await page.getByTestId("switch-to-guest").click();
      await expect(page).toHaveURL(/\/wallet\?/);
      await expect(page.getByTestId("story-bar")).toContainText("Step 2 of 4");
      await expect(page.getByTestId("story-role")).toHaveText("You are the guest");
      await page.getByRole("button", { name: /demo wallet/ }).click();
      await expect(page.getByTestId("balances")).toContainText("$250");
      await shot(page, `${tag}-demo-3-guest`);
      const sheet = await openApprovalSheet(page);
      await sheet.getByRole("button", { name: "Approve hold", exact: true }).click();
      await expect(page.getByTestId("active-hold")).toContainText("$200");
      const foot = page.getByTestId("story-foot");
      await expect(foot.getByRole("link", { name: /Back to the front desk/ })).toBeVisible();
      await shot(page, `${tag}-demo-4-approved`);
      await foot.getByRole("link", { name: /Back to the front desk/ }).click();

      // Step 3, the desk: the compact charge screen and the DEMO ONLY shortcuts.
      await expect(page).toHaveURL(/\/app\/demo$/);
      await expect(page.getByTestId("story-bar")).toContainText("Step 3 of 4");
      await expect(page.getByTestId("story-approved")).toContainText(
        "Guest approved. $200 is held for you.",
      );
      const demo = page.getByTestId("demo-box");
      await expect(demo).toContainText("Demo only");
      await noSideScroll(page);
      await shot(page, `${tag}-demo-5-charge`);

      // $201 of $200: the confirm step says it will be refused, the backend refuses it.
      await demo.getByRole("button", { name: "Try to overcharge ($201)", exact: true }).click();
      const amount = page.getByLabel("Final amount for the stay", { exact: true });
      await expect(amount).toHaveValue("201");
      await page.getByRole("button", { name: "Charge $201", exact: true }).click();
      const confirm = page.getByTestId("confirm-action");
      await expect(confirm).toContainText("The network will refuse it, and nothing will move.");
      await confirm.getByRole("button", { name: "Charge $201", exact: true }).click();
      const refused = page.getByTestId("story-refused");
      await expect(refused).toContainText("The network said no. Nothing moved.");
      await expect(refused).toBeFocused();
      await expect(story.locator('[data-arri="refusing"]')).toBeVisible();
      await shot(page, `${tag}-demo-6-refused`);

      // Then the real stay: $140, asked first.
      await page.getByRole("button", { name: "Charge $140 instead", exact: true }).click();
      await expect(page.getByTestId("confirm-action")).toContainText(
        "Charge $140 and release $60 to the guest?",
      );
      await page
        .getByTestId("confirm-action")
        .getByRole("button", { name: "Charge $140", exact: true })
        .click();
      await expect(page.getByTestId("story-charged")).toContainText(
        "$140 charged. $60 went back to the guest.",
      );
      await shot(page, `${tag}-demo-7-charged`);

      // Step 4, the guest sees what came back.
      await page.getByTestId("switch-to-guest").click();
      await expect(page.getByTestId("story-bar")).toContainText("Step 4 of 4");
      await expect(page.getByTestId("hold-result")).toContainText(
        "$140 charged, $60 back in your balance",
      );
      await expect(page.getByTestId("balances")).toContainText("$110");
      await shot(page, `${tag}-demo-8-result`);
      await page
        .getByTestId("story-foot")
        .getByRole("button", { name: /Finish the story/ })
        .click();

      // Done: three takeaways, and always a way to start over (the wallet tops up).
      await expect(page.getByTestId("story-done")).toBeVisible();
      await expect(page.getByTestId("story-free")).toContainText(
        "The guest's wallet has $110 free now. Another $200 run needs more than that.",
      );
      await expect(
        page.getByRole("button", { name: "Try the other ending (expiry)", exact: true }),
      ).toBeVisible();
      await expect(page.getByTestId("motion-toggle")).toContainText("the animation");
      await noSideScroll(page);
      await shot(page, `${tag}-demo-9-done`);
      await page.getByRole("button", { name: "Run it again", exact: true }).click();
      await expect(
        page.getByRole("button", { name: "Ask to hold $200", exact: true }),
      ).toBeVisible();
    });
  });
}

test("a guest who declines on the phone finds the way back to the desk", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/demo");
  await page.getByRole("button", { name: "Start at the front desk", exact: true }).click();
  await page.getByRole("button", { name: "Ask to hold $200", exact: true }).click();
  await page.getByTestId("switch-to-guest").click();
  await page.getByRole("button", { name: /demo wallet/ }).click();
  await page.getByRole("button", { name: "Decline", exact: true }).click();
  await page.getByRole("button", { name: "Decline request", exact: true }).click();
  await page
    .getByTestId("story-foot")
    .getByRole("link", { name: "Back to the front desk" })
    .click();
  await expect(page.getByText("The guest said no", { exact: false }).first()).toBeVisible();
});

/**
 * Sealed (docs/sealed-fixes.md, 25 Dec): signing in on a phone drew the request at the scroll
 * offset of the button just tapped and jumped to the top a frame later, so a tap on "Decline" the
 * moment it appeared fell beside it and nothing happened.
 */
for (const lang of ["en", "tr"] as const) {
  test(`the request's buttons are where they first appear, ${lang}`, async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __offsets: number[]; __tops: number[] };
      w.__offsets = [];
      w.__tops = [];
      const look = () => {
        const bar = document.querySelector('[data-testid="sheet-action-bar"]');
        const button = bar?.querySelector(".btn-ghost");
        if (bar?.querySelector('[data-testid="decline-confirm"]')) return; // answered: other buttons
        if (button) w.__tops.push(Math.round(button.getBoundingClientRect().top));
        else w.__offsets.push(window.scrollY);
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/app/demo?lang=${lang}`);
    // Slower than this Mac, about a mid-range phone: the wrong frame was then drawn every time.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    const [start, ask] =
      lang === "en"
        ? ["Start at the front desk", "Ask to hold $200"]
        : ["Resepsiyondan başla", "200 $ ön provizyon iste"];
    await page.getByRole("button", { name: start, exact: true }).click();
    await page.getByRole("button", { name: ask, exact: true }).click();
    await page.getByTestId("switch-to-guest").click();
    await page.locator(".button-col .btn-primary").click();
    const decline = page.getByTestId("sheet-action-bar").locator(".btn-ghost");
    await expect(page.getByTestId("balances")).toContainText("250");
    await decline.click();
    await expect(page.getByTestId("decline-confirm")).toBeVisible();
    const seen = await page.evaluate(() => {
      const w = window as unknown as { __offsets: number[]; __tops: number[] };
      return { scrolled: Math.max(...w.__offsets), tops: w.__tops };
    });
    expect(seen.scrolled, "the sign-in button was below the fold").toBeGreaterThan(100);
    expect([...new Set(seen.tops)], "one place from the first frame on").toHaveLength(1);
  });
}

/**
 * Both ways a guest can arrive. Opening the demo wallet saves its session a moment after the tap
 * (it loads code first), so the wallet is waited for: leaving at once made the next page signed
 * in or signed out by chance (docs/sealed-fixes.md).
 */
for (const guest of ["wallet already open", "wallet not open yet"] as const) {
  test(`a half-finished demo does not label another hotel's request, ${guest}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/app/demo");
    await page.getByRole("button", { name: "Start at the front desk", exact: true }).click();
    await page.getByRole("button", { name: "Ask to hold $200", exact: true }).click();
    await page.getByTestId("switch-to-guest").click();
    const openWallet = page.getByRole("button", { name: /demo wallet/ });
    if (guest === "wallet already open") {
      await openWallet.click();
      await expect(page.getByTestId("balances")).toContainText("$250");
    }
    await expect(page.getByTestId("story-bar")).toBeVisible();

    // A second request, from the real front desk.
    await page.goto("/merchant");
    await page.getByRole("button", { name: "Create hold request", exact: true }).click();
    await expect(page.getByTestId("share-link")).toHaveValue(/\/wallet\?/);
    await page.goto(await page.getByTestId("share-link").inputValue());
    if (guest === "wallet not open yet") {
      await expect(page.getByTestId("wallet-request")).toBeVisible();
      await expect(page.getByTestId("story-bar")).toHaveCount(0);
      await openWallet.click();
    }
    await expect(page.getByTestId("balances")).toContainText("$250");
    await expect(page.getByRole("button", { name: "Review and approve" }).first()).toBeVisible();
    await expect(page.getByTestId("story-bar")).toHaveCount(0);
  });
}

test("Skip to expiry is honest: it explains the clock, then releases for real and starts a short hold", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/demo");
  await page.getByRole("button", { name: "Start at the front desk", exact: true }).click();
  await page.getByRole("button", { name: "Ask to hold $200", exact: true }).click();
  await page.getByTestId("switch-to-guest").click();
  await page.getByRole("button", { name: /demo wallet/ }).click();
  const sheet = await openApprovalSheet(page);
  await sheet.getByRole("button", { name: "Approve hold", exact: true }).click();
  await expect(page.getByTestId("active-hold")).toContainText("$200");
  await page.getByTestId("story-foot").getByRole("link").click();

  const skip = page.getByRole("button", { name: "Skip to expiry", exact: true });
  await expect(skip).toHaveAttribute("aria-expanded", "false");
  await skip.click();
  await expect(skip).toHaveAttribute("aria-expanded", "true");
  const info = page.getByTestId("story-expiry-info");
  await expect(info).toContainText("The network's clock cannot be skipped.");
  await info
    .getByRole("button", { name: "Release and start a 3-minute hold", exact: true })
    .click();
  // The $200 hold was released for real; the expiry ending asks for a short $100 hold.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "The other ending: a hold nobody charges",
  );
  await expect(page.getByRole("button", { name: "Ask to hold $100", exact: true })).toBeVisible();
  await expect(page.getByText("A real 3-minute hold, so it ends while you watch")).toBeVisible();
});

test.describe("desktop 1440", () => {
  test.use({ viewport: { width: 1440, height: 1000 } });

  test("the desk beside the guest's phone: the real wallet in a frame", async ({ page }) => {
    await page.goto("/app/demo");
    await expect(page.getByRole("list", { name: "Guided demo steps" })).toBeVisible();
    await expect(page.getByTestId("story-bar")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Start at the front desk", exact: true }),
    ).toBeEnabled();
    await shot(page, "1440-demo-0-intro");
    await page.getByRole("button", { name: "Start at the front desk", exact: true }).click();
    await page.getByRole("button", { name: "Ask to hold $200", exact: true }).click();
    await expect(page.getByTestId("story-waiting")).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: "Approve it" })).toHaveAttribute(
      "aria-current",
      "step",
    );
    // No handoff on a wide screen: the guest's phone is right there.
    await expect(page.getByTestId("switch-to-guest")).toHaveCount(0);
    const phone = page.frameLocator('[data-testid="story-phone"]');
    await expect(phone.getByTestId("wallet-request")).toContainText("Asks you to hold up to $200");
    await expect(phone.getByTestId("story-foot")).toHaveCount(0);
    await phone.getByRole("button", { name: /demo wallet/ }).click();
    await phone.getByRole("button", { name: "Review and approve", exact: true }).click();
    await shot(page, "1440-demo-1-approve");
    await phone.getByRole("button", { name: "Approve hold", exact: true }).click();

    // The desk sees the approval without a reload.
    await expect(page.getByTestId("story-approved")).toBeVisible();
    await page
      .getByTestId("demo-box")
      .getByRole("button", { name: "Finish the stay ($140)", exact: true })
      .click();
    await page.getByRole("button", { name: "Charge $140", exact: true }).click();
    await settled(page.getByTestId("confirm-action"));
    await shot(page, "1440-demo-2-charge");
    await page
      .getByTestId("confirm-action")
      .getByRole("button", { name: "Charge $140", exact: true })
      .click();
    await expect(page.getByTestId("story-charged")).toBeVisible();
    await expect(phone.getByTestId("hold-result")).toContainText(
      "$140 charged, $60 back in your balance",
    );
    await shot(page, "1440-demo-3-charged");
    await page.getByRole("button", { name: "finish the story", exact: true }).click();
    await expect(page.getByTestId("story-done")).toBeVisible();
  });
});
