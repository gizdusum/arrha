import { expect, test, type Page } from "@playwright/test";

/** The beta gate as /api/beta/status reports it (`{gate, unlocked}`); 404 is an older build. */
async function gate(page: Page, state: "on" | "off" | "absent" | "unlocked") {
  await page.route("**/api/beta/status", (route) =>
    state === "absent"
      ? route.fulfill({ status: 404, body: "" })
      : route.fulfill({
          json: { gate: state !== "off", unlocked: state === "unlocked" },
        }),
  );
}

/**
 * Waits until React has hydrated the beta code card. Before that, Unlock is disabled (a native
 * submit would leak the code), and a value typed into the field would be reset by hydration.
 */
async function codeCard(page: Page) {
  const unlock = page.getByRole("button", { name: "Unlock", exact: true });
  await expect(unlock).toBeEnabled({ timeout: 30_000 });
  return { field: page.getByRole("textbox", { name: "Beta code" }), unlock };
}

test.describe("beta gate on", () => {
  test.beforeEach(async ({ page }) => {
    await gate(page, "on");
  });

  test("every way in leads to the beta entry", async ({ page }) => {
    await page.goto("/");
    const cta = page.getByTestId("beta-cta");
    await expect(cta).toHaveAttribute("data-gate", "locked");
    await expect(cta).toHaveText("Join the beta");
    // The door (/beta) first; the bar's way in goes there too.
    await expect(cta).toHaveAttribute("href", "/beta");
    await expect(page.getByTestId("site-enter")).toHaveAttribute("href", "/beta");
    await expect(page.getByTestId("secondary-cta")).toHaveAttribute("href", "/how-it-works");
    await expect(page.locator('main a[href="/merchant"], main a[href="/wallet"]')).toHaveCount(0);

    // The landing's own beta section still offers the waitlist and the code.
    await page.goto("/#beta");
    const panel = page.getByTestId("beta-panel");
    await expect(panel).toBeInViewport();
    await expect(panel).toHaveAttribute("data-gate", "locked");
    await expect(panel.getByRole("textbox", { name: "Email" })).toBeVisible();
    await expect(panel.getByRole("link", { name: "privacy notice" })).toHaveAttribute(
      "href",
      "https://arrha.app/privacy/",
    );
    await expect(panel.getByRole("textbox", { name: "Beta code" })).toHaveAttribute(
      "placeholder",
      "ARRHA-XXXXXX",
    );
  });

  test("the request form posts to the waitlist on this origin", async ({ page }) => {
    await page.goto("/#beta");
    const form = page.getByTestId("beta-request").locator("form");
    await expect(form).toHaveAttribute("action", "/api/waitlist");
    await expect(form).toHaveAttribute("method", "post");
    await expect(form.locator('input[name="consent"]')).toHaveAttribute("value", "yes");
  });

  test("asking for access posts the waitlist form and shows its answer", async ({ page }) => {
    const sent: string[] = [];
    await page.route("**/api/waitlist", (route) => {
      sent.push(route.request().postData() ?? "");
      return route.fulfill({ status: 303, headers: { location: "/?joined=1#joined" } });
    });
    await page.goto("/#beta");
    const card = page.getByTestId("beta-request");
    await card.getByRole("textbox", { name: "Email" }).fill("guest@example.com");
    const send = card.getByRole("button", { name: "Request a beta code" });

    // Without consent the browser keeps the form: nothing is sent.
    await send.click();
    expect(sent).toHaveLength(0);

    await card.getByRole("checkbox").check();
    await send.click();
    await expect(page).toHaveURL(/\/\?joined=1#joined$/);
    expect(new URLSearchParams(sent[0])).toEqual(
      new URLSearchParams({ email: "guest@example.com", consent: "yes", website: "" }),
    );
    const note = page.getByTestId("beta-request").locator(".beta-note-ok");
    await expect(note).toBeFocused();
    await expect(note).toContainText("You are on the list");
    await expect(page.getByTestId("beta-request").locator("form")).toHaveCount(0);
  });

  test("a refused waitlist request says why and keeps the form", async ({ page }) => {
    await page.route("**/api/waitlist", (route) =>
      route.fulfill({ status: 303, headers: { location: "/?error=rate#error-rate" } }),
    );
    await page.goto("/#beta");
    const card = page.getByTestId("beta-request");
    await card.getByRole("textbox", { name: "Email" }).fill("guest@example.com");
    await card.getByRole("checkbox").check();
    await card.getByRole("button", { name: "Request a beta code" }).click();
    await expect(page).toHaveURL(/error=rate/);
    await expect(page.getByTestId("beta-request").locator(".beta-note-err")).toBeVisible();
    await expect(page.getByTestId("beta-request").locator("form")).toBeVisible();
  });

  test("on /beta the door asks for the code first and points to the waitlist without one", async ({
    page,
  }) => {
    await page.goto("/beta");
    const door = page.getByTestId("door");
    await expect(door.getByRole("heading", { level: 1 })).toHaveText("Enter the beta.");
    await expect(page.getByRole("button", { name: "Unlock", exact: true })).toHaveClass(
      /btn-primary/,
    );
    await door.getByText("No code yet?").click();
    await expect(page.getByTestId("door-waitlist")).toHaveAttribute("href", "/#beta");
    // Its own frame: neither the site's bar nor the app's shell.
    await expect(page.locator(".door-mast")).toBeVisible();
    await expect(page.locator(".topbar")).toHaveCount(0);
  });

  test("the door's code field is transparent text, not a transparent field", async ({ page }) => {
    // iOS Safari never scrolls a focused field with opacity 0 above the keyboard (22 Dec).
    await page.goto("/beta");
    const look = await page.locator("#door-code").evaluate((el) => {
      let opacity = 1;
      for (let n: Element | null = el; n; n = n.parentElement)
        opacity *= Number(getComputedStyle(n).opacity);
      return { opacity, color: getComputedStyle(el).color };
    });
    expect(look).toEqual({ opacity: 1, color: "rgba(0, 0, 0, 0)" });
  });

  test("a waitlist answer is shown and focused when the page comes back", async ({ page }) => {
    // The waitlist service answers with a redirect to the landing (apps/waitlist).
    await page.goto("/?joined=1#joined");
    await expect(page.getByTestId("beta-request").locator(".beta-note-ok")).toBeFocused();
    await page.goto("/?error=email#error-email");
    await expect(page.getByTestId("beta-request").locator(".beta-note-err")).toBeVisible();
  });

  test("a good code unlocks and opens the beta home", async ({ page }) => {
    let sent: unknown = null;
    await page.route("**/api/beta/unlock", async (route) => {
      sent = route.request().postDataJSON();
      await route.fulfill({ json: { ok: true } });
    });
    await page.goto("/#beta");
    const { field, unlock } = await codeCard(page);
    await field.fill("ARRHA-TEST01");
    await unlock.click();
    await expect(page).toHaveURL(/\/app$/);
    expect(sent).toEqual({ code: "ARRHA-TEST01" });
  });

  test("before hydration the code form cannot be sent and has no field to leak", async ({
    request,
  }) => {
    // The server HTML, as a reader sees it before the scripts run.
    for (const [path, cls, field] of [
      ["/", "beta-form", "beta-code-input"],
      ["/beta", "door-form", 'id="door-code"'],
    ] as const) {
      const html = await (await request.get(path)).text();
      // The landing also has the waitlist form (class beta-form too): take the code one.
      const forms = html.match(new RegExp(`<form class="${cls}"[\\s\\S]*?</form>`, "g")) ?? [];
      const form = forms.find((f) => f.includes(field)) ?? "";
      expect(form, path).toContain(field);
      expect(form, path).not.toMatch(/\sname="/);
      expect(form, path).toMatch(/<button[^>]*type="submit"[^>]*disabled=""/);
    }
  });

  test("a wrong code says so and keeps the reader on the page", async ({ page }) => {
    await page.route("**/api/beta/unlock", (route) =>
      route.fulfill({ status: 401, json: { error: "That code did not work." } }),
    );
    await page.goto("/beta");
    const { field, unlock } = await codeCard(page);
    await field.fill("ARRHA-ZZZZZZ");
    await unlock.click();
    await expect(page.getByTestId("door").getByTestId("action-error")).toContainText(
      "That code did not work",
    );
    await expect(field).toBeFocused();
    await expect(page).toHaveURL(/\/beta$/);
  });

  test("the code field takes a pasted line, upper-cases it and checks its shape", async ({
    page,
  }) => {
    let calls = 0;
    await page.route("**/api/beta/unlock", (route) => {
      calls += 1;
      return route.fulfill({ status: 401, json: { error: "That code did not work." } });
    });
    await page.goto("/beta");
    const { field, unlock } = await codeCard(page);
    await expect(field).toHaveAttribute("autocomplete", "off");
    await expect(field).toHaveAttribute("spellcheck", "false");
    await expect(field).toHaveAttribute("inputmode", "text");
    await expect(field).toHaveCSS("font-family", /mono/i);
    await field.fill("Your code: arrha k7m2qx.");
    await expect(field).toHaveValue("ARRHA-K7M2QX");
    await field.fill("arrha-k7");
    await unlock.click();
    const err = page.getByTestId("door").getByTestId("action-error");
    await expect(err).toContainText("Codes look like ARRHA-XXXXXX");
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(field).toBeFocused();
    expect(calls).toBe(0);
    await field.fill("arrha-k7m2qx");
    await expect(err).toBeHidden();
  });

  test("a refused status check is said without marking the field or moving focus", async ({
    page,
  }) => {
    await page.unroute("**/api/beta/status");
    await page.route("**/api/beta/status", (route) => route.fulfill({ status: 403, body: "" }));
    await page.goto("/");
    const card = page.getByTestId("beta-code");
    await expect(card.getByTestId("action-error")).toContainText("Could not check");
    const field = card.getByRole("textbox", { name: "Beta code" });
    await expect(field).toHaveAttribute("aria-invalid", "false");
    await expect(field).not.toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test("the 404 sends its ways in through the beta page", async ({ page }) => {
    await page.goto("/no-such-page");
    await expect(page.getByTestId("beta-cta")).toHaveAttribute("href", "/beta");
    await expect(page.getByTestId("secondary-cta")).toHaveAttribute("href", "/how-it-works");
  });
});

for (const state of ["off", "absent", "unlocked"] as const) {
  test(`beta gate ${state}: the ways in open the app itself`, async ({ page }) => {
    await gate(page, state);
    await page.goto("/");
    const cta = page.getByTestId("beta-cta");
    await expect(cta).toHaveText("Open the app");
    await expect(cta).toHaveAttribute("href", "/app");
    await expect(page.getByTestId("secondary-cta")).toHaveAttribute("href", "/wallet");
    await expect(page.getByTestId("beta-panel")).toHaveAttribute(
      "data-gate",
      state === "unlocked" ? "unlocked" : "open",
    );
  });
}

// The two-device stage moved from the hero to /how-it-works in design v4.
test.describe("the hold stage on /how-it-works", () => {
  test("plays the hotel stay and can be paused, walked and played again", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/how-it-works");
    const stage = page.getByTestId("hold-stage");
    await expect(stage).toHaveAttribute("data-step", "0");
    await expect(stage).toHaveAttribute("data-step", "1", { timeout: 5000 });

    await page.getByRole("button", { name: "Pause the animation" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-landing-motion", "paused");
    await stage.getByRole("button", { name: /^Capture/ }).click();
    await expect(stage).toHaveAttribute("data-step", "2");
    await expect(stage.getByRole("button", { name: /^Capture/ })).toHaveAttribute(
      "aria-current",
      "step",
    );
    await page.waitForTimeout(3500);
    await expect(stage).toHaveAttribute("data-step", "2");

    await page.getByRole("button", { name: "Play the animation" }).click();
    await expect(stage).toHaveAttribute("data-step", "3", { timeout: 5000 });
  });

  test("with reduced motion it rests on the outcome and has nothing to pause", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/how-it-works");
    await expect(page.getByTestId("motion-toggle")).toBeHidden();
    await expect(page.getByTestId("hold-stage")).toHaveAttribute("data-step", "3");
  });

  test("the devices are pictures: inert and out of the accessibility tree", async ({ page }) => {
    await page.goto("/how-it-works");
    const devices = page.locator(".stage-devices");
    await expect(devices).toHaveAttribute("inert", "");
    await expect(devices).toHaveAttribute("aria-hidden", "true");
  });

  test("nothing moves the page while the stage plays (CLS)", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/how-it-works");
    const shift = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let total = 0;
          new PerformanceObserver((list) => {
            for (const e of list.getEntries() as (PerformanceEntry & {
              value: number;
              hadRecentInput: boolean;
            })[])
              if (!e.hadRecentInput) total += e.value;
          }).observe({ type: "layout-shift", buffered: true });
          setTimeout(() => resolve(total), 7000);
        }),
    );
    expect(shift).toBeLessThan(0.05);
  });
});

test("the comparison table names both sides", async ({ page }) => {
  await page.goto("/how-it-works");
  await expect(page.getByRole("columnheader", { name: "Arrha hold" })).toBeVisible();
  await expect(page.getByRole("rowheader", { name: "Where the money sits" })).toBeVisible();
});

test("the page says plainly what it is: testnet, not audited", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("main")).toContainText(
    "Testnet prototype. Built on Stellar. Not audited.",
  );
  // The night says what is true of a hold; the plain limits live on Safety and Known limits.
  await expect(page.locator("#proof")).not.toContainText("Not audited");
  await expect(page.locator("body")).not.toContainText(/\b(earn|yield|interest)\b/i);
});
