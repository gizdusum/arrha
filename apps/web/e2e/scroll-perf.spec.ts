import { expect, test, type Page } from "@playwright/test";

/**
 * Scrolling stays cheap (docs/performance.md). Regression (testers, 20 Dec: the landing
 * stuttered on the way down): the scroll-linked parts wrote custom properties on <html> every
 * frame (the dawn, the circle of the old yellow proof), so each frame restyled the whole page, and it
 * read the layout right after, which forced that restyle in the middle of the frame.
 *
 * Timing on a shared machine and a dev server is noise, so the checks are structural, with two
 * generous timing bounds. Those two gate local runs only: a shared CI runner is several times
 * slower and varies by the minute (22 Dec: 373 ms, then a pass on the retry), so CI reports the
 * values and fails on the structural checks alone.
 * - nothing writes <html>'s style attribute while the page scrolls;
 * - the browser restyles under 2.8 times per frame on average (2.3 after the fix, 3.2 before) (a frame does one, plus the smooth
 *   scroller's read; a forced restyle per subscriber would push this far up);
 * - scripts force almost no style or layout work inside animation frames;
 * - no main-thread task over 400 ms during the scroll (the stutter had them at 150 to 350 ms on
 *   a production build at 4x CPU slowdown; a dev server is slower, so the bound is loose).
 */

test.describe.configure({ mode: "serial" });

const DESKTOP = { width: 1440, height: 900 };

interface Probe {
  htmlStyleWrites: number;
  frames: number;
  long: number[];
  forced: number;
}

async function arm(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __probe: Probe };
    w.__probe = { htmlStyleWrites: 0, frames: 0, long: [], forced: 0 };
    new MutationObserver((list) => {
      w.__probe.htmlStyleWrites += list.length;
    }).observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
    const loop = () => {
      w.__probe.frames++;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    try {
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) w.__probe.long.push(e.duration);
      }).observe({ type: "longtask" });
    } catch {
      // No long task API: the structural checks still run.
    }
    try {
      new PerformanceObserver((l) => {
        for (const e of l.getEntries() as unknown as {
          scripts?: { forcedStyleAndLayoutDuration?: number }[];
        }[])
          for (const s of e.scripts ?? []) w.__probe.forced += s.forcedStyleAndLayoutDuration ?? 0;
      }).observe({ type: "long-animation-frame" });
    } catch {
      // No long animation frame API.
    }
  });
}

test("scrolling the landing top to bottom restyles little and never writes on <html>", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(DESKTOP);
  await page.goto("/");
  await expect(page.getByTestId("story-track")).toBeVisible();
  // Settle: hydration, fonts, the first measure.
  await page.waitForTimeout(1500);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  const metric = async (name: string) =>
    (await cdp.send("Performance.getMetrics")).metrics.find((m) => m.name === name)?.value ?? 0;

  await arm(page);
  const styles0 = await metric("RecalcStyleCount");
  await page.mouse.move(DESKTOP.width / 2, DESKTOP.height / 2);
  const max = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  for (let i = 0; i < 400; i++) {
    await page.mouse.wheel(0, 140);
    await page.waitForTimeout(20);
    if (i % 10 === 0 && (await page.evaluate(() => scrollY)) >= max - 4) break;
  }
  await page.waitForTimeout(500);
  const styles = (await metric("RecalcStyleCount")) - styles0;
  const probe = await page.evaluate(() => (window as unknown as { __probe: Probe }).__probe);

  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(max * 0.9);
  expect(probe.htmlStyleWrites, "style writes on <html> while scrolling").toBe(0);
  expect(probe.frames).toBeGreaterThan(30);
  expect(
    styles / probe.frames,
    `restyles per frame (${String(styles)} in ${String(probe.frames)})`,
  ).toBeLessThan(2.8);
  const longest = Math.max(0, ...probe.long);
  if (process.env.CI) {
    test.info().annotations.push({
      type: "timing (not gated in CI)",
      description: `forced ${probe.forced.toFixed(0)} ms, longest task ${longest.toFixed(0)} ms`,
    });
    return;
  }
  expect(probe.forced, "forced style and layout in animation frames, ms").toBeLessThan(250);
  expect(longest, `long tasks: ${probe.long.map(Math.round).join(", ")}`).toBeLessThan(400);
});
