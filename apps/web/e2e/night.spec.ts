import { expect, test, type Page } from "@playwright/test";

/**
 * One night with Arri (components/landing/night): five full-screen scenes from a promise at dusk to the
 * final amount at sunrise. The scroll tells it both ways, the figures end on the true numbers, 201 is always
 * refused, and the same five scenes stand still, complete and readable without motion or scripts.
 */
const FEED = {
  ok: true,
  latestLedger: 100,
  fromLedger: 1,
  fetchedAt: "2026-12-23T00:00:00Z",
  items: [
    {
      kind: "hold",
      account: "CA",
      merchant: "GA",
      ruleId: 1,
      amount: "2000000000",
      validUntil: 200,
      ledger: 99,
      at: "2026-12-22T20:00:00Z",
      txHash: "ab".repeat(32),
      id: "1",
    },
  ],
};
const chain = (page: Page, body: unknown = FEED) =>
  page.route("**/api/chain/ledger", (r) => r.fulfill({ json: body }));

/** Put the scroll where scene `i` is read (night-model.ts, readAt; `extra` moves on in it). */
async function read(page: Page, i: number, extra = 0) {
  await page.evaluate(
    ([k, e]) => {
      const t = document.querySelector<HTMLElement>("[data-testid=night-track]");
      if (!t) throw new Error("no night");
      const vh = innerHeight;
      const top = t.getBoundingClientRect().top + scrollY + vh * 0.6;
      const p = ((k ?? 0) + 0.5) / 5 + (e ?? 0);
      window.scrollTo(0, top + p * (t.offsetHeight - vh * 2.4));
    },
    [i, extra],
  );
  await expect(page.locator(".nt-stage")).toHaveAttribute("data-scene", String(i));
}
/** Waits until the page has stood still, its smooth glide over, for 20 painted frames. */
const still = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) => {
        let last = scrollY;
        let same = 0;
        const tick = () => {
          const gliding = document.documentElement.classList.contains("lenis-smooth");
          same = scrollY === last && !gliding ? same + 1 : 0;
          last = scrollY;
          if (same >= 20) done();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );
const words = (page: Page, i: number) => page.locator(".nt-copy").nth(i);

test.describe("one night with Arri", () => {
  test("five scenes, one at a time, on and back, from check-in to checkout", async ({ page }) => {
    await chain(page);
    await page.goto("/");
    const time = page.locator(".nt-time");
    for (const [i, at] of [
      [0, "19:40"],
      [1, "19:52"],
      [2, "02:10"],
      [3, "03:58"],
      [4, "08:30"],
      [2, "02:10"],
    ] as const) {
      await read(page, i);
      await expect(words(page, i)).toHaveCSS("opacity", "1");
      await expect(time).toHaveText(at);
      for (let k = 0; k < 5; k++)
        if (k !== i) await expect(words(page, k)).toHaveCSS("opacity", "0");
    }
  });

  test("the figures end on the true numbers: 200 held, 201 refused, 140 charged, 60 free", async ({
    page,
  }) => {
    await chain(page);
    await page.goto("/");
    await read(page, 1, 0.03);
    await expect(page.locator("[data-n=limit]")).toHaveText("200");
    await read(page, 2, -0.02);
    await expect(page.locator("[data-n=guard]")).toHaveText("201");
    await read(page, 2, 0.03);
    await expect(page.locator("[data-n=guard]")).toHaveText("200");
    await expect(page.locator(".nt-refused")).toHaveCSS("opacity", "1");
    await read(page, 4, 0.05);
    await expect(page.locator("[data-n=used]")).toHaveText("140");
    await expect(page.locator("[data-n=free]")).toHaveText("60");
  });

  test("the record is the newest real hold, and an unanswered chain leaves no empty box", async ({
    page,
  }) => {
    await chain(page);
    await page.goto("/");
    await read(page, 3);
    const record = page.getByTestId("night-record").getByRole("link");
    await expect(record).toContainText("200.00 test USDC");
    await expect(record).toHaveAttribute("href", /stellar\.expert\/explorer\/testnet\/tx\/abab/);
    await page.unrouteAll();
    await chain(page, { ok: false, reason: "timeout", fetchedAt: "" });
    await page.reload();
    await read(page, 3);
    await expect(record).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Open the public ledger" })).toHaveAttribute(
      "href",
      "/ledger",
    );
  });

  test("a link that takes the keyboard focus brings its scene to the screen", async ({ page }) => {
    await chain(page);
    await page.goto("/");
    await page.getByRole("link", { name: "How the contract refuses it" }).focus();
    await expect(page.locator(".nt-stage")).toHaveAttribute("data-scene", "2");
    await expect(words(page, 2)).toHaveCSS("opacity", "1");
  });

  for (const [w, h] of [
    [390, 844],
    [375, 667],
    [412, 915],
    [844, 390],
    [1440, 900],
  ] as const)
    for (const lang of ["en", "tr"])
      test(`every scene's words fit the screen at ${String(w)} x ${String(h)} (${lang})`, async ({
        page,
      }) => {
        await chain(page);
        await page.setViewportSize({ width: w, height: h });
        await page.goto(lang === "tr" ? "/?lang=tr" : "/");
        for (let i = 0; i < 5; i++) {
          await read(page, i, 0.02);
          await expect(words(page, i)).toHaveCSS("opacity", "1");
          // At rest: the words rise the last pixels with the scroll's spring.
          await expect(words(page, i)).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
          await page.waitForTimeout(250);
          await expect(words(page, i)).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
          const box = await words(page, i).evaluate((el) => {
            const kids = [...el.children].filter(
              (k) => k.getClientRects().length > 0 && !k.classList.contains("nt-when"),
            );
            const r = kids.map((k) => k.getBoundingClientRect());
            const bar = document.querySelector(".topbar")?.getBoundingClientRect().bottom ?? 0;
            const dial = document.querySelector(".nt-dial")?.getBoundingClientRect();
            const hit = r.some(
              (k) =>
                dial &&
                k.left < dial.right &&
                k.right > dial.left &&
                k.top < dial.bottom &&
                k.bottom > dial.top,
            );
            return {
              top: Math.min(...r.map((k) => k.top)) - bar,
              bottom: innerHeight - Math.max(...r.map((k) => k.bottom)),
              right: innerWidth - Math.max(...r.map((k) => k.right)),
              hit,
            };
          });
          expect(box.top, `scene ${String(i)} under the bar`).toBeGreaterThanOrEqual(0);
          expect(box.bottom, `scene ${String(i)} bottom`).toBeGreaterThanOrEqual(8);
          expect(box.right, `scene ${String(i)} right`).toBeGreaterThanOrEqual(0);
          expect(box.hit, `scene ${String(i)} over the dial`).toBe(false);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(
          0,
        );
      });

  test("reduced motion and the pause: five still scenes, every figure finished", async ({
    page,
  }) => {
    await chain(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const scenes = page.getByTestId("night-scene");
    await expect(scenes).toHaveCount(5);
    let last = 0;
    for (const s of await scenes.all()) {
      await expect(s.locator(".nt-copy")).toHaveCSS("opacity", "1");
      const y = (await s.boundingBox())?.y ?? 0;
      expect(y).toBeGreaterThan(last - 1);
      last = y;
    }
    await expect(page.locator(".nt-canvas")).toBeHidden();
    await expect(page.locator(".nt-refused")).toHaveCSS("opacity", "1");
    // The pause, in the middle of the night.
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.reload();
    await read(page, 1, -0.05);
    await page.getByRole("button", { name: "Pause motion" }).click();
    await expect(page.locator("[data-n=limit]")).toHaveText("200");
    await expect(page.locator("[data-n=used]")).toHaveText("140");
    await expect(words(page, 4)).toHaveCSS("opacity", "1");
    await expect(page.locator("html")).not.toHaveAttribute("data-night", /.*/);
  });

  // Regression (owner, 23 Dec): a still screen with only the two buttons stood between the story
  // and the night, and read as the end of the page.
  for (const [w, h] of [
    [1440, 900],
    [390, 844],
  ] as const)
    test(`no empty screen before, between or after the scenes at ${String(w)} px`, async ({
      page,
    }) => {
      await chain(page);
      await page.setViewportSize({ width: w, height: h });
      await page.goto("/");
      const at = await page.evaluate(() => {
        const box = (sel: string) => {
          const r = document.querySelector(sel)?.getBoundingClientRect();
          if (!r) throw new Error(`no ${sel}`);
          return { top: r.top + scrollY, bottom: r.bottom + scrollY };
        };
        return { story: box(".st-track"), night: box(".nt-track"), end: box(".land-final") };
      });
      // The site's rise-in never hides or shifts them: it swallowed the ring's first moment.
      for (const sel of [".night", ".land-beta"])
        await expect(page.locator(sel)).not.toHaveClass(/reveal/);
      // The story still stands, finished, while the first ring opens over it...
      expect(at.story.bottom - at.night.top).toBeCloseTo(h * 1.6, -1);
      // ...and the finale fills the screen at the moment the last ring has closed.
      expect(at.end.top).toBeCloseTo(at.night.bottom - h, -1);
      await page.evaluate((y) => window.scrollTo(0, y), at.night.bottom - h);
      await expect(page.locator(".final-slogan")).toBeInViewport({ ratio: 1 });
      await expect(page.locator(".land-final").getByTestId("beta-cta")).toBeInViewport({
        ratio: 1,
      });
      // Nothing of the night lies over the way in.
      await page.locator(".land-final").getByTestId("beta-cta").click();
      await expect(page).not.toHaveURL(/\/$/);
    });

  // Regression (owner, 23 Dec): "a small move of the mouse skips the scene before I can read it".
  test("a hard flick of the wheel has a top speed, and a calm one moves freely", async ({
    page,
  }) => {
    await chain(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await expect(page.locator("html")).toHaveClass(/lenis/);
    const stage = page.locator(".nt-stage");
    await read(page, 1);
    await expect(stage).toHaveAttribute("data-scene", "1");
    await page.mouse.move(700, 450);
    const y = () => page.evaluate(() => scrollY);
    const from = await y();
    const t0 = Date.now();
    // About 7,000 px of wheel within half a second: a hard flick with its inertia.
    for (let i = 0; i < 30; i++) {
      await page.mouse.wheel(0, 240);
      await page.waitForTimeout(16);
    }
    // By the clock, not a fixed distance: a busy machine spreads the same ticks over more time.
    const seconds = (Date.now() - t0) / 1000;
    const went = (await y()) - from;
    expect(went).toBeGreaterThan(200);
    expect(went).toBeLessThan(900 * (0.5 + 2.6 * seconds));
    // A single calm tick arrives whole. Back in a scene first: on a slow machine the flick above
    // lasts long enough to reach the end of the page, where no tick can move anything.
    // The page must stand still before each step, or the glide overrides the jump.
    await still(page);
    await read(page, 1);
    await still(page);
    const calm = await y();
    await page.mouse.wheel(0, 120);
    await expect.poll(async () => Math.abs((await y()) - calm - 120)).toBeLessThanOrEqual(2);
  });

  // Regression (owner, 23 Dec): the ungated local copy said "this version is open to everyone",
  // and the headings stood left of the box.
  test("the beta section is an application on an ungated copy too, under centred headings", async ({
    page,
  }) => {
    await chain(page);
    await page.route("**/api/beta/status", (r) => r.fulfill({ json: { gate: false } }));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await expect(page.getByTestId("beta-panel")).toHaveAttribute("data-gate", "open");
    await expect(page.getByTestId("beta-open")).toHaveCount(0);
    await expect(page.locator(".land-join")).toContainText("only people with a beta code");
    await expect(page.getByTestId("beta-request").locator("form")).toBeVisible();
    await expect(page.getByTestId("beta-code").getByRole("textbox")).toBeVisible();
    const mids = await page
      .locator(".land-join > *")
      .evaluateAll((els) =>
        els.map((el) => el.getBoundingClientRect()).map((r) => r.left + r.width / 2),
      );
    for (const m of mids) expect(Math.abs(m - (mids[0] ?? 0))).toBeLessThan(2);
  });

  test("the page speaks of any bill known later, and says which use is the working demo", async ({
    page,
  }) => {
    await chain(page);
    await page.goto("/");
    for (const sel of [".st-track", ".night"])
      await expect(page.locator(sel)).not.toContainText(/hotel/i);
    await expect(page.locator(".land-final")).toContainText("The working demo is a hotel stay.");
  });

  test("the yellow flood is gone for good", async ({ page }) => {
    await chain(page);
    await page.goto("/");
    await expect(page.locator(".flood, .proof-seal, #proof .live-contracts")).toHaveCount(0);
  });

  test("the calls to action lean a few pixels toward the pointer, never into each other", async ({
    page,
  }) => {
    await page.goto("/");
    for (const sel of [".land-cta", ".beta-panel"]) {
      const row = page.locator(sel).first();
      await row.scrollIntoViewIfNeeded();
      const btns = row.locator(".btn");
      if ((await btns.count()) < 2) continue;
      const a = await btns.nth(0).boundingBox();
      const b = await btns.nth(1).boundingBox();
      if (!a || !b || Math.abs(a.y - b.y) > 4) continue;
      // The pointer right between them pulls both toward each other.
      await page.mouse.move(a.x + a.width + (b.x - a.x - a.width) / 2, a.y + a.height / 2, {
        steps: 4,
      });
      await page.waitForTimeout(800);
      const gap = await btns.evaluateAll((els) => {
        const [p, q] = els.map((e) => e.getBoundingClientRect());
        return p && q ? q.left - p.right : 99;
      });
      expect(gap, sel).toBeGreaterThan(2);
    }
  });
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });
  test("the night reads as five pictures with their words and links", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(".nt-copy h3")).toHaveCount(5);
    await expect(page.locator(".nt-copy h3").nth(4)).toBeVisible();
    await expect(page.locator("[data-n=used]")).toHaveText("140");
    await expect(page.getByRole("link", { name: "Open the public ledger" })).toBeVisible();
  });
});
