import type { Page } from "@playwright/test";

/** Waits until React listens on this element: a click before that reaches nothing. */
export async function hydrated(page: Page, testId: string) {
  await page.waitForFunction((id) => {
    const el = document.querySelector(`[data-testid="${id}"]`);
    return el !== null && Object.keys(el).some((k) => k.startsWith("__reactProps"));
  }, testId);
}
