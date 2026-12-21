import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Beta UX phase 2: a request card first, "Review and approve" opens the approval sheet, and the
 * sheet holds the one approve button. Returns the sheet.
 */
export async function openApprovalSheet(guest: Page) {
  await guest
    .getByTestId("wallet-request")
    .first()
    .getByRole("button", { name: "Review and approve", exact: true })
    .click();
  const sheet = guest.getByTestId("approval-sheet");
  await expect(sheet).toBeVisible();
  await settled(sheet);
  return sheet;
}

/** Opens the sheet and approves with the demo wallet ("Approve hold"). */
export async function approveHold(guest: Page, name: string | RegExp = "Approve hold") {
  const sheet = await openApprovalSheet(guest);
  await sheet.getByRole("button", { name, exact: typeof name === "string" }).click();
  return sheet;
}

/** Waits for a sheet's slide-in to finish, so its box is where it rests. */
export async function settled(l: Locator) {
  await l.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
}

/**
 * Waits for the page's one-off animations (Arri's entrance, a sheet's slide) to finish, so a
 * screenshot shows the screen as it rests. Looping ones (a shimmer, Arri breathing) are skipped.
 */
export async function pageSettled(page: Page) {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
}
