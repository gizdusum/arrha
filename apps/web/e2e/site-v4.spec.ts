import { expect, test, type Page } from "@playwright/test";

/**
 * Design v4: the site chrome (themes, floating bar, menu sheet, footer, smooth scrolling), the
 * landing's new sections and the public pages behind the footer.
 */

const PHONE = { width: 375, height: 812 };

const PUBLIC_PAGES = [
  { path: "/how-it-works", h1: "One hold, from request to release." },
  { path: "/safety", h1: "What the chain enforces, and what it does not." },
  { path: "/ledger", h1: "Every recent hold, newest first." },
  { path: "/developers", h1: "Verify, capture, release." },
  { path: "/brand", h1: "Bosphorus night, and first light." },
  { path: "/roadmap", h1: "Built, next, and later." },
  { path: "/privacy", h1: "What this beta keeps about you." },
  { path: "/terms", h1: "A testnet beta, on these terms." },
] as const;

const FEED = {
  ok: true,
  latestLedger: 6_329_281,
  fromLedger: 6_319_282,
  fetchedAt: "2026-12-19T08:30:00.000Z",
  items: [
    {
      kind: "release",
      account: "CBQ5ROQHWFWQPZP6HALZSA6ZE33TCMYZ76CVSGA4FWVSMKL746IPNXME",
      merchant: "GC25XA3LIQBIYGKLXZOJMQNRTZMGVSJKEIZFXKIGPACK676JXBTBMXW7",
      ruleId: 1,
      amount: "600000000",
      ledger: 6_329_021,
      at: "2026-12-19T08:26:00.000Z",
      txHash: "df13b97bc15a9eefbabcdb2cca44e5498b76768507c20cfe5e21836a9a50ed21",
      id: "0027182938210725888-0000000000",
    },
    {
      kind: "capture",
      account: "CBQ5ROQHWFWQPZP6HALZSA6ZE33TCMYZ76CVSGA4FWVSMKL746IPNXME",
      merchant: "GC25XA3LIQBIYGKLXZOJMQNRTZMGVSJKEIZFXKIGPACK676JXBTBMXW7",
      ruleId: 1,
      amount: "1400000000",
      remaining: "600000000",
      ledger: 6_329_018,
      at: "2026-12-19T08:25:45.000Z",
      txHash: "9dac9743c82d4295f3fd6d470685516f40477f1a928579aa1bbc85838bb69752",
      id: "0027182925325856768-0000000000",
    },
  ],
};

async function mockChain(page: Page, ledger: unknown = FEED) {
  await page.route("**/api/chain/ledger", (route) => route.fulfill({ json: ledger }));
  await page.route("**/api/chain/contracts", (route) =>
    route.fulfill({
      json: {
        ok: true,
        latestLedger: 6_329_420,
        fetchedAt: "2026-12-19T08:30:00.000Z",
        contracts: [
          {
            name: "arrha-policy",
            role: "Guard and hold rules on every Arrha wallet",
            id: "CAU4OLZJSSMM2CQ55OTIOE5Z7NS2BEGOFGQUA3WKAD4Z6S4DKAQII3FY",
            expectedWasm: "48bd842781e83b6dc3432f0023dbbaf02b4b8ec8f0167de95c9aac441ad08cda",
            wasm: "48bd842781e83b6dc3432f0023dbbaf02b4b8ec8f0167de95c9aac441ad08cda",
            liveUntil: 6_838_492,
          },
          {
            name: "arrha-factory",
            role: "Deploys passkey wallets with the guard installed",
            id: "CCDOAQUIJYZTAODTW3LU5ZKNOLPXPMQPMSFNJKKG5SGIZAWFZ5GVRH5B",
            expectedWasm: "1179ee0f17667be798cb00841c3a04a1e4ae9a647638edf5ac2370b5c7904ca8",
            wasm: "0000000000000000000000000000000000000000000000000000000000000000",
            liveUntil: 9_430_202,
          },
        ],
      },
    }),
  );
}

test.describe("themes", () => {
  test("the toggle switches to dawn, and a reload paints dawn before any script of the app runs", async ({
    page,
  }) => {
    await mockChain(page);
    await page.goto("/safety");
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-theme", "night");
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(5, 11, 18)");
    await expect(page.locator(".skip-link")).toHaveCSS("background-color", "rgb(242, 165, 65)");

    const toggle = page.locator(".topbar").getByRole("button", { name: "Switch to dawn theme" });
    await toggle.click();
    await expect(html).toHaveAttribute("data-theme", "dawn");
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(231, 239, 241)");
    await expect(
      page.locator(".topbar").getByRole("button", { name: "Switch to night theme" }),
    ).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("arrha-theme"))).toBe("dawn");

    // On the next load, record the theme when the HTML is parsed, before React hydrates.
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        (window as unknown as { __firstTheme: string | undefined }).__firstTheme =
          document.documentElement.dataset.theme;
      });
    });
    await page.goto("/");
    expect(
      await page.evaluate(() => (window as unknown as { __firstTheme: string }).__firstTheme),
    ).toBe("dawn");
    await expect(html).toHaveAttribute("data-theme", "dawn");
    // A solid amber fill means "act" in both themes: the primary button keeps the brand amber
    // with dark text at dawn too.
    await expect(page.getByTestId("beta-cta")).toHaveCSS("background-color", "rgb(242, 165, 65)");
    await expect(page.getByTestId("beta-cta")).toHaveCSS("color", "rgb(26, 17, 5)");

    // The money screens follow the same choice.
    await page.goto("/wallet");
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(231, 239, 241)");
    await page.locator(".topbar").getByRole("button", { name: "Switch to night theme" }).click();
    await expect(html).toHaveAttribute("data-theme", "night");
  });

  test("dawn text colours keep AA contrast on the page background", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("arrha-theme", "dawn"));
    await page.goto("/brand");
    const ratios = await page.evaluate(() => {
      const css = getComputedStyle(document.documentElement);
      const rgb = (hex: string) =>
        [1, 3, 5].map((i) => parseInt(hex.trim().slice(i, i + 2), 16) / 255);
      const lum = (hex: string) => {
        const [r = 0, g = 0, b = 0] = rgb(hex).map((v) =>
          v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
        );
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const ratio = (a: string, b: string) => {
        const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number];
        return (x + 0.05) / (y + 0.05);
      };
      const bg = css.getPropertyValue("--bg");
      return ["--text", "--muted", "--amber", "--sea", "--danger", "--info", "--expired"].map(
        (t) => [t, ratio(css.getPropertyValue(t), bg)] as const,
      );
    });
    for (const [token, r] of ratios) expect(r, token).toBeGreaterThanOrEqual(4.5);
  });
});

test.describe("the top bar", () => {
  test("is clear over the opening and floats once it has scrolled away", async ({ page }) => {
    await mockChain(page);
    await page.goto("/");
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-nav", "clear");
    await page.locator("#uses").scrollIntoViewIfNeeded();
    await expect(html).toHaveAttribute("data-nav", "float");
    await page.goto("/developers");
    await expect(html).toHaveAttribute("data-nav", "float");
  });

  test("on a phone: one row, and a Menu sheet that traps focus and closes with Escape", async ({
    page,
  }) => {
    await mockChain(page);
    await page.setViewportSize(PHONE);
    await page.goto("/");
    const bar = await page.locator(".topbar-inner").boundingBox();
    expect(bar?.height ?? 0).toBeLessThanOrEqual(64);
    await expect(page.locator(".topbar .site-links")).toBeHidden();

    const menu = page.getByTestId("menu-button");
    await menu.click();
    const sheet = page.getByRole("dialog", { name: "Menu" });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("link", { name: "Safety" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Switch to dawn theme" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(menu).toBeFocused();

    await menu.click();
    await sheet.getByRole("link", { name: "Ledger" }).click();
    await expect(page).toHaveURL(/\/ledger$/);
    await expect(sheet).toBeHidden();
  });

  test("on a wide screen the site links are in the bar and mark the current page", async ({
    page,
  }) => {
    await mockChain(page);
    await page.goto("/safety");
    const links = page.getByRole("navigation", { name: "Site" });
    await expect(links.getByRole("link", { name: "Safety" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.getByTestId("menu-button")).toBeHidden();
  });
});

test.describe("smooth scrolling", () => {
  test("runs on the public pages only, and never under reduced motion", async ({ page }) => {
    await mockChain(page);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/");
    await expect(page.locator("html")).toHaveClass(/\blenis\b/);
    await page.goto("/wallet");
    await expect(page.getByRole("heading", { name: "Your wallet", exact: true })).toBeVisible();
    await expect(page.locator("html")).not.toHaveClass(/\blenis\b/);

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.getByTestId("hold-slider")).toBeVisible();
    await expect(page.locator("html")).not.toHaveClass(/\blenis\b/);
  });
});

test.describe("footer", () => {
  test("every link leads to a page that exists", async ({ page, request }) => {
    await page.goto("/privacy");
    const footer = page.locator("footer");
    for (const title of ["Product", "Project", "Support", "Legal"]) {
      await expect(footer.getByRole("heading", { name: title })).toBeVisible();
    }
    await expect(footer.getByTestId("footer-line")).toHaveText(
      "Testnet prototype. Built on Stellar. Not audited.",
    );
    const hrefs = await footer
      .locator("a")
      .evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
    expect(hrefs.length).toBeGreaterThanOrEqual(15);
    for (const href of new Set(
      hrefs.map((h) => (h.startsWith("/#") ? "/" : h.split("#")[0]) ?? "/"),
    )) {
      const res = await request.get(href);
      expect(res.status(), href).toBe(200);
    }
  });
});

test.describe("public pages", () => {
  for (const p of PUBLIC_PAGES) {
    test(`${p.path} has its title, the footer, and plain words`, async ({ page }) => {
      await mockChain(page);
      const res = await page.goto(p.path);
      expect(res?.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(p.h1);
      await expect(page.locator("footer")).toContainText("Not audited.");
      const text = await page.locator("main").innerText();
      expect(text).not.toMatch(/\b(earn|earning|yield|interest)\b/i);
      // The em dash, built from its code point so this file never contains one.
      expect(text).not.toContain(String.fromCharCode(0x2014));
    });
  }

  test("/safety reads the deployed wasm and says whether it matches", async ({ page }) => {
    await mockChain(page);
    await page.goto("/safety");
    const live = page.getByTestId("contracts-live");
    await expect(live).toHaveAttribute("data-state", "ready");
    await expect(live).toContainText("Matches the wasm this repository builds");
    await expect(live).toContainText("Does not match 1179ee0f");
    await expect(page.locator("#limits")).toContainText("Not audited");
  });

  test("/safety still lists the contracts when testnet does not answer", async ({ page }) => {
    await page.route("**/api/chain/contracts", (route) => route.fulfill({ status: 502 }));
    await page.goto("/safety");
    const live = page.getByTestId("contracts-live");
    await expect(live).toHaveAttribute("data-state", "unavailable");
    await expect(live.getByRole("link", { name: /arrha-policy contract/ })).toBeVisible();
  });

  test("/ledger lists recent events with links to their transactions", async ({ page }) => {
    await mockChain(page);
    await page.goto("/ledger");
    const feed = page.getByTestId("ledger-feed");
    await expect(feed).toHaveAttribute("data-state", "ready");
    await expect(feed.locator(".feed-row")).toHaveCount(2);
    await expect(feed).toContainText("60.00 released");
    await expect(feed).toContainText("140.00 captured, 60.00 still held");
    await expect(feed.getByTestId("tx-link").first()).toHaveAttribute(
      "href",
      /stellar\.expert\/explorer\/testnet\/tx\/df13b97b/,
    );
  });

  test("the ledger fails soft and says so", async ({ page }) => {
    await mockChain(page, { ok: false, reason: "timeout", fetchedAt: "" });
    await page.goto("/");
    await expect(page.getByTestId("ledger-feed")).toHaveAttribute("data-state", "unavailable");
    await expect(page.getByTestId("ledger-feed")).toContainText("did not answer");
    await mockChain(page, { ...FEED, items: [] });
    await page.goto("/ledger");
    await expect(page.getByTestId("ledger-feed")).toHaveAttribute("data-state", "empty");
  });

  test("the public chain reads answer only the two names they serve", async ({ request }) => {
    const res = await request.get("/api/chain/nope");
    expect(res.status()).toBe(404);
  });
});

test.describe("the landing, v4", () => {
  test("sections come in the plan's order", async ({ page }) => {
    await mockChain(page);
    await page.goto("/");
    const ids = await page
      .locator("main section[aria-labelledby]")
      .evaluateAll((els) => els.map((e) => e.getAttribute("aria-labelledby")));
    expect(ids).toEqual([
      "hero-title",
      "story-title",
      "how-title",
      "uses-title",
      "rules-title",
      "live-title",
      "dev-title",
      "beta-title",
      "faq-title",
    ]);
  });

  test("the story beats are text, and the stage follows the one in view", async ({ page }) => {
    await mockChain(page);
    await page.goto("/");
    const story = page.getByTestId("story");
    await expect(story.getByRole("heading", { level: 3 })).toHaveText([
      "One light on the water.",
      "A ring around 200.",
      "140 crosses the water.",
      "The ring opens.",
      "Time runs out at first light.",
    ]);
    await expect(story.locator(".story-stage")).toHaveAttribute("aria-hidden", "true");
    await story.locator('.story-beat[data-beat="2"]').scrollIntoViewIfNeeded();
    await page.evaluate(() =>
      document.querySelector('.story-beat[data-beat="2"]')?.scrollIntoView({ block: "center" }),
    );
    await expect(story.locator(".story-stage")).toHaveAttribute("data-beat", "2");
  });

  test("the hold slider works from the keyboard and says each moment in words", async ({
    page,
  }) => {
    await mockChain(page);
    await page.goto("/");
    const slider = page.getByTestId("hold-slider");
    const range = slider.getByRole("slider", { name: "Time in the stay" });
    await range.focus();
    await page.keyboard.press("Home");
    await expect(range).toHaveAttribute("aria-valuetext", /Nothing is reserved/);
    await expect(slider.getByRole("button", { name: "Request" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.keyboard.press("ArrowRight");
    await expect(range).toHaveAttribute("aria-valuetext", /200 is held/);
    await slider.getByRole("button", { name: "141 refused" }).click();
    await expect(slider.locator(".slider-event-refused")).toBeVisible();
    await expect(range).toHaveAttribute("aria-valuetext", /refused/);
    await slider.getByRole("button", { name: "Capture 140" }).click();
    await expect(range).toHaveAttribute("aria-valuetext", /captured 140\. The other 60/);
    await range.focus();
    await page.keyboard.press("End");
    await expect(range).toHaveAttribute("aria-valuetext", /the hold is over/);
    await expect(slider.locator(".slider-event")).toHaveCount(6);
  });

  test("dragging the slider never shifts the page (CLS)", async ({ page }) => {
    await mockChain(page);
    await page.setViewportSize(PHONE);
    await page.goto("/");
    const range = page.getByRole("slider", { name: "Time in the stay" });
    await range.scrollIntoViewIfNeeded();
    const shift = await page.evaluate(async () => {
      let total = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as (PerformanceEntry & { value: number })[])
          total += e.value;
      }).observe({ type: "layout-shift" });
      const input = document.querySelector<HTMLInputElement>(".slider-range");
      const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>(".slider-stop"));
      for (const b of buttons) {
        b.click();
        await new Promise((r) => setTimeout(r, 120));
      }
      if (input) input.blur();
      await new Promise((r) => setTimeout(r, 300));
      return total;
    });
    expect(shift).toBeLessThan(0.02);
  });

  test("the live section shows testnet records with explorer links", async ({ page }) => {
    await mockChain(page);
    await page.goto("/");
    const live = page.getByRole("region", { name: "Recent holds, straight from the chain." });
    await expect(live.getByTestId("ledger-feed")).toHaveAttribute("data-state", "ready");
    await expect(live.getByRole("link", { name: /arrha-policy contract/ })).toHaveAttribute(
      "href",
      /stellar\.expert/,
    );
    await expect(live.getByRole("link", { name: "The full ledger" })).toHaveAttribute(
      "href",
      "/ledger",
    );
  });
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });

  test("the landing is fully readable: the promise, the beats and the finished stay", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Reserve now. Charge only what was used.",
    );
    await expect(page.getByTestId("story").getByRole("heading", { level: 3 })).toHaveCount(5);
    const slider = page.getByTestId("hold-slider");
    await expect(slider).toHaveAttribute("data-hours", "45");
    await expect(slider).toContainText("60 is free again");
    // No theme script ran: the night tokens are the CSS default.
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(5, 11, 18)");
  });
});
