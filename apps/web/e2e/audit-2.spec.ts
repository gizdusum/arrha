import { expect, test } from "@playwright/test";

/** The P1 findings of the second design audit that this spec guards: A2-01, A2-03, A2-10. */

const PHONE = { width: 375, height: 812 };

for (const path of ["/", "/app", "/merchant", "/wallet"]) {
  test(`A2-01: the bar's links have a name on a phone (${path})`, async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto(path);
    if (path === "/") {
      // Outside: one way in (the gate is off here, so it opens the app).
      const nav = page.getByRole("navigation", { name: "Beta" });
      await expect(nav.getByRole("link", { name: "Open the app", exact: true })).toBeVisible();
    } else {
      // Inside: on a phone the app's sections sit in the "More" menu (beta UX phase 2).
      await page.getByTestId("app-more").click();
      const nav = page.getByRole("dialog", { name: "More" }).getByRole("navigation", {
        name: "Beta app",
      });
      await expect(nav.getByRole("link", { name: "Overview", exact: true })).toBeVisible();
      await expect(nav.getByRole("link", { name: "Front desk", exact: true })).toBeVisible();
      await expect(nav.getByRole("link", { name: "Guest wallet", exact: true })).toBeVisible();
    }
    // Every link in the bar has a non-empty accessible name.
    for (const link of await page.locator(".topbar a").all()) {
      const name = await link.evaluate((el) =>
        (el.getAttribute("aria-label") ?? (el as HTMLElement).innerText).trim(),
      );
      expect(name.length).toBeGreaterThan(0);
    }
  });
}

test("A2-04: the testnet badge keeps its word on a phone", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto("/");
  await expect(page.locator(".topbar .badge-net")).toHaveText("Testnet");
  await expect(page.locator(".topbar .badge-net")).toBeVisible();
});

test("A2-03: an unknown path gets the branded 404 on the dark page", async ({ page }) => {
  const res = await page.goto("/nope");
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This page does not exist.");
  await expect(page.getByTestId("not-found")).toBeVisible();
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(10, 10, 10)");
  await expect(page.locator(".footer")).toHaveCSS("color", "rgb(163, 163, 163)");
  await expect(page.getByRole("link", { name: "Open the app" }).last()).toBeVisible();
  await expect(page.getByRole("link", { name: "Open the guest wallet" })).toBeVisible();
  await page.getByRole("link", { name: "Back to the home page" }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("A2-10: the two ways in close the opening's story, after the wordmark", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto("/");
  // The first screen is the wordmark (story v3); the promise follows the story.
  await expect(page.getByTestId("story-track").locator(".st-wordmark")).toBeInViewport();
  const hero = page.locator(".land-final");
  const links = ["Open the app", "Open the guest wallet"].map((name) =>
    hero.getByRole("link", { name }),
  );
  for (const link of links) await expect(link).not.toBeInViewport();
  for (const link of links) {
    await link.scrollIntoViewIfNeeded();
    await expect(link).toBeInViewport({ ratio: 1 });
  }
});

test("A2-13: the beta section near the end is the application to a closed beta", async ({
  page,
}) => {
  await page.goto("/");
  const beta = page.getByRole("region", { name: "Apply for the beta." });
  await expect(beta).toContainText("only people with a beta code can use it");
  await expect(beta.getByRole("button", { name: "Request a beta code" })).toBeVisible();
  await expect(beta.getByRole("textbox", { name: "Beta code" })).toBeVisible();
});

test("A2-17: the landing never says the rest is released automatically", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("main")).not.toContainText(/released automatically/i);
});

test.describe("in a pinned zone", () => {
  test.use({ timezoneId: "Asia/Kolkata" });
  test("A2-14: the hold stage shows the wallet's real approval sheet, inert", async ({ page }) => {
    await page.goto("/how-it-works");
    const stage = page.getByTestId("hold-stage");
    await stage.getByRole("button", { name: /^Request/ }).click();
    await expect(stage).toHaveAttribute("data-step", "0");
    const sheet = stage.locator(".stage-phone .sheet");
    await expect(sheet.locator(".sheet-amount")).toContainText("$200");
    // The deadline carries its offset (G-07), never an ambiguous name such as IST.
    await expect(sheet.locator(".sheet-terms").first()).toContainText(/11:00 GMT\+5:30/);
    await expect(stage.locator(".stage-devices")).toHaveAttribute("inert", "");
  });
});
