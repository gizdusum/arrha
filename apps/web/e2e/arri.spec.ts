import { expect, test, type Page } from "@playwright/test";

/** Opens the Arri preview and waits until React has hydrated it (the toggle answers clicks). */
async function openPreview(page: Page) {
  await page.goto("/design-system/arri");
  await expect(page.getByTestId("arri-preview")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".cs-canvas[style*='--held-x']").first()).toBeAttached({
    timeout: 30_000,
  });
}

/** Scrolls the pinned counter track to a share of its length. */
async function scrollTrack(page: Page, p: number) {
  await page.evaluate((share) => {
    const t = document.querySelector<HTMLElement>("[data-testid=counter-track]");
    if (!t) throw new Error("no counter track");
    const top = t.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, top + share * (t.offsetHeight - window.innerHeight));
  }, p);
}

/** Scrolls the landing's story track to a share of its length. */
/** To share `p` of the story. Its last 0.6 screens belong to the night (STORY_TAIL). */
async function scrollStory(page: Page, p: number) {
  await page.evaluate((share) => {
    const t = document.querySelector<HTMLElement>("[data-testid=story-track]");
    if (!t) throw new Error("no story track");
    const top = t.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, top + share * (t.offsetHeight - window.innerHeight * 1.6));
  }, p);
}

test("the preview shows Arri in every state, decorative only", async ({ page }) => {
  await openPreview(page);
  const states = [
    "idle",
    "peek",
    "greeting",
    "sealing",
    "timekeeping",
    "refusing",
    "releasing",
    "dozing",
  ];
  for (const s of states) {
    const svg = page.getByTestId(`arri-state-${s}`).locator("svg.arri");
    await expect(svg).toHaveAttribute("data-arri", s);
    await expect(svg).toHaveAttribute("aria-hidden", "true");
  }
  // 16 px draws the simplified glyph; 400 px the full rig.
  await expect(page.locator("svg.arri[width='16'][data-tiny]")).toHaveCount(1);
  await expect(page.locator("svg.arri[width='400'] .arri-rig")).toHaveCount(1);
});

test("every page mode and landing gesture renders, and close-up framing crops to the phone", async ({
  page,
}) => {
  await openPreview(page);
  const modes = [
    "choosing",
    "explaining",
    "guarding",
    "inspecting",
    "building",
    "stargazing",
    "posing",
    "reading",
    "signing",
    "greeting",
    "lost",
    "hush",
    "waving",
    "pointing",
    "shrugging",
  ];
  for (const m of modes) {
    const svg = page.getByTestId(`arri-mode-${m}`).locator("svg.arri");
    await expect(svg).toHaveAttribute("data-arri", m);
    await expect(svg).toHaveAttribute("aria-hidden", "true");
    await expect(svg).toHaveAttribute("data-framing", "full");
  }
  // Each prop is its own group.
  await expect(page.getByTestId("arri-mode-inspecting").locator(".arri-magnifier")).toHaveCount(1);
  await expect(page.getByTestId("arri-mode-lost").locator(".arri-map")).toHaveCount(1);
  for (const sc of ["choice", "approve", "held", "released"]) {
    const svg = page.getByTestId(`arri-closeup-${sc}`).locator("svg.arri");
    await expect(svg).toHaveAttribute("data-framing", "closeup");
    await expect(svg.locator(`.arri-screen[data-screen=${sc}]`)).toHaveCount(1);
  }
  // Holding the phone: short forearms from the side points, and the eyes follow the step.
  const approve = page.getByTestId("arri-closeup-approve").locator("svg.arri");
  await expect(approve.locator(".arri-hold-r > path")).toHaveCount(2);
  await expect(approve).toHaveAttribute("data-screen", "approve");
  await expect(page.getByTestId("arri-closeup-held").locator("svg.arri")).toHaveAttribute(
    "data-screen",
    "held",
  );
});

test("facing left keeps the approve button's passkey icon before its label", async ({ page }) => {
  await openPreview(page);
  const svg = page.getByTestId("arri-left-explaining").locator("svg.arri");
  await expect(svg).toHaveAttribute("data-facing", "left");
  const passkey = svg.locator(".arri-passkey");
  const icon = await passkey.locator("ellipse[rx='5']").boundingBox();
  const label = await passkey.locator("text").boundingBox();
  if (!icon || !label) throw new Error("no passkey button");
  expect(icon.x + icon.width).toBeLessThan(label.x);
});

test.describe("ring: throw", () => {
  test("the ring swings off the wrist and is gone by the end", async ({ page }) => {
    await openPreview(page);
    const ring = page.getByTestId("arri-throw").locator(".arri-throw");
    await expect(ring).toHaveCount(1);
    await page.getByTestId("arri-throw").scrollIntoViewIfNeeded();
    await expect.poll(() => ring.evaluate((el) => getComputedStyle(el).opacity)).toBe("0");
  });
  test.describe("under reduced motion", () => {
    test.use({ reducedMotion: "reduce" });
    test("the still is the ring already let go", async ({ page }) => {
      await openPreview(page);
      const ring = page.getByTestId("arri-throw").locator(".arri-throw");
      await expect(ring).toHaveCSS("opacity", "0");
    });
  });
});

test("Arri is never angry: no state lowers the inner brow ends into a V", async ({ page }) => {
  await openPreview(page);
  // Every drawn Arri on the preview: states, modes, gestures, close-ups, facing left.
  const tilts = await page.locator("svg.arri .arri-brow").evaluateAll((els) =>
    els.map((el) => ({
      left: el.classList.contains("arri-brow-l"),
      tilt: Number(el.getAttribute("data-tilt")),
    })),
  );
  expect(tilts.length).toBeGreaterThan(40);
  // The viewer's left brow raises its inner end with a negative angle, the right one with a
  // positive angle; the other sign would draw the V of a scowl.
  for (const { left, tilt } of tilts) {
    if (left) expect(tilt).toBeLessThanOrEqual(0);
    else expect(tilt).toBeGreaterThanOrEqual(0);
  }
  // A refusal is sorry, guarding is calm.
  await expect(page.getByTestId("arri-state-refusing").locator(".arri-face")).toHaveAttribute(
    "data-brows",
    "sad",
  );
  await expect(page.getByTestId("arri-state-refusing").locator(".arri-tear")).toHaveCount(1);
  await expect(page.getByTestId("arri-mode-guarding").locator(".arri-face")).toHaveAttribute(
    "data-brows",
    "calm",
  );
});

test("facing left mirrors Arri but never its labels", async ({ page }) => {
  await openPreview(page);
  for (const m of ["inspecting", "guarding", "building"]) {
    const svg = page.getByTestId(`arri-left-${m}`).locator("svg.arri");
    await expect(svg).toHaveAttribute("data-facing", "left");
    // Each label's on-screen matrix (the rig's flip times its own) keeps a positive x scale.
    const flips = await svg
      .locator("text")
      .evaluateAll((els) => els.map((el) => (el as SVGGraphicsElement).getScreenCTM()?.a ?? 0));
    expect(flips.length).toBeGreaterThan(0);
    for (const a of flips) expect(a).toBeGreaterThan(0);
  }
});

test.describe("look: pointer", () => {
  const arri = (page: Page) => page.getByTestId("arri-size-400").locator("svg.arri");
  const lx = (page: Page) =>
    arri(page).evaluate((el: SVGSVGElement) => Number(el.style.getPropertyValue("--lx") || 0));

  test("the eyes follow the mouse, and the brows lift when it comes near", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPreview(page);
    await arri(page).scrollIntoViewIfNeeded();
    await expect(arri(page)).toHaveAttribute("data-look", "pointer");
    const box = await arri(page).boundingBox();
    if (!box) throw new Error("no Arri");
    // Far to the right: the gaze turns right, nothing lifts.
    await page.mouse.move(box.x + box.width * 2.2, box.y + box.height / 2);
    await expect.poll(() => lx(page)).toBeGreaterThan(0.5);
    await expect(arri(page)).not.toHaveAttribute("data-near", /.*/);
    // Close by on the left: the gaze turns left and the brows lift.
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.45);
    await expect.poll(() => lx(page)).toBeLessThan(0);
    await expect(arri(page)).toHaveAttribute("data-near", "");
    // The site's Pause motion: Arri goes back to the drawn pose and stops following.
    await page.evaluate(() => {
      localStorage.setItem("arrha-motion", "paused");
    });
    await page.reload();
    await arri(page).scrollIntoViewIfNeeded();
    await page.mouse.move(box.x + box.width * 2.2, box.y + box.height / 2);
    await page.waitForTimeout(300);
    expect(await lx(page)).toBe(0);
    await page.evaluate(() => {
      localStorage.removeItem("arrha-motion");
    });
  });

  test.describe("under reduced motion", () => {
    test.use({ reducedMotion: "reduce" });
    test("Arri does not follow the pointer", async ({ page }) => {
      await openPreview(page);
      await arri(page).scrollIntoViewIfNeeded();
      const box = await arri(page).boundingBox();
      if (!box) throw new Error("no Arri");
      await page.mouse.move(box.x + box.width * 2, box.y);
      await page.waitForTimeout(300);
      expect(await lx(page)).toBe(0);
    });
  });
});

test.describe("held phone, still poses", () => {
  test.use({ reducedMotion: "reduce" });

  test("Arri looks at the phone to approve, then at the viewer", async ({ page }) => {
    await openPreview(page);
    const gaze = (id: string) => page.getByTestId(id).locator("svg.arri");
    await expect(gaze("arri-closeup-approve")).toHaveAttribute("data-gaze", "down");
    await expect(gaze("arri-closeup-held")).toHaveAttribute("data-gaze", "out");
    await expect(gaze("arri-closeup-released")).toHaveAttribute("data-gaze", "out");
  });
});

test("scrolling plays the four moves in order", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPreview(page);
  // The still panels exist only under reduced motion.
  await expect(page.getByTestId("counter-stills")).toHaveCount(0);
  const stage = page.locator(".cs-stage");
  await scrollTrack(page, 0.02);
  await expect(stage).toHaveAttribute("data-step", "0");
  await expect(page.locator(".cs-stage .cs-booking")).toBeVisible();

  await scrollTrack(page, 0.3);
  await expect(stage).toHaveAttribute("data-step", "2");
  await expect(stage.locator(".cs-caption-line")).toHaveText(/Held, not taken/);
  // One giant word per move, behind the set, for the eye only.
  await expect(stage.locator(".cs-word")).toHaveAttribute("data-word", "held");
  await expect(stage.locator(".cs-ring")).toHaveCSS("opacity", "1", { timeout: 5_000 });

  await scrollTrack(page, 0.47);
  await expect(stage).toHaveAttribute("data-step", "3");
  await expect(stage.locator(".cs-caption-line")).toHaveText(/22 Dec, 11:00/);
  await expect(stage.locator(".cs-word")).toHaveAttribute("data-word", "until");

  await scrollTrack(page, 0.6);
  await expect(stage).toHaveAttribute("data-step", "4");
  await expect(stage.locator("[data-anchor=till]")).toHaveText("140.00");

  await scrollTrack(page, 0.74);
  await expect(stage).toHaveAttribute("data-step", "5");
  await expect(stage.locator(".arri")).toHaveAttribute("data-arri", "refusing");
  await expect(stage.locator(".cs-pill")).toHaveText("61.00 refused");

  await scrollTrack(page, 0.95);
  await expect(stage).toHaveAttribute("data-step", "6");
  await expect(stage.locator(".cs-caption-line")).toHaveText(/yours again/);
  await expect(stage.locator(".cs-word")).toHaveAttribute("data-word", "yours");
  // The money never goes to Arri: the wallet ends at 360 and the hotel's till at 140.
  await expect(stage.locator(".cs-balance .cs-num")).toHaveText("360.00");
});

test("the expiry ending sits behind a toggle", async ({ page }) => {
  await openPreview(page);
  const toggle = page.getByTestId("expiry-toggle");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("#cs-expiry")).toBeHidden();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#cs-expiry")).toContainText("the hold simply ends");
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("the scene becomes four still panels and Arri stands still", async ({ page }) => {
    await openPreview(page);
    await expect(page.getByTestId("counter-track")).toBeHidden();
    const stills = page.getByTestId("counter-stills").locator(".cs-still");
    await expect(stills).toHaveCount(4);
    await expect(stills.first()).toBeVisible();
    for (const [i, step] of ["2", "3", "5", "6"].entries()) {
      await expect(stills.nth(i).locator(".cs-canvas")).toHaveAttribute("data-step", step);
    }
    // No loops anywhere: every Arri has no animation.
    const animated = await page.evaluate(
      () =>
        [...document.querySelectorAll("svg.arri, svg.arri *")].filter(
          (el) => getComputedStyle(el).animationName !== "none",
        ).length,
    );
    expect(animated).toBe(0);
  });

  test("still panels fit a phone without sideways scrolling", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openPreview(page);
    // The page clips sideways overflow (full bleed), so measure the panels themselves.
    const widest = await page.evaluate(() =>
      Math.max(
        ...[...document.querySelectorAll(".cs-still, .cs-still *")].map(
          (el) => el.getBoundingClientRect().right,
        ),
      ),
    );
    expect(widest).toBeLessThanOrEqual(375);
  });
});

test.describe("on the landing", () => {
  test("the glass Arri's face is opaque, so no theme shows through it", async ({ page }) => {
    await page.goto("/privacy");
    for (const size of [720, 1400]) {
      const alphas = await page.evaluate(async (n) => {
        const img = new Image();
        img.src = `/hero/arri-glass-night-${String(n)}.webp`;
        await img.decode();
        const c = document.createElement("canvas");
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const g = c.getContext("2d");
        if (!g) throw new Error("no canvas");
        g.drawImage(img, 0, 0);
        // Both eyes, both brows and the mouth, as shares of the picture.
        return [
          [0.45, 0.485],
          [0.587, 0.46],
          [0.444, 0.4],
          [0.577, 0.367],
          [0.53, 0.513],
        ].map(
          ([x = 0, y = 0]) =>
            g.getImageData(Math.round(x * c.width), Math.round(y * c.height), 1, 1).data[3],
        );
      }, size);
      expect(alphas, `${String(size)} px`).toEqual([255, 255, 255, 255, 255]);
    }
  });

  for (const size of [
    { width: 375, height: 812 },
    { width: 844, height: 390 },
    { width: 1100, height: 720 },
    { width: 1280, height: 720 },
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ]) {
    test(`at ${String(size.width)} px the first screen is the wordmark with the glass Arri`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await page.goto("/");
      const first = page.locator("[data-demo-shot=hero]");
      await expect(first).toHaveClass(/st-stage/);
      await expect(first.locator(".st-wordmark")).toBeInViewport();
      await expect(first.locator(".st-wordmark")).toHaveText("Arrha.");
      // The entrance: the glass Arri, cut by the right edge; the story's small star waits
      // hidden at its place until the glass has glided into it.
      const glass = first.locator("[data-testid=hero-arri] .ha-glass");
      await expect(glass).toBeInViewport();
      await expect(first.getByTestId("hero-arri")).toHaveAttribute("aria-hidden", "true");
      await expect(first.locator(".st-star")).toHaveCSS("visibility", "hidden");
      await expect
        .poll(() =>
          first.evaluate(
            (el) =>
              el
                .getAnimations({ subtree: true })
                .filter(
                  (a) =>
                    (a as CSSAnimation).animationName === "ha-enter" && a.playState === "running",
                ).length,
          ),
        )
        .toBe(0);
      const g = await glass.boundingBox();
      expect((g?.x ?? 0) + (g?.width ?? 0)).toBeGreaterThan(size.width);
      if (size.width < 600) {
        // On a phone it stays above the slogan and the passkey line.
        for (const sel of [".st-slogan", ".st-passkey-line"]) {
          const t = await first.locator(sel).boundingBox();
          expect((g?.y ?? 0) + (g?.height ?? 0), `the glass covers ${sel}`).toBeLessThan(t?.y ?? 0);
        }
      }
      // On a wide window the near arm's tip (0.41 of the glass from its middle) clears the slogan,
      // in this system's font and in the widest ones (Linux; these two have the same widths).
      if (size.width > size.height) {
        for (const wide of [false, true]) {
          const { gap, eye } = await first.evaluate((el, w) => {
            const line = el.querySelector<HTMLElement>(".st-slogan");
            const img = el.querySelector<HTMLElement>(".ha-glass");
            if (!line || !img) throw new Error("no slogan or no glass");
            if (w) line.style.setProperty("font-family", 'Verdana, "DejaVu Sans"', "important");
            const r = img.getBoundingClientRect();
            const middle = (r.left + r.right) / 2;
            const ends = [...line.querySelectorAll("span")].map(
              (x) => x.getBoundingClientRect().right,
            );
            return {
              gap: middle - 0.41 * img.offsetWidth - Math.max(...ends),
              // The far eye's outer edge: the face stays on the screen.
              eye: middle + 0.125 * img.offsetWidth,
            };
          }, wide);
          const at = `${String(size.width)} px${wide ? ", wide font" : ""}`;
          expect(gap, `Arri's arm at ${at}`).toBeGreaterThan(8);
          expect(eye, `Arri's face at ${at}`).toBeLessThan(size.width);
        }
      }
      // No scroll cue: the first screen is the wordmark, the slogan and the passkey line.
      await expect(first.locator(".st-cue")).toHaveCount(0);
      // The core message on the first screen: a passkey, no wallet app.
      await expect(first.locator(".st-passkey-line")).toHaveText("A passkey is all it takes.");
      await expect(first.locator(".st-passkey-line")).toBeInViewport();
      // The calls to action wait below the story.
      const promise = page.locator(".land-final");
      await expect(promise).not.toBeInViewport();
      const box = await promise.boundingBox();
      expect(box?.y ?? 0).toBeGreaterThan(size.height * 5);
      // The h1 is still the first heading, for readers and search.
      const firstHeading = await page.evaluate(
        () => document.querySelector("main h1, main h2, main h3")?.tagName,
      );
      expect(firstHeading).toBe("H1");
      // One wordmark moment: no second, visible hero title after the story.
      await expect(page.locator(".story-title")).toHaveCount(0);
      // Decorative: the stage is hidden from readers; the transcript tells the story.
      await expect(first).toHaveAttribute("aria-hidden", "true");
      await expect(page.getByTestId("story-transcript").locator("li")).toHaveCount(7);
    });
  }

  test("scrolling plays the hold in order, and the money never goes to Arri", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const stage = page.locator("[data-testid=story-track] .st-stage");
    const amount = (name: string) => stage.locator(`[data-amount=${name}]`);
    await expect(page.getByTestId("story-stills")).toBeHidden();

    await scrollStory(page, 0.3);
    await expect(stage).toHaveAttribute("data-beat", "1");
    await expect(stage.locator(".st-arri svg.arri")).toHaveAttribute("data-arri", "shrugging");

    // Authorize 200 of 500: held, still in the wallet.
    await scrollStory(page, 0.69);
    await expect(stage).toHaveAttribute("data-beat", "2");
    await expect(amount("wallet")).toHaveText("500");
    await expect(amount("held")).toHaveText("200");
    await expect(amount("free")).toHaveText("300");

    // Capture 140: only that moves, to the merchant.
    await scrollStory(page, 0.87);
    await expect(stage).toHaveAttribute("data-beat", "3");
    await expect(amount("hotel")).toHaveText("140");
    await expect(amount("wallet")).toHaveText("360");
    await expect(amount("held")).toHaveText("60");

    // The last 60 is free again, and the scene stands finished for the night to open over.
    await scrollStory(page, 1);
    await expect(stage).toHaveAttribute("data-beat", "3");
    await expect(amount("free")).toHaveText("360");
    await expect(amount("held")).toHaveText("0");
    await expect(amount("wallet")).toHaveText("360");
    await expect(amount("hotel")).toHaveText("140");
  });

  for (const size of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    test(`at ${String(size.width)} px the night starts within three screens, after four beats at most`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await page.goto("/");
      const stage = page.locator("[data-testid=story-track] .st-stage");
      await expect(stage).toHaveAttribute("data-play", "on", { timeout: 30_000 });
      const night = await page
        .getByTestId("night-track")
        .evaluate((el) => (el.getBoundingClientRect().top + window.scrollY) / window.innerHeight);
      expect(night, "screens of scroll before the night").toBeLessThanOrEqual(3);
      const beats = new Set<string>();
      for (let p = 0; p <= 1; p += 0.1) {
        await scrollStory(page, p);
        await page.waitForTimeout(150);
        beats.add((await stage.getAttribute("data-beat")) ?? "");
      }
      await expect(stage).toHaveAttribute("data-beat", "3");
      expect(beats.size).toBeLessThanOrEqual(4);
      // No small print over the pictures: the chips are gone for good.
      await expect(page.locator(".story .st-chip")).toHaveCount(0);
    });
  }

  test("the bar is clear over the wordmark and floats once the story starts", async ({ page }) => {
    await page.goto("/");
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-nav", "clear");
    await scrollStory(page, 0.5);
    await expect(html).toHaveAttribute("data-nav", "float");
  });

  test("Arri's loops follow the loops' pause state, and the site's one Pause holds them still", async ({
    page,
  }) => {
    await page.goto("/");
    const arri = page.locator("[data-testid=story-track] .st-arri svg.arri");
    // Arri's loops run on its named parts (a breath, a blink, a wave).
    const loops = (state: AnimationPlayState) =>
      arri.evaluate(
        (el, st) => el.getAnimations({ subtree: true }).filter((a) => a.playState === st).length,
        state,
      );
    await expect.poll(() => loops("running")).toBeGreaterThan(0);
    // The CSS contract the loops read (the beta and the door still drive it with their own
    // control): paused freezes them, stopped drops them.
    await page.evaluate(() => (document.documentElement.dataset.landingMotion = "paused"));
    await expect.poll(() => loops("running")).toBe(0);
    await expect.poll(() => loops("paused")).toBeGreaterThan(0);
    await page.evaluate(() => (document.documentElement.dataset.landingMotion = "stopped"));
    await expect
      .poll(() => arri.evaluate((el) => el.getAnimations({ subtree: true }).length))
      .toBe(0);
    await page.evaluate(() => delete document.documentElement.dataset.landingMotion);
    // The landing has one control, the site's Pause, docked under the bar from the first
    // screen: it holds the loops still too (the stills' Arri runs nothing).
    const toggle = page.getByTestId("motion-switch");
    await expect(toggle).toBeInViewport();
    await expect(page.getByTestId("motion-toggle")).toHaveCount(0);
    await toggle.click();
    await expect(page.locator("html")).toHaveAttribute("data-landing-motion", "stopped");
    const still = page.getByTestId("story-stills").locator("svg.arri").first();
    await expect(still).toBeVisible();
    expect(
      await still.evaluate(
        (el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length,
      ),
    ).toBe(0);
  });

  test("the landing's Pause holds every story loop: paused, stopped after 36 s, and off screen", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const stage = page.locator("[data-testid=story-track] .st-stage");
    await expect(stage).toHaveAttribute("data-play", "on", { timeout: 30_000 });
    // Everything that runs in the stage, its loops and Arri's, pseudo-elements included.
    const running = () =>
      stage.evaluate(
        (el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length,
      );
    // The sky, the passkey scan, the star's bob and the scroll cue loop on the first screen.
    await expect.poll(running).toBeGreaterThan(3);
    await page.evaluate(() => (document.documentElement.dataset.landingMotion = "paused"));
    await expect.poll(running).toBe(0);
    // Stopped holds them too.
    await page.evaluate(() => (document.documentElement.dataset.landingMotion = "stopped"));
    await page.waitForTimeout(300);
    expect(await running()).toBe(0);
    // Running again, then off screen: nothing in the stage runs while nobody can see it.
    await page.evaluate(() => (document.documentElement.dataset.landingMotion = "running"));
    await expect.poll(running).toBeGreaterThan(3);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(stage).toHaveAttribute("data-play", "off");
    await expect.poll(running).toBe(0);
  });

  test("the site's pause shows the story as stills", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("story-track")).toBeVisible();
    await page.evaluate(() => (document.documentElement.dataset.motion = "paused"));
    await expect(page.getByTestId("story-track")).toBeHidden();
    await expect(page.getByTestId("story-stills").locator(".st-still")).toHaveCount(4);
    await expect(page.getByTestId("story-stills")).toBeVisible();
  });
});

test.describe("story v3 on the landing", () => {
  test("the approve beat asks for a passkey, and the transcript says no wallet app", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const stage = page.locator("[data-testid=story-track] .st-stage");
    await expect(stage).toHaveAttribute("data-play", /on|off/, { timeout: 30_000 });
    await scrollStory(page, 0.56);
    await expect(stage).toHaveAttribute("data-beat", "2");
    await expect(stage.locator(".st-approve")).toContainText("200 USDC");
    await expect
      .poll(() => stage.evaluate((el: HTMLElement) => Number(el.style.getPropertyValue("--key"))))
      .toBeGreaterThan(0.5);
    await expect(page.getByTestId("story-transcript")).toContainText("no wallet app to install");
  });

  test("the stage, the wordmark and Arri follow a mouse; the calls to action lean toward it", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const stage = page.locator("[data-testid=story-track] .st-stage");
    await expect(stage).toHaveAttribute("data-play", "on", { timeout: 30_000 });
    const px = () => stage.evaluate((el: HTMLElement) => Number(el.style.getPropertyValue("--px")));
    await page.mouse.move(720, 450);
    await page.mouse.move(1400, 450, { steps: 6 });
    await expect.poll(px).toBeGreaterThan(0.5);
    await page.mouse.move(40, 450, { steps: 6 });
    await expect.poll(px).toBeLessThan(-0.5);
    // Arri's eyes follow the same pointer source.
    await expect(stage.locator("svg.arri")).toHaveAttribute("data-look", "pointer");

    // Below the story, a call to action leans toward a near pointer, and lets go after.
    const cta = page.locator(".land-final .land-cta .btn").first();
    await cta.scrollIntoViewIfNeeded();
    const box = await cta.boundingBox();
    if (!box) throw new Error("no call to action");
    await page.mouse.move(box.x + box.width + 40, box.y + box.height / 2, { steps: 4 });
    await expect(cta).toHaveAttribute("data-near", "");
    await page.mouse.move(box.x + box.width + 400, box.y - 300, { steps: 4 });
    await expect(cta).not.toHaveAttribute("data-near", "");
  });

  for (const size of [
    { width: 1024, height: 768 },
    { width: 1280, height: 800 },
    { width: 1440, height: 900 },
  ]) {
    test(`at ${String(size.width)} px Arri stays whole on screen through the money beats, and the wallet reads 500 or 360`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await page.goto("/");
      const stage = page.locator("[data-testid=story-track] .st-stage");
      await expect(stage).toHaveAttribute("data-play", /on|off/, { timeout: 30_000 });
      const inset = size.width * 0.04;
      for (let p = 0.56; p <= 1; p += 0.04) {
        await scrollStory(page, p);
        await page.waitForTimeout(250);
        // The figure itself (the drawing's parts), not the svg's padded frame.
        const box = await stage.locator(".st-arri .arri-breathe").first().boundingBox();
        expect(box, `Arri at ${p.toFixed(2)}`).not.toBeNull();
        expect(box?.x ?? 0, `left at ${p.toFixed(2)}`).toBeGreaterThanOrEqual(inset);
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(size.width - inset);
        expect(["500", "360"]).toContain(await stage.locator("[data-amount=wallet]").textContent());
      }
    });
  }

  test("a touch screen gets no pointer motion", async ({ browser }) => {
    const ctx = await browser.newContext({
      viewport: { width: 375, height: 812 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await ctx.newPage();
    await page.goto("/");
    const stage = page.locator("[data-testid=story-track] .st-stage");
    await expect(stage).toHaveAttribute("data-play", "on", { timeout: 30_000 });
    await page.touchscreen.tap(300, 400);
    await page.waitForTimeout(300);
    expect(await stage.evaluate((el: HTMLElement) => el.style.getPropertyValue("--px"))).toBe("");
    await ctx.close();
  });

  test("the giant words are decorative", async ({ page }) => {
    await page.goto("/");
    await scrollStory(page, 0.3);
    await expect(page.locator("[data-testid=story-track] .st-stage")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
  });

  test("the close-up steps swap the phone's screen as each step is read", async ({ page }) => {
    // They live on How it works since the landing became short.
    await page.goto("/how-it-works");
    const media = page.locator(".close-steps-sticky");
    for (const [i, screen] of [
      [1, "approve"],
      [2, "held"],
      [3, "released"],
    ] as const) {
      await page.getByTestId(`close-step-${String(i)}`).evaluate((el) => {
        const r = el.getBoundingClientRect();
        const line = window.innerWidth < 720 ? 0.72 : 0.45;
        window.scrollTo(0, r.top + window.scrollY + r.height / 2 - window.innerHeight * line);
      });
      await expect(media).toHaveAttribute("data-screen", screen);
      await expect(page.getByTestId(`close-step-${String(i)}`)).toHaveAttribute("data-active", "");
      await expect(media.locator(`.arri-screen[data-screen=${screen}]`)).toHaveCount(1);
    }
    // The steps are real headings a screen reader reads; the figure is not.
    await expect(page.locator(".close-step h3")).toHaveCount(3);
    await expect(page.locator(".close-steps-media")).toHaveAttribute("aria-hidden", "true");
  });

  test("the moment panel: Safety's rules with Arri guarding", async ({ page }) => {
    await page.goto("/safety");
    const rules = page.locator("#rules .moment");
    await expect(rules.locator(".moment-card h2")).toHaveText(/Checks the contract makes/);
    await expect(rules.locator("svg.arri")).toHaveAttribute("data-arri", "guarding");
    // Full bleed, without a sideways scroll.
    const box = await rules.boundingBox();
    expect(box?.width).toBe(page.viewportSize()?.width);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  });

  test("the footer ends every page with Arri at its far left, waving, and no Hide Arri", async ({
    page,
  }) => {
    for (const path of ["/", "/how-it-works"]) {
      await page.goto(path);
      const slot = page.getByTestId("footer-arri");
      await expect(slot).toHaveAttribute("aria-hidden", "true");
      await expect(slot.locator("svg.arri")).toHaveAttribute("data-arri", "waving");
      // The leftmost thing in the footer's columns, above the name.
      const [a, w] = await Promise.all([
        slot.boundingBox(),
        page.locator("footer .footer-wordmark").boundingBox(),
      ]);
      expect(a && w && a.x <= w.x + 8 && a.y + a.height <= w.y + 2).toBe(true);
      await expect(page.getByText("Hide Arri")).toHaveCount(0);
      await expect(page.getByTestId("arri-switch")).toHaveCount(0);
    }
    // The close-up keeps its Arri: there is no switch left to send it away.
    await expect(page.locator(".close-steps svg.arri .arri-rig")).toHaveCount(1);
  });
});

test.describe("scroll system v2, arriving mid-page", () => {
  test("a reload in the middle of the story paints the right beat without a scroll", async ({
    page,
  }) => {
    await page.goto("/");
    await scrollStory(page, 0.86);
    const stage = page.locator("[data-testid=story-track] .st-stage");
    await expect(stage).toHaveAttribute("data-beat", "3");
    await page.reload();
    // The browser restores the scroll; the story must follow before anyone scrolls again.
    await expect(stage).toHaveAttribute("data-beat", "3");
  });
});

test.describe("story v3, with the site's motion paused", () => {
  test("the landing's one Pause holds every scrub as the reduced-motion stills, remembered across pages", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const stage = page.locator("[data-testid=story-track] .st-stage");
    await expect(stage).toHaveAttribute("data-play", /on|off/, { timeout: 30_000 });
    await scrollStory(page, 0.58);
    await expect(stage).toHaveAttribute("data-beat", "2");
    // Paused from the dock, live: the same stills as reduced motion.
    const toggle = page.getByTestId("motion-switch");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("html")).toHaveAttribute("data-motion", "paused");
    await expect(page.getByTestId("story-track")).toBeHidden();
    await expect(page.getByTestId("story-stills").locator(".st-still")).toHaveCount(4);
    // Scrolling to the end moves nothing back into the scrub.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
    );
    await expect(page.getByTestId("story-track")).toBeHidden();
    // Remembered on the next page, and back.
    await page.goto("/how-it-works");
    await expect(page.getByTestId("motion-switch")).toHaveAttribute("aria-pressed", "true");
    await page.goto("/");
    await expect(page.getByTestId("story-track")).toBeHidden();

    // Resumed: the story follows the scroll again.
    await page.getByTestId("motion-switch").click();
    await expect(page.locator("html")).not.toHaveAttribute("data-motion", "paused");
    await expect(page.getByTestId("story-track")).toBeVisible();
    // Lenis restarts with the resume and may put back a scroll made in that same moment.
    await expect(async () => {
      await scrollStory(page, 0.86);
      await expect(stage).toHaveAttribute("data-beat", "3", { timeout: 1500 });
    }).toPass();
  });
});

test.describe("story v3, under reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("the story is four stills with one line each, and nothing moves", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("story-track")).toBeHidden();
    const stills = page.getByTestId("story-stills").locator(".st-still");
    await expect(stills).toHaveCount(4);
    await expect(stills.first()).toBeVisible();
    await expect(stills.nth(2).locator(".st-still-line")).toHaveText(
      /Approve a limit once, with Face ID/,
    );
    await expect(stills.nth(3).locator(".st-still-line")).toHaveText(
      "At the end, the merchant takes only the real amount.",
    );
    await expect(stills.nth(3).locator("[data-amount=hotel]")).toHaveText("140");
    await expect(stills.nth(3).locator("[data-amount=free]")).toHaveText("360");
    // The problem is a bill nobody knows yet.
    await expect(stills.nth(1).locator(".st-bill")).toContainText("? USDC");
    const animated = await page.evaluate(
      () =>
        [...document.querySelectorAll(".st-stills svg.arri, .st-stills svg.arri *")].filter(
          (el) => getComputedStyle(el).animationName !== "none",
        ).length,
    );
    expect(animated).toBe(0);
  });

  test("the stills fit a phone without sideways scrolling", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/");
    const widest = await page.evaluate(() =>
      Math.max(
        ...[...document.querySelectorAll(".st-still-frame")].map(
          (el) => el.getBoundingClientRect().right,
        ),
      ),
    );
    expect(widest).toBeLessThanOrEqual(375);
  });
});

test.describe("on the landing, without scripts", () => {
  test.use({ javaScriptEnabled: false });

  test("the story is stills, not a long empty scroll", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("story-track")).toBeHidden();
    const stills = page.getByTestId("story-stills");
    await expect(stills).toBeVisible();
    await expect(stills.locator(".st-wordmark").first()).toHaveText("Arrha.");
  });
});

// Android QA round 2, 22 Dec: the drawing's own words ("hold(200)" on Arri's laptop, "204" on the
// key tag, the phone props' labels) are decoration. No screen reader may read them.
for (const path of ["/design-system/arri", "/design-system", "/"]) {
  test(`decorative Arri text is hidden from screen readers on ${path}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator("svg.arri").first()).toBeAttached({ timeout: 30_000 });
    const loose = await page.evaluate(() =>
      [...document.querySelectorAll("svg text")]
        .filter((t) => !t.closest('[aria-hidden="true"]'))
        .map((t) => t.textContent),
    );
    expect(loose).toEqual([]);
    const arri = page.locator("svg.arri");
    const n = await arri.count();
    for (let i = 0; i < n; i++) await expect(arri.nth(i)).toHaveAttribute("aria-hidden", "true");
    expect(await page.locator("body").ariaSnapshot()).not.toContain("hold(200)");
  });
}
