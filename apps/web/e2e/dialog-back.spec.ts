import { devices, expect, test, type Page } from "@playwright/test";
import { hydrated } from "./helpers/hydrated";
import { holdScripts } from "./helpers/slow-scripts";

/**
 * A step in the browser's history lands later than the call that asks for it
 * (docs/sealed-fixes.md, 24 Dec 2026). A dialog opened in between must stay open and still have
 * its own entry, so that back closes it and not the page.
 */
test.use({
  viewport: { width: 402, height: 740 },
  userAgent: devices["Pixel 7"].userAgent,
  hasTouch: true,
  isMobile: true,
});

const openDialogs = (page: Page) => page.locator("dialog[open]");
const onDialogEntry = (page: Page) =>
  page.evaluate(() => JSON.stringify(history.state).includes("arrhaDialog"));

/** Opens a dialog, closes it as its own buttons do, and opens the next one `gap` later. */
async function closeThenOpen(
  page: Page,
  first: string,
  second: string,
  gap: "same tick" | "before the step lands" | number,
) {
  await page.evaluate(
    async ([a, b, wait]) => {
      const rest = (ms: number) => new Promise((r) => setTimeout(r, ms));
      const press = (what: string) => {
        const buttons = [...document.querySelectorAll("button")];
        buttons.find((el) => el.dataset.testid === what || el.textContent.trim() === what)?.click();
      };
      press(a);
      await rest(300);
      const dialog = document.querySelector<HTMLDialogElement>("dialog[open]");
      if (!dialog) throw new Error(`${a} opened nothing`);
      if (dialog.dispatchEvent(new Event("cancel", { cancelable: true }))) dialog.close();
      if (wait !== "same tick") {
        // Closed for certain, and the observers of that have run: the step back is asked for.
        while (dialog.open) await Promise.resolve();
        await Promise.resolve();
        if (typeof wait === "number") await rest(wait);
      }
      press(b);
    },
    [first, second, gap] as const,
  );
}

const GAPS = ["same tick", "before the step lands", 0, 10, 50] as const;

test("the menu closed and opened again at once stays open, and back closes it", async ({
  page,
}) => {
  await page.goto("/safety");
  await page.goto("/how-it-works");
  await hydrated(page, "menu-button");
  for (const gap of GAPS) {
    await test.step(`gap: ${String(gap)}`, async () => {
      await closeThenOpen(page, "menu-button", "menu-button", gap);
      await expect.poll(() => onDialogEntry(page)).toBe(true);
      await page.waitForTimeout(150);
      await expect(openDialogs(page)).toHaveCount(1);
      await page.goBack();
      await expect(openDialogs(page)).toHaveCount(0);
      await expect(page).toHaveURL(/\/how-it-works$/);
      await expect.poll(() => onDialogEntry(page)).toBe(false);
    });
  }
  await page.goBack();
  await expect(page).toHaveURL(/\/safety$/);
});

test("one dialog closed as another opens: the second stays, and back closes it", async ({
  page,
}) => {
  await page.goto("/merchant");
  await page.getByLabel("Amount ($, test USDC)", { exact: true }).fill("20");
  await page.getByRole("button", { name: "Create hold request", exact: true }).click();
  await expect(page.getByTestId("share-link")).toHaveValue(/\/wallet\?hold=/);
  await page.goto(await page.getByTestId("share-link").inputValue());
  await page.getByRole("button", { name: /demo wallet/ }).click();
  await expect(page.getByTestId("wallet-request")).toBeVisible();
  const at = page.url();
  const sheet = "Review and approve";
  for (const [first, second] of [
    ["app-more", sheet],
    [sheet, "app-more"],
    [sheet, sheet],
  ] as const) {
    for (const gap of GAPS) {
      await test.step(`${first}, then ${second}, gap: ${String(gap)}`, async () => {
        await closeThenOpen(page, first, second, gap);
        await expect.poll(() => onDialogEntry(page)).toBe(true);
        await page.waitForTimeout(150);
        await expect(openDialogs(page)).toHaveCount(1);
        await page.goBack();
        await expect(openDialogs(page)).toHaveCount(0);
        await expect.poll(() => onDialogEntry(page)).toBe(false);
        expect(page.url()).toBe(at);
      });
    }
  }
});

test("a menu opened before the page's first effects is not shut by them", async ({ page }) => {
  await page.addInitScript(() => {
    // An early tap: the sheet opens as soon as it is on the page.
    const watch = new MutationObserver(() => {
      const menu = document.querySelector<HTMLDialogElement>("dialog.menu-sheet");
      if (!menu) return;
      watch.disconnect();
      menu.showModal();
    });
    watch.observe(document, { childList: true, subtree: true });
  });
  await page.goto("/how-it-works");
  await hydrated(page, "menu-button");
  await expect.poll(() => onDialogEntry(page)).toBe(true);
  await page.waitForTimeout(300);
  await expect(page.getByTestId("menu-sheet")).toBeVisible();
  // Its entry carries the router's own state, or Next would reload the page on it.
  expect(await page.evaluate(() => JSON.stringify(history.state))).toContain("__NA");
  await page.goBack();
  await expect(page.getByTestId("menu-sheet")).toBeHidden();
  await expect(page).toHaveURL(/\/how-it-works$/);
});

test("the menu works before the page's scripts arrive, and stays open when they do", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto("/safety");
  const letIn = await holdScripts(page);
  await page.goto("/how-it-works", { waitUntil: "commit" });
  const menu = page.getByTestId("menu-sheet");
  const quick = { timeout: 2_000 };
  await page.getByTestId("menu-button").click();
  await expect(menu).toBeVisible(quick);
  await menu.getByRole("button", { name: "Close", exact: true }).click();
  await expect(menu).toBeHidden(quick);
  await page.getByTestId("menu-button").click();
  await expect(menu).toBeVisible(quick);
  letIn();
  await hydrated(page, "menu-button");
  // From here on it is the dialog it always was: one entry of its own, and back closes it.
  await expect.poll(() => onDialogEntry(page)).toBe(true);
  await expect(menu).toBeVisible();
  await page.goBack();
  await expect(menu).toBeHidden();
  await expect(page).toHaveURL(/\/how-it-works$/);
  await page.getByTestId("menu-button").click();
  await expect(menu).toBeVisible();
  await menu.getByRole("button", { name: "Close", exact: true }).click();
  await expect(menu).toBeHidden();
  await expect.poll(() => onDialogEntry(page)).toBe(false);
  expect(errors).toEqual([]);
});

test("a dialog closed while it waits leaves nothing in the history", async ({ page }) => {
  await page.goto("/safety");
  await page.goto("/how-it-works");
  await hydrated(page, "menu-button");
  await closeThenOpen(page, "menu-button", "menu-button", "before the step lands");
  await page.evaluate(async () => {
    await Promise.resolve();
    document.querySelector<HTMLDialogElement>("dialog[open]")?.close();
  });
  await page.waitForTimeout(300);
  expect(await onDialogEntry(page)).toBe(false);
  await page.goBack();
  await expect(page).toHaveURL(/\/safety$/);
});

test("a step that never lands: the next tap gives the waiting dialog its entry", async ({
  page,
}) => {
  await page.goto("/how-it-works");
  await hydrated(page, "menu-button");
  await page.evaluate(() => {
    const back = history.back.bind(history);
    history.back = () => {
      history.back = back;
    };
  });
  await closeThenOpen(page, "menu-button", "menu-button", 50);
  await expect(page.getByTestId("menu-sheet")).toBeVisible();
  await page.locator("#menu-title").click();
  await page.goBack();
  await expect(page.getByTestId("menu-sheet")).toBeHidden();
  await expect(page).toHaveURL(/\/how-it-works$/);
});

test("a reload with the menu open: it opens and closes as before, and back leaves the page", async ({
  page,
}) => {
  await page.goto("/safety");
  await page.goto("/how-it-works");
  await hydrated(page, "menu-button");
  await page.getByTestId("menu-button").click();
  await expect.poll(() => onDialogEntry(page)).toBe(true);
  await page.reload();
  await hydrated(page, "menu-button");
  await expect(page.getByTestId("menu-sheet")).toBeHidden();
  await page.getByTestId("menu-button").click();
  await expect(page.getByTestId("menu-sheet")).toBeVisible();
  await page.getByTestId("menu-sheet").getByRole("button", { name: "Close" }).click();
  await expect.poll(() => onDialogEntry(page)).toBe(false);
  await page.goBack();
  await expect(page).toHaveURL(/\/safety$/);
});
