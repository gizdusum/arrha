import type { Page } from "@playwright/test";

/** Holds back the page's scripts, as a slow connection would. Call the result to let them in. */
export async function holdScripts(page: Page): Promise<() => void> {
  const gate: { open?: () => void } = {};
  const opened = new Promise<void>((resolve) => {
    gate.open = resolve;
  });
  await page.route(/\/_next\/static\/.*\.js/, async (route) => {
    await opened;
    await route.continue();
  });
  return () => gate.open?.();
}
