import { expect, test, type Page } from "@playwright/test";
import { openApprovalSheet, watchForTestId } from "./helpers/wallet";

/**
 * Arri keeps the visitor company while an action is with the network
 * (components/arri/arri-work-ghost.tsx). The offline demo answers at once, so these tests ask it
 * to take its time ("arrha.mock-latency", lib/arrha/index.ts).
 */
const slowNetwork = (page: Page, ms: number) =>
  page.addInitScript((v) => {
    window.localStorage.setItem("arrha.mock-latency", String(v));
  }, ms);

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function toApprovedHold(page: Page) {
  await page.goto("/app/demo");
  await button(page, "Start at the front desk").click();
  await button(page, "Ask to hold $200").click();
  await page.getByTestId("switch-to-guest").click();
  await page.getByRole("button", { name: /demo wallet/ }).click();
  const sheet = await openApprovalSheet(page);
  await sheet.getByRole("button", { name: "Approve hold", exact: true }).click();
}

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("approving: Arri over the sheet, new lines, a happy beat, then gone", async ({ page }) => {
    await slowNetwork(page, 4_500);
    await toApprovedHold(page);
    const arri = page.getByTestId("arri-work");
    await expect(arri).toHaveAttribute("data-kind", "approve");
    // Really on top of the modal sheet: the top layer.
    expect(await arri.evaluate((el) => el.matches(":popover-open"))).toBe(true);
    await expect(page.getByTestId("arri-work-line")).toHaveText("Arri is on it!");
    // Company only: no clicks, no focus, nothing for a screen reader; the status stays under it.
    await expect(arri).toHaveCSS("pointer-events", "none");
    await expect(arri).toHaveAttribute("aria-hidden", "true");
    expect(await arri.evaluate((el) => el.contains(document.activeElement))).toBe(false);
    await expect(arri.locator("[role=status], [aria-live]")).toHaveCount(0);
    await expect(arri.locator("[style]")).toHaveCount(0);
    await expect(page.getByTestId("chain-progress")).toBeVisible();
    await expect(page.getByTestId("arri-work-line")).toHaveText(
      "Arri is hungry but still working…",
    );
    // The result is there during the happy beat, not after it.
    await expect(arri).toHaveAttribute("data-phase", "done");
    await expect(page.getByTestId("wallet-receipt")).toContainText("Held $200");
    await expect(arri).toHaveCount(0, { timeout: 1_500 });
  });

  test("a refused charge: Arri leaves at once and never covers the error", async ({ page }) => {
    await slowNetwork(page, 1_500);
    await toApprovedHold(page);
    await page.getByTestId("story-foot").getByRole("link").click();
    await button(page, "Try to overcharge ($201)").click();
    await button(page, "Charge $201").click();
    // The moment the refusal shows, is Arri still there? Watched from inside the page.
    await page.evaluate(() => {
      const w = window as unknown as { covered?: boolean };
      new MutationObserver(() => {
        if (w.covered === undefined && document.querySelector('[data-testid="story-refused"]'))
          w.covered = document.querySelector('[data-testid="arri-work"]') !== null;
      }).observe(document, { childList: true, subtree: true });
    });
    await page
      .getByTestId("confirm-action")
      .getByRole("button", { name: "Charge $201", exact: true })
      .click();
    await expect(page.getByTestId("arri-work")).toHaveAttribute("data-kind", "charge");
    // While the charge runs, nothing on the screen can start a second one.
    await expect(button(page, "Finish the stay ($140)")).toBeDisabled();
    await expect(button(page, "Charging…")).toBeDisabled();
    await expect(page.getByTestId("story-refused")).toBeFocused();
    await expect(page.getByTestId("arri-work")).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { covered?: boolean }).covered)).toBe(
      false,
    );
  });
});

test("a quick answer shows no Arri: nothing flashes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await slowNetwork(page, 100);
  const arri = await watchForTestId(page, "arri-work");
  await toApprovedHold(page);
  await expect(page.getByTestId("wallet-receipt")).toBeVisible();
  expect(await arri.everShown()).toBe(false);
});

test("wide guided demo: one Arri, in the panel or the phone that acts", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 705 });
  await slowNetwork(page, 1_800);
  await page.goto("/app/demo");
  await button(page, "Start at the front desk").click();
  await button(page, "Ask to hold $200").click();
  const phone = page.frameLocator('[data-testid="story-phone"]');
  const desk = page.getByTestId("arri-work");
  const guest = phone.getByTestId("arri-work");
  await expect(desk).toHaveCount(1);
  await expect(page.locator("[data-arri-stage]").getByTestId("arri-work")).toBeVisible();
  const box = await desk.boundingBox();
  const panel = await page.locator("[data-arri-stage]").boundingBox();
  expect(Math.abs((box?.width ?? 0) - (panel?.width ?? 1))).toBeLessThanOrEqual(3);

  await phone.getByRole("button", { name: /demo wallet/ }).click();
  await phone.getByRole("button", { name: "Review and approve", exact: true }).click();
  await phone.getByRole("button", { name: "Approve hold", exact: true }).click();
  await expect(guest).toHaveCount(1);
  await expect(desk).toHaveCount(0);

  await button(page, "Finish the stay ($140)").click();
  await button(page, "Charge $140").click();
  await page
    .getByTestId("confirm-action")
    .getByRole("button", { name: "Charge $140", exact: true })
    .click();
  await expect(desk).toHaveCount(1);
  await expect(guest).toHaveCount(0);
  await expect(page.getByTestId("story-charged")).toBeVisible();
  await expect(desk).toHaveCount(0);
});

test("reduced motion: Arri stands still", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await slowNetwork(page, 2_000);
  await toApprovedHold(page);
  const arri = page.getByTestId("arri-work");
  await expect(arri).toBeVisible();
  expect(await arri.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
});

test("never over the device's passkey prompt: Arri starts once it has signed", async ({ page }) => {
  await page.goto("/design-system");
  const demo = page.getByTestId("ds-arri-work");
  const press = (name: string) => demo.getByRole("button", { name, exact: true }).click();
  const progress = demo.getByTestId("chain-progress");
  const arri = page.getByTestId("arri-work");

  // A slow machine shows the button before it listens.
  await expect(async () => {
    if ((await progress.count()) === 0) await press("Send with a passkey");
    await expect(progress).toHaveAttribute("data-step", "signing", { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await page.waitForTimeout(1_000); // well past the 350 ms delay
  await expect(arri).toHaveCount(0);
  await press("The passkey signs");
  await expect(arri).toBeVisible();
  await expect(page.getByTestId("arri-work-line")).toHaveText("Arri is running with your dollars!");
  await press("The network answers");
  await expect(arri).toHaveCount(0);

  await press("Reset");
  await press("Send with a passkey");
  await press("The passkey signs");
  await expect(arri).toBeVisible();
  await press("The network refuses");
  await expect(progress).toHaveAttribute("data-step", "failed");
  await expect(arri).toHaveCount(0);
});
