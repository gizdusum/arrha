import { devices, expect, test, type Page } from "@playwright/test";
import { holdScripts } from "./helpers/slow-scripts";
import { openApprovalSheet } from "./helpers/wallet";

/**
 * The Android retest of 24 Dec 2026 (docs/sealed-fixes.md): an action whose answer was lost, then
 * a reload or another button. This build is offline: "arrha.mock-lost" makes the next action lose
 * its answer; it lands that many ms later (also after a reload), or never, and with "partial" a
 * charge lands without the release after it (lib/arrha/index.ts).
 */
test.use({
  viewport: { width: 412, height: 915 },
  userAgent: devices["Pixel 7"].userAgent,
  hasTouch: true,
  isMobile: true,
});

const loseNextAnswer = (page: Page, how: string) =>
  page.evaluate((v) => {
    window.localStorage.setItem("arrha.mock-lost", v);
  }, how);

async function openWallet(guest: Page, link = "/wallet") {
  await guest.goto(link);
  await guest.getByRole("button", { name: /demo wallet/ }).click();
  await expect(guest.getByTestId("balances")).toBeVisible();
}

async function createRequest(page: Page, amount: string): Promise<string> {
  await page.goto("/merchant");
  await page.getByLabel("Amount ($, test USDC)", { exact: true }).fill(amount);
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  await expect(page.getByTestId("share-link")).toHaveValue(/\/wallet\?hold=/);
  return page.getByTestId("share-link").inputValue();
}

async function askInDemo(page: Page) {
  await page.goto("/app/demo");
  await page.getByRole("button", { name: "Start at the front desk", exact: true }).click();
  await page.getByRole("button", { name: "Ask to hold $200", exact: true }).click();
  await expect(page.getByTestId("story-waiting")).toBeVisible();
}

/** The guided demo up to the desk's charge screen, with $200 held. */
async function demoCharge(page: Page) {
  await askInDemo(page);
  await page.getByTestId("switch-to-guest").click();
  await page.getByRole("button", { name: /demo wallet/ }).click();
  const sheet = await openApprovalSheet(page);
  await sheet.getByRole("button", { name: "Approve hold", exact: true }).click();
  await page
    .getByTestId("story-foot")
    .getByRole("link", { name: /Back to the front desk/ })
    .click();
  await expect(page.getByTestId("story-approved")).toBeVisible();
}

const amountField = (page: Page) => page.locator(".demo-money input");
const chargeButton = (page: Page) => page.locator(".demo-foot .gw-big-btn");

async function tapCharge(page: Page, amount: string) {
  await amountField(page).fill(amount);
  await chargeButton(page).click();
  await page.getByTestId("confirm-action").locator(".btn-primary").click();
}

test.describe("the guided demo: a charge whose answer was lost", () => {
  test("settles by itself, and cannot be charged again meanwhile", async ({ page }) => {
    await demoCharge(page);
    await loseNextAnswer(page, "3000");
    await tapCharge(page, "20");
    const checking = page.getByTestId("story-checking");
    await expect(checking).toContainText("it may have been sent");
    // In sight, not under the fixed button.
    const foot = await page.locator(".demo-foot").last().boundingBox();
    const box = await checking.boundingBox();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(foot?.y ?? 0);
    await expect(chargeButton(page)).toBeDisabled();
    await expect(page.getByTestId("story")).not.toContainText(/Nothing moved|not charged/);
    await expect(page.getByTestId("story-charged")).toContainText(
      "$20 charged. $180 went back to the guest.",
    );
  });

  test("the same after a reload in the middle", async ({ page }) => {
    await demoCharge(page);
    await loseNextAnswer(page, "9000");
    await tapCharge(page, "20");
    await expect(page.getByTestId("story-checking")).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("story-checking")).toContainText("it may have been sent");
    await expect(chargeButton(page)).toBeDisabled();
    await expect(page.getByTestId("story-charged")).toContainText("$20 charged.", {
      timeout: 15_000,
    });
  });

  test("Turkish: a final charge that lands late releases the rest by itself", async ({
    page,
    context,
  }) => {
    await demoCharge(page);
    await context.addCookies([{ url: page.url(), name: "arrha-lang", value: "tr" }]);
    await page.reload();
    await loseNextAnswer(page, "4000 partial mock-ours");
    await tapCharge(page, "140");
    await expect(page.getByTestId("story-checking")).toContainText("gönderilmiş olabilir");
    await expect(page.getByTestId("story-charged")).toContainText("140 $ tahsil edildi.");
  });

  test("a lost charge that cannot be proven ours: the release waits for a person", async ({
    page,
  }) => {
    await demoCharge(page);
    await loseNextAnswer(page, "2000 partial");
    await tapCharge(page, "140");
    await expect(page.getByTestId("story-rest-held")).toContainText("$60 is still held.");
    const release = page.getByRole("button", { name: "Release $60 to the guest" });
    await expect(release).toBeEnabled();
    await page.waitForTimeout(2500);
    await expect(release).toBeEnabled();
    await release.click();
    await expect(page.getByTestId("story-charged")).toContainText("$140 charged.");
  });

  for (const lang of ["en", "tr"] as const) {
    test(`charged, but the release not confirmed: only the release, at once (${lang})`, async ({
      page,
      context,
    }) => {
      const en = lang === "en";
      await demoCharge(page);
      await context.addCookies([{ url: page.url(), name: "arrha-lang", value: lang }]);
      await page.reload();
      await loseNextAnswer(page, "no-release");
      await tapCharge(page, "140");
      const story = page.getByTestId("story");
      await expect(page.getByTestId("story-rest-held")).toContainText(
        en
          ? "$140 was charged once. $60 is still held."
          : "140 $ bir kez tahsil edildi. 60 $ hâlâ blokede.",
      );
      await expect(story).toContainText(
        en ? "You can release it again now. That is safe" : "Bu güvenlidir",
      );
      await expect(page.getByTestId("story-checking")).toHaveCount(0);
      await expect(amountField(page)).toHaveCount(0);
      const release = page.getByRole("button", {
        name: en ? "Release $60 to the guest" : "60 $ tutarını misafire serbest bırak",
      });
      await expect(release).toBeEnabled();
      await expect(release).toBeInViewport({ ratio: 1 });
      await release.click();
      await expect(page.getByTestId("story-charged")).toContainText(
        en ? "$140 charged. $60 went back to the guest." : "140 $ tahsil edildi.",
      );
    });
  }

  test("never landed: says so once it is known, and it may be charged again", async ({ page }) => {
    await page.clock.install();
    await demoCharge(page);
    await loseNextAnswer(page, "never");
    await tapCharge(page, "140");
    await expect(page.getByTestId("story-checking")).toBeVisible();
    await page.clock.fastForward("01:50");
    await expect(page.getByTestId("story")).toContainText("It did not go through");
    await tapCharge(page, "140");
    await expect(page.getByTestId("story-charged")).toContainText("$140 charged. $60 went back");
  });
});

test("the guided demo: a request nobody answered ends, also after a reload and from /app", async ({
  page,
}) => {
  await page.clock.install();
  await askInDemo(page);
  await page.clock.fastForward("01:01:00");
  const over = page.getByTestId("story-unanswered");
  await expect(over).toContainText("Nobody answered in time, so nothing is held.");
  await page.reload();
  await expect(over).toBeVisible();
  await page.goto("/app");
  await page.locator('a[href="/app/demo"]').first().click();
  await expect(over).toBeVisible();
  await page.getByRole("button", { name: "Ask for a new hold", exact: true }).click();
  await page.getByRole("button", { name: "Ask to hold $200", exact: true }).click();
  await expect(page.getByTestId("story-waiting")).toBeVisible();
});

test("approve, answer lost, reload: Decline waits and says why, and the hold shows when it lands", async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  const link = await createRequest(page, "20");
  const guest = await context.newPage();
  await openWallet(guest, link);
  await loseNextAnswer(guest, "15000");
  const sheet = await openApprovalSheet(guest);
  await sheet.getByRole("button", { name: "Approve hold", exact: true }).click();
  await expect(sheet).toContainText("it may have been sent");
  await guest.reload();
  await expect(guest.getByTestId("approval-waiting")).toContainText("it may have been sent");
  await expect(guest.getByRole("button", { name: "Decline", exact: true })).toBeDisabled();
  await expect(guest.getByRole("button", { name: "Review and approve" })).toBeDisabled();

  // The desk cannot withdraw it either.
  await page.bringToFront();
  await page.reload();
  const row = page.getByTestId("merchant-hold").first();
  await expect(row.getByTestId("hold-waiting")).toContainText("it may have been sent");
  await expect(row.getByRole("button", { name: "Cancel request", exact: true })).toBeDisabled();

  await guest.bringToFront();
  await expect(guest.getByTestId("wallet-receipt")).toContainText("$20", { timeout: 35_000 });
  await expect(guest.getByTestId("balances")).toContainText("$230");
  await expect(guest.getByRole("button", { name: "Decline", exact: true })).toHaveCount(0);
});

test("the front desk after a reload: a charge on its way keeps every button waiting", async ({
  page,
  context,
}) => {
  const link = await createRequest(page, "20");
  const guest = await context.newPage();
  await openWallet(guest, link);
  const sheet = await openApprovalSheet(guest);
  await sheet.getByRole("button", { name: "Approve hold", exact: true }).click();
  await expect(guest.getByTestId("wallet-receipt")).toBeVisible();

  await page.bringToFront();
  const row = page.getByTestId("merchant-hold").first();
  await row.getByLabel("Amount to charge ($, test USDC)", { exact: true }).fill("5");
  await row.getByRole("checkbox").uncheck();
  await row.getByRole("button", { name: "Charge", exact: true }).click();
  await loseNextAnswer(page, "9000");
  await row.getByRole("button", { name: "Charge $5", exact: true }).click();
  await expect(row).toContainText("it may have been sent");
  await page.reload();
  await expect(row.getByTestId("hold-waiting")).toBeVisible();
  await expect(row.getByRole("button", { name: "Charge", exact: true })).toBeDisabled();
  await expect(row.getByRole("button", { name: "Release all", exact: true })).toBeDisabled();
  await expect(row.getByTestId("hold-waiting")).toHaveCount(0, { timeout: 20_000 });
  await expect(row).toContainText("$5");
  await expect(row.getByRole("button", { name: "Release all", exact: true })).toBeEnabled();
});

test("the front desk: charged, release not confirmed: the row offers the release at once", async ({
  page,
  context,
}) => {
  const link = await createRequest(page, "20");
  const guest = await context.newPage();
  await openWallet(guest, link);
  const sheet = await openApprovalSheet(guest);
  await sheet.getByRole("button", { name: "Approve hold", exact: true }).click();
  await expect(guest.getByTestId("wallet-receipt")).toBeVisible();

  await page.bringToFront();
  const row = page.getByTestId("merchant-hold").first();
  await row.getByLabel("Amount to charge ($, test USDC)", { exact: true }).fill("14");
  await row.getByRole("button", { name: "Charge", exact: true }).click();
  await loseNextAnswer(page, "no-release");
  await row.getByTestId("confirm-action").locator(".btn-primary").click();
  await expect(row).toContainText("has not confirmed the release yet");
  await expect(row).toContainText("charged $14 of $20");
  const again = row.getByTestId("confirm-action").locator(".btn-primary");
  await expect(again).toContainText("Release $6");
  await expect(again).toBeEnabled();
  await again.click();
  await expect(page.getByTestId("desk-receipt")).toContainText("$6");
});

/** A $200 hold on the front desk, and its row. */
async function deskHold(page: Page) {
  const link = await createRequest(page, "200");
  const guest = await page.context().newPage();
  await openWallet(guest, link);
  const sheet = await openApprovalSheet(guest);
  await sheet.getByRole("button", { name: "Approve hold", exact: true }).click();
  await expect(guest.getByTestId("wallet-receipt")).toBeVisible();
  await guest.close();
  await page.bringToFront();
  return page.getByTestId("merchant-hold").first();
}
const askCharge = async (page: Page, amount: string, rest: "released" | "held") => {
  const row = page.getByTestId("merchant-hold").first();
  await row.getByLabel("Amount to charge ($, test USDC)", { exact: true }).fill(amount);
  await row.getByRole("checkbox").setChecked(rest === "released");
  await row.getByRole("button", { name: "Charge", exact: true }).click();
  return row.getByTestId("confirm-action").locator(".btn-primary");
};

test("two tabs: one keeps the rest held, so the other never releases it by itself", async ({
  page,
}) => {
  await deskHold(page);
  const other = await page.context().newPage();
  await other.goto("/merchant");
  const both = await askCharge(other, "140", "released");
  await page.bringToFront();
  const keep = await askCharge(page, "140", "held");
  // The other tab is pressed first and is slow to leave; this one overtakes it.
  const latency = (ms: string) =>
    page.evaluate((v) => {
      window.localStorage.setItem("arrha.mock-latency", v);
    }, ms);
  await latency("3000");
  await other.bringToFront();
  await both.click();
  await page.bringToFront();
  await latency("0");
  await loseNextAnswer(page, "6000");
  await keep.click();
  await expect(page.getByTestId("merchant-hold").first()).toContainText("it may have been sent");
  await other.bringToFront();
  const row = other.getByTestId("merchant-hold").first();
  await expect(row).toContainText("may still land");
  await expect(row).toContainText("charged $140 of $200", { timeout: 15_000 });
  await other.waitForTimeout(3000);
  await expect(row).toContainText("$60 held");
  await expect(row.getByRole("button", { name: "Release all", exact: true })).toBeEnabled();
  await expect(other.getByTestId("desk-receipt")).toHaveCount(0);
});

for (const [name, how, shown] of [
  ["is on its way", "20000", "$60 held"],
  ["landed first", null, "$40 held"],
] as const) {
  test(`our final charge keeps its receipt when another tab's charge ${name}`, async ({ page }) => {
    const row = await deskHold(page);
    const other = await page.context().newPage();
    await other.goto("/merchant");
    const latency = (ms: string) =>
      other.evaluate((v) => {
        window.localStorage.setItem("arrha.mock-latency", v);
      }, ms);
    await page.bringToFront();
    const both = await askCharge(page, "140", "released");
    await latency("5000");
    await both.click();
    // Between our charge and its release.
    await other.bringToFront();
    const theirs = other.getByTestId("merchant-hold").first();
    await expect(theirs).toContainText("charged $140 of $200", { timeout: 15_000 });
    await latency("0");
    const more = await askCharge(other, "20", "held");
    if (how !== null) await loseNextAnswer(other, how);
    await more.click();
    await page.bringToFront();
    const receipt = row.getByTestId("desk-receipt");
    await expect(receipt).toContainText("$140", { timeout: 15_000 });
    await expect(row).toContainText(shown);
    if (how !== null) await expect(row.getByTestId("hold-waiting")).toBeVisible();
    await expect(row.getByTestId("confirm-action")).toHaveCount(0);
  });
}

test("a final charge refused outright is not called done because another tab charged as much", async ({
  page,
}) => {
  const row = await deskHold(page);
  const charge = await askCharge(page, "140", "released");
  await loseNextAnswer(page, "beaten");
  await charge.click();
  await expect(row).toContainText("The capture failed");
  await expect(row).toContainText("charged $140 of $200");
  await expect(row.getByTestId("confirm-action")).not.toContainText("Release $60");
  await expect(page.getByTestId("desk-receipt")).toHaveCount(0);
});

test("Send after a reload: a send on its way keeps the next one waiting", async ({ page }) => {
  await openWallet(page);
  await page.getByRole("button", { name: "Send USDC", exact: true }).click();
  const panel = page.getByTestId("send-panel");
  await page.getByTestId("send-demo-chip").click();
  await panel.getByLabel("Send amount ($, test USDC)", { exact: true }).fill("5");
  await loseNextAnswer(page, "9000");
  await panel.getByRole("button", { name: "Send", exact: true }).click();
  await expect(panel).toContainText("it may have been sent");
  await page.reload();
  await page.getByRole("button", { name: "Send USDC", exact: true }).click();
  await expect(page.getByTestId("send-waiting")).toContainText("it may have been sent");
  await expect(panel.getByRole("button", { name: "Checking the test network…" })).toBeDisabled();
  await expect(page.getByTestId("send-waiting")).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByTestId("balances")).toContainText("$245");
});

for (const width of [375, 412]) {
  test(`Send: the amount's error stays above the keyboard at ${String(width)} px`, async ({
    page,
  }) => {
    await openWallet(page);
    await page.getByRole("button", { name: "Send USDC", exact: true }).click();
    const panel = page.getByTestId("send-panel");
    await page.getByTestId("send-demo-chip").click();
    // The keyboard only shrinks the visible part of the page: about 440 px stay on these phones.
    await page.setViewportSize({ width, height: 840 });
    await panel.getByLabel("Send amount ($, test USDC)", { exact: true }).fill("0");
    await panel.getByRole("button", { name: "Send", exact: true }).click();
    const error = page.getByTestId("send-amount-error");
    await expect(error).toBeVisible();
    await expect
      .poll(async () => {
        const box = await error.boundingBox();
        return box === null ? 9999 : box.y + box.height;
      })
      .toBeLessThan(440);
    await expect(panel.getByLabel("Send amount ($, test USDC)", { exact: true })).toBeInViewport({
      ratio: 1,
    });
  });
}

test("the fixed skies are as tall as the screen without the browser's bar", async ({ page }) => {
  await page.goto("/");
  const heights = await page.evaluate(() =>
    [...document.styleSheets]
      .flatMap((s) => [...s.cssRules])
      .filter((r): r is CSSStyleRule => r instanceof CSSStyleRule)
      .filter((r) => [".backdrop", ".site-page .site-sky"].includes(r.selectorText))
      .map((r) => r.style.height)
      .filter((h) => h !== ""),
  );
  expect(heights).toEqual(["100lvh", "100lvh"]);
});

// ---- Second retest, 24 Dec: what a row or a page still said after its hold had moved on.

test("the desk: an open Cancel question closes when the guest approves", async ({
  page,
  context,
}) => {
  const link = await createRequest(page, "20");
  const row = page.getByTestId("merchant-hold").first();
  await row.getByRole("button", { name: "Cancel request", exact: true }).click();
  await expect(row.getByTestId("confirm-action")).toBeVisible();
  const guest = await context.newPage();
  await openWallet(guest, link);
  const sheet = await openApprovalSheet(guest);
  await sheet.getByRole("button", { name: "Approve hold", exact: true }).click();
  await expect(guest.getByTestId("wallet-receipt")).toBeVisible();
  await page.bringToFront();
  await expect(row.getByRole("button", { name: "Release all", exact: true })).toBeVisible();
  await expect(row.getByRole("button", { name: "Charge", exact: true })).toBeVisible();
  await expect(row.getByTestId("confirm-action")).toHaveCount(0);
});

test("the desk: the receipt of a charge goes once another tab charged more", async ({
  page,
  context,
}) => {
  const link = await createRequest(page, "20");
  const guest = await context.newPage();
  await openWallet(guest, link);
  const sheet = await openApprovalSheet(guest);
  await sheet.getByRole("button", { name: "Approve hold", exact: true }).click();
  await expect(guest.getByTestId("wallet-receipt")).toBeVisible();

  const charge = async (desk: Page) => {
    const row = desk.getByTestId("merchant-hold").first();
    await row.getByLabel("Amount to charge ($, test USDC)", { exact: true }).fill("5");
    await row.getByRole("checkbox").uncheck();
    await row.getByRole("button", { name: "Charge", exact: true }).click();
    await row.getByRole("button", { name: "Charge $5", exact: true }).click();
    await expect(desk.getByTestId("desk-receipt")).toContainText("Charged $5");
  };
  await page.bringToFront();
  await charge(page);
  const other = await context.newPage();
  await other.goto("/merchant");
  await charge(other);
  await page.bringToFront();
  await expect(page.getByTestId("merchant-hold").first()).toContainText("charged $10 of $20");
  await expect(page.getByTestId("desk-receipt")).toHaveCount(0);
});

for (const lands of ["9000", "1500"]) {
  test(`Send: one that lands ${lands} ms later, over a reload, says Sent`, async ({ page }) => {
    await openWallet(page);
    await page.getByRole("button", { name: "Send USDC", exact: true }).click();
    const panel = page.getByTestId("send-panel");
    await page.getByTestId("send-demo-chip").click();
    await panel.getByLabel("Send amount ($, test USDC)", { exact: true }).fill("7");
    await loseNextAnswer(page, lands);
    await panel.getByRole("button", { name: "Send", exact: true }).click();
    await expect(panel).toContainText("it may have been sent");
    // The short one lands while the page is away.
    await page.goto("about:blank");
    if (lands === "1500") await page.waitForTimeout(2000);
    await page.goto("/wallet");
    await expect(panel.locator("[data-testid=receipt]:visible")).toContainText("$7", {
      timeout: 20_000,
    });
    await expect(page.getByTestId("balances")).toContainText("$243");
  });
}

for (const lang of ["en", "tr"]) {
  test(`Send: one that never landed says so after a reload, once it is certain (${lang})`, async ({
    page,
    context,
  }) => {
    await page.clock.install();
    await openWallet(page);
    await page.getByRole("button", { name: "Send USDC", exact: true }).click();
    const panel = page.getByTestId("send-panel");
    await page.getByTestId("send-demo-chip").click();
    await panel.getByLabel("Send amount ($, test USDC)", { exact: true }).fill("7");
    await loseNextAnswer(page, "never");
    await panel.getByRole("button", { name: "Send", exact: true }).click();
    await expect(panel).toContainText("it may have been sent");
    await context.addCookies([{ url: page.url(), name: "arrha-lang", value: lang }]);
    await page.reload();
    await expect(page.getByTestId("balances")).toBeVisible();
    const said = page.getByTestId("send-never-landed");
    await page.clock.fastForward("01:00");
    await expect(said).toHaveCount(0);
    await page.clock.fastForward("01:00");
    await expect(said).toContainText(
      lang === "tr" ? "7 $ gönderiminiz gerçekleşmedi." : "Your send of $7",
    );
    await expect(said).toContainText(lang === "tr" ? "Para hareketi olmadı." : "Nothing moved.");
    await expect(page.getByTestId("balances")).toContainText("250");
    // It stays until it is read, and then it is gone for good.
    await page.reload();
    await expect(said).toBeVisible();
    await said.getByRole("button").click();
    await expect(said).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("balances")).toBeVisible();
    await page.clock.fastForward("00:20");
    await expect(said).toHaveCount(0);
  });
}

test("the guided demo after a reload never says it waits for a guest who approved", async ({
  page,
}) => {
  await demoCharge(page);
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { seen: string[] }).seen = seen;
    new MutationObserver(() => {
      const s = document.querySelector("[data-testid=story]")?.getAttribute("data-screen");
      if (s && seen.at(-1) !== s) seen.push(s);
    }).observe(document, { subtree: true, childList: true, attributes: true });
  });
  await page.reload();
  await expect(page.getByTestId("story-approved")).toBeVisible();
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  expect(seen).toContain("loading");
  expect(seen).not.toContain("waiting");
});

test("the guided demo after a reload never shows its start screen first", async ({ page }) => {
  const intro = page.getByRole("heading", { name: "Try a hotel hold. You play both sides." });
  await page.goto("/app/demo");
  await expect(intro).toBeVisible();
  await askInDemo(page);
  // The server's HTML, before any of the page's scripts ran.
  const letThemIn = await holdScripts(page);
  await page.reload({ waitUntil: "commit" });
  await expect(page.getByTestId("story")).toHaveAttribute("data-screen", "intro");
  await expect(intro).toBeHidden();
  letThemIn();
  await expect(page.getByTestId("story-waiting")).toBeVisible();

  // A new visitor still sees it at once, without scripts.
  await page.evaluate(() => {
    window.sessionStorage.clear();
  });
  const again = await holdScripts(page);
  await page.reload({ waitUntil: "commit" });
  await expect(intro).toBeVisible();
  again();
});
