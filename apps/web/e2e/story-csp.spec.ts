import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

/**
 * The landing story under the site's real Content-Security-Policy (deploy/app/nginx-arrha-app
 * .conf). `style-src 'self'` refuses style attributes in the HTML, and the story once drew its
 * frames through them: on staging every beat's line and every giant word showed at once over the
 * first screen (owner report, 19 Dec). These tests check that the story renders no style
 * attribute, and serve the landing as the policy leaves it to check, in every motion state, that
 * each stage shows at most one line and one giant word.
 */

const CONF = new URL("../../../deploy/app/nginx-arrha-app.conf", import.meta.url);
const POLICY = /add_header Content-Security-Policy "([^"]+)"/.exec(readFileSync(CONF, "utf8"))?.[1];

/**
 * Serves the landing as the policy leaves it: `style-src 'self'` refuses every style attribute
 * in the HTML, so they are taken out before the page parses. (The e2e servers run `next dev`,
 * whose own inline styles the real header would also refuse, so the header itself is not sent.)
 */
async function withPolicy(page: Page) {
  expect(POLICY).toContain("style-src 'self'");
  await page.route(
    (url) => url.pathname === "/",
    async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace(/\sstyle="[^"]*"/g, "");
      await route.fulfill({ response, body });
    },
  );
}

// A document served by page.route counts as outside the local network, and Chrome's Local
// Network Access checks would then block its scripts from localhost.
test.use({
  launchOptions: {
    args: ["--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests"],
  },
});

/** For every stage on screen: how many lines and giant words are visible. */
function visibleBeats(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".st-stage")]
      .filter((st) => st.getClientRects().length > 0)
      .map((st) => {
        const shown = (sel: string) =>
          [...st.querySelectorAll<HTMLElement>(sel)].filter(
            (el) => Number(getComputedStyle(el).opacity) > 0.05,
          ).length;
        return { lines: shown(".st-line"), words: shown(".st-word") };
      }),
  );
}

async function expectOneBeatAtMost(page: Page) {
  const stages = await visibleBeats(page);
  expect(stages.length).toBeGreaterThan(0);
  for (const s of stages) {
    expect(s.lines, JSON.stringify(stages)).toBeLessThanOrEqual(1);
    expect(s.words, JSON.stringify(stages)).toBeLessThanOrEqual(1);
  }
}

for (const size of [
  { width: 1440, height: 900 },
  { width: 2000, height: 1050 },
]) {
  test(`at ${String(size.width)} px, under the site's CSP, one beat at a time: running, paused, stopped, replayed`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await withPolicy(page);
    await page.goto("/");
    const stage = page.locator("[data-testid=story-track] .st-stage");
    await expect(stage).toHaveAttribute("data-play", "on", { timeout: 30_000 });
    // The first screen: the wordmark, and no line or giant word at all.
    await expect.poll(() => visibleBeats(page)).toEqual([{ lines: 0, words: 0 }]);

    const toggle = page.getByTestId("motion-toggle");
    await toggle.click();
    await expect(page.locator("html")).toHaveAttribute("data-landing-motion", "paused");
    await expectOneBeatAtMost(page);
    // Stopped, as after the control's 36 s, then replayed.
    await page.evaluate(() => (document.documentElement.dataset.landingMotion = "stopped"));
    await expectOneBeatAtMost(page);
    await page.evaluate(() => (document.documentElement.dataset.landingMotion = "running"));
    await expectOneBeatAtMost(page);

    // Through the story: one beat at a time, with the right one showing.
    const track = page.getByTestId("story-track");
    for (const [share, beat] of [
      [0.3, 2],
      [0.47, 3],
      [0.62, 4],
      [0.77, 5],
    ] as const) {
      await track.evaluate((el: HTMLElement, f) => {
        const top = el.getBoundingClientRect().top + window.scrollY;
        window.scrollTo(0, top + f * (el.offsetHeight - window.innerHeight));
      }, share);
      await expect(stage).toHaveAttribute("data-beat", String(beat));
      await expect.poll(() => visibleBeats(page)).toEqual([{ lines: 1, words: 1 }]);
    }
  });
}

test("the story renders no style attribute, so the site's CSP has nothing to refuse", async ({
  request,
}) => {
  const html = await (await request.get("/")).text();
  const story = /<section[^>]*data-testid="story"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
  expect(story.length).toBeGreaterThan(1000);
  expect(story.match(/\sstyle="[^"]*"/g) ?? []).toEqual([]);
});

test("under the site's CSP, with the site's motion paused, every still shows its own beat only", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await withPolicy(page);
  await page.goto("/");
  await expect(page.locator("[data-testid=story-track] .st-stage")).toHaveAttribute(
    "data-play",
    /on|off/,
    { timeout: 30_000 },
  );
  await page.evaluate(() => (document.documentElement.dataset.motion = "paused"));
  await expect(page.getByTestId("story-stills")).toBeVisible();
  await expectOneBeatAtMost(page);
});

test.describe("under reduced motion", () => {
  test.use({ reducedMotion: "reduce" });
  test("under the site's CSP every still shows its own beat only", async ({ page }) => {
    await withPolicy(page);
    await page.goto("/");
    await expect(page.getByTestId("story-stills")).toBeVisible();
    await expectOneBeatAtMost(page);
  });
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });
  test("under the site's CSP every still shows its own beat only", async ({ page }) => {
    await withPolicy(page);
    await page.goto("/");
    await expect(page.getByTestId("story-stills")).toBeVisible();
    await expectOneBeatAtMost(page);
  });
});
