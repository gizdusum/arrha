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
  { path: "/brand", h1: "Yellow on black." },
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
            id: "CAZ3BY4SDRJSNDXB6N3RRL2UDPB4RGPHUIIEI3PYFZRGE644IMMKTPCO",
            expectedWasm: "e0005409cf59363c6811cd585ef5471b07ed4076a63d94213acacb3451c8db50",
            wasm: "e0005409cf59363c6811cd585ef5471b07ed4076a63d94213acacb3451c8db50",
            liveUntil: 6_838_492,
          },
          {
            name: "arrha-factory",
            role: "Deploys passkey wallets with the guard installed",
            id: "CAAXCL6R3ITX4MZ7DQAWI3PVWENQVUVROGBJ2OSXA2VJWAALHC7LAEA4",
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
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(10, 10, 10)");
    await expect(page.locator(".skip-link")).toHaveCSS("background-color", "rgb(255, 198, 41)");

    const toggle = page.locator(".topbar").getByRole("button", { name: "Switch to dawn theme" });
    await toggle.click();
    await expect(html).toHaveAttribute("data-theme", "dawn");
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(250, 250, 247)");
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
    await expect(page.getByTestId("beta-cta")).toHaveCSS("background-color", "rgb(255, 198, 41)");
    await expect(page.getByTestId("beta-cta")).toHaveCSS("color", "rgb(10, 10, 10)");

    // The money screens follow the same choice.
    await page.goto("/wallet");
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(250, 250, 247)");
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
    await page.locator("#proof").scrollIntoViewIfNeeded();
    await expect(html).toHaveAttribute("data-nav", "float");
    await page.goto("/developers");
    await expect(html).toHaveAttribute("data-nav", "float");
    // Back to the landing by a link (the layout stays mounted): clear over the opening again.
    await page.locator(".topbar .wordmark").click();
    await expect(page).toHaveURL(/\/$/);
    await expect(html).toHaveAttribute("data-nav", "clear");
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
    await page.goto("/how-it-works");
    await expect(page.getByTestId("hold-slider")).toBeVisible();
    await expect(page.locator("html")).not.toHaveClass(/\blenis\b/);
  });
});

test.describe("footer", () => {
  test("on a phone the links sit in two even columns, the marks in one row", async ({ page }) => {
    for (const [width, path] of [
      [360, "/privacy"],
      [402, "/privacy?lang=tr"],
      [412, "/privacy"],
    ] as const) {
      await page.setViewportSize({ width, height: 860 });
      await page.goto(path);
      const m = await page.locator("footer").evaluate((el) => {
        const box = (n: Element) => n.getBoundingClientRect();
        const cols = [...el.querySelectorAll(".footer-col")].map(box);
        const marks = [...el.querySelectorAll(".footer-x a")].map(box);
        const [product, project, support, legal] = cols;
        if (!product || !project || !support || !legal) throw new Error("four link lists");
        return {
          hole: support.top - product.bottom,
          tall: legal.bottom - product.top,
          left: [product.left, support.left, legal.left],
          projectLeft: project.left,
          markTops: marks.map((r) => Math.round(r.top)),
          markSizes: marks.map((r) => Math.min(r.width, r.height)),
        };
      });
      expect(m.hole).toBeLessThan(40);
      expect(m.tall).toBeLessThan(440);
      expect(new Set(m.left).size).toBe(1);
      expect(m.projectLeft).toBeGreaterThan(Math.max(...m.left));
      expect(m.markTops).toHaveLength(3);
      expect(new Set(m.markTops).size).toBe(1);
      for (const size of m.markSizes) expect(size).toBeGreaterThanOrEqual(44);
    }
  });

  test("the slogan is one line on every screen, in both languages", async ({ page }) => {
    for (const path of ["/privacy", "/privacy?lang=tr"]) {
      await page.goto(path);
      for (const width of [320, 360, 390, 412, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 860 });
        const m = await page.getByTestId("footer-tag").evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          const text = range.getBoundingClientRect();
          const next = document.querySelector(".footer-cols")?.getBoundingClientRect();
          if (!next) throw new Error("the footer's lists");
          const beside = next.top < text.bottom;
          return {
            lines: text.height / parseFloat(getComputedStyle(el).lineHeight),
            left: text.left,
            right: text.right,
            limit: beside ? next.left : document.documentElement.clientWidth,
          };
        });
        expect(m.lines, `${path} at ${width}`).toBeLessThan(1.5);
        expect(m.left).toBeGreaterThanOrEqual(0);
        expect(m.right, `${path} at ${width}`).toBeLessThanOrEqual(m.limit - 8);
      }
    }
  });

  test("on a 320 px phone the whole top bar is on the screen", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    for (const path of ["/", "/privacy", "/privacy?lang=tr"]) {
      await page.goto(path);
      const menu = page.locator(".topbar .menu-button");
      await expect(menu).toBeVisible();
      // Linux and some Android phones draw wider letters; these two have the same widths.
      await page.evaluate(() => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync('* { font-family: Verdana, "DejaVu Sans" !important }');
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      });
      const right = await menu.evaluate((el) => el.getBoundingClientRect().right);
      expect(right, path).toBeLessThanOrEqual(316);
      await expect(page.locator(".topbar .badge-net")).toBeVisible();
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      expect(over, path).toBeLessThanOrEqual(0);
    }
  });

  test("every link leads to a page that exists", async ({ page, request }) => {
    await page.goto("/privacy");
    const footer = page.locator("footer");
    for (const title of ["Product", "Project", "Support", "Legal"]) {
      await expect(footer.getByRole("heading", { name: title })).toBeVisible();
    }
    // The bottom bar is gone: no line, no switches. Arrha on X opens in a new tab.
    await expect(footer.getByTestId("footer-line")).toHaveCount(0);
    await expect(footer.getByRole("button")).toHaveCount(0);
    await expect(footer.getByText("Hide Arri")).toHaveCount(0);
    const x = footer.getByRole("link", { name: "Arrha on X" });
    await expect(x).toHaveAttribute("href", "https://x.com/arrhaapp");
    await expect(x).toHaveAttribute("target", "_blank");
    await expect(x).toHaveAttribute("rel", "noopener noreferrer");
    const gh = footer.getByRole("link", { name: "Arrha on GitHub" });
    await expect(gh).toHaveAttribute("href", "https://github.com/gizdusum/arrha");
    await expect(gh).toHaveAttribute("target", "_blank");
    await expect(gh).toHaveAttribute("rel", "noopener noreferrer");
    const mail = footer.getByRole("link", { name: "Email Arrha" });
    await expect(mail).toHaveAttribute("href", "mailto:hello@arrha.app");
    // Marks only: no handle, no address written out.
    for (const mark of [x, gh, mail]) {
      await expect(mark.locator("svg")).toBeVisible();
      await expect(mark).toHaveText("");
    }
    // The support line sits on one line from tablets up.
    const sub = footer.locator(".footer-sub");
    const { h, lh } = await sub.evaluate((el) => ({
      h: el.getBoundingClientRect().height,
      lh: parseFloat(getComputedStyle(el).lineHeight),
    }));
    expect(h).toBeLessThan(lh * 1.5);
    await expect(footer.getByTestId("footer-tag")).toHaveText("Secure the promise, not the money.");
    const hrefs = await footer
      .locator("a")
      .evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
    expect(hrefs.length).toBeGreaterThanOrEqual(15);
    // Our own pages; the external links (X, GitHub, email) are checked above.
    for (const href of new Set(
      hrefs
        .filter((h) => h.startsWith("/"))
        .map((h) => (h.startsWith("/#") ? "/" : h.split("#")[0]) ?? "/"),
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
      // The footer closes with Arri; the plain facts are on the landing, Safety and Known limits.
      await expect(page.locator("footer").getByTestId("footer-arri")).toHaveCount(1);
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
    await page.goto("/ledger");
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
    // Short: the opening, one night with Arri and the beta. Everything else has its own page.
    expect(ids).toEqual(["hero-title", "night-title", "beta-title"]);
  });

  test("what left the landing lives on its own pages, linked from the bar and the footer", async ({
    page,
  }) => {
    await mockChain(page);
    for (const [path, testid] of [
      ["/how-it-works", "hold-slider"],
      ["/how-it-works", "close-steps"],
      ["/use-cases", null],
      ["/faq", null],
    ] as const) {
      await page.goto(path);
      if (testid) await expect(page.getByTestId(testid)).toBeVisible();
    }
    await expect(page.locator(".faq-item")).toHaveCount(8);
    await page.goto("/use-cases");
    await expect(page.locator(".uses > li")).toHaveCount(4);
    await page.goto("/safety");
    await expect(page.locator("#rules .rule")).not.toHaveCount(0);
    await page.goto("/developers");
    await expect(page.locator(".dev-code")).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: "Use cases" }),
    ).toHaveAttribute("href", "/use-cases");
    await expect(
      page.locator("footer").getByRole("link", { name: "Straight answers" }),
    ).toHaveAttribute("href", "/faq");
  });

  test("the opening: the wordmark, a tiny star that becomes Arri, then the promise", async ({
    page,
  }) => {
    await mockChain(page);
    await page.goto("/");
    const story = page.getByTestId("story");
    await expect(story.getByRole("heading", { level: 1 })).toHaveText(
      "Secure the promise, not the money.",
    );
    // The story opens on the wordmark (e2e/arri.spec.ts plays the beats).
    const stage = story.locator("[data-testid=story-track] .st-stage");
    await expect(stage.locator(".st-wordmark")).toHaveText("Arrha.");
    await expect(stage.locator(".st-star")).toHaveCount(1);
    // The glass Arri opens the page; scrolling hands it to the story's star.
    await expect(stage.getByTestId("hero-arri")).toHaveCount(1);
    await page.evaluate(() => window.scrollTo(0, 600));
    await expect(stage.getByTestId("hero-arri")).toHaveAttribute("data-done", "");
    await expect(stage.locator(".st-star")).toHaveCSS("visibility", "visible");
    // Arri is decorative: hidden from assistive technology, in one of its states.
    await expect(stage).toHaveAttribute("aria-hidden", "true");
    await expect(stage.locator("svg.arri")).toHaveAttribute("aria-hidden", "true");
    // The written story is always there.
    await expect(page.getByTestId("story-transcript").locator("li")).toHaveCount(7);
    await expect(page.getByTestId("story-transcript")).toContainText(
      "201 of the 200, is refused by the contract",
    );
    await expect(page.locator(".land-final")).toContainText("Testnet prototype");
    // The answers page and /how-it-works answer the wallet question the same way.
    const answer = "Your wallet is a smart account you open with a passkey";
    await page.goto("/faq");
    await expect(page.getByText("Do I need a crypto wallet app?")).toHaveCount(1);
    await expect(page.locator(".faq")).toContainText(answer);
    await page.goto("/how-it-works");
    await expect(
      page.getByRole("heading", { name: "Do I need a crypto wallet app?" }),
    ).toBeVisible();
    await expect(page.locator("main")).toContainText(answer);
  });

  test("the first screen stays steady (CLS)", async ({ page }) => {
    await mockChain(page);
    await page.goto("/");
    const cls = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let total = 0;
          new PerformanceObserver((list) => {
            for (const e of list.getEntries() as (PerformanceEntry & {
              value: number;
              hadRecentInput: boolean;
            })[]) {
              if (!e.hadRecentInput) total += e.value;
            }
          }).observe({ type: "layout-shift", buffered: true });
          setTimeout(() => resolve(total), 1500);
        }),
    );
    expect(cls).toBeLessThan(0.1);
  });

  test("the hold slider works from the keyboard and says each moment in words", async ({
    page,
  }) => {
    await mockChain(page);
    await page.goto("/how-it-works");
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
    await slider.getByRole("button", { name: "Capture 140" }).click();
    await expect(range).toHaveAttribute("aria-valuetext", /captured 140\. The other 60/);
    await slider.getByRole("button", { name: "201 of 200 refused" }).click();
    await expect(slider.locator(".slider-event-refused")).toBeVisible();
    await expect(range).toHaveAttribute("aria-valuetext", /201 of the 200, was refused/);
    await range.focus();
    await page.keyboard.press("End");
    await expect(range).toHaveAttribute("aria-valuetext", /the hold is over/);
    await expect(slider.locator(".slider-event")).toHaveCount(6);
  });

  test("dragging the slider never shifts the page (CLS)", async ({ page }) => {
    await mockChain(page);
    await page.setViewportSize(PHONE);
    await page.goto("/how-it-works");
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
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });

  test("the landing is fully readable: the promise, the story and the finished stay", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Secure the promise, not the money.",
    );
    // The story is its stills; the transcript tells it in words.
    await expect(page.getByTestId("story-stills")).toContainText("Known at the end");
    await expect(page.getByTestId("story-transcript").locator("li")).toHaveCount(7);
    // The stay's slider lives on How it works.
    await page.goto("/how-it-works");
    const slider = page.getByTestId("hold-slider");
    await expect(slider).toHaveAttribute("data-hours", "45");
    await expect(slider).toContainText("60 is free again");
    // No theme script ran: the night tokens are the CSS default.
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(10, 10, 10)");
  });
});

test.describe("inside the beta (gate off here)", () => {
  test("the beta home: the scenario, both roles, the phone QR and an empty history", async ({
    page,
  }) => {
    await page.goto("/app");
    const home = page.getByTestId("beta-home");
    await expect(home.getByRole("heading", { level: 1 })).toHaveText("Beta workspace");
    await expect(home.getByRole("heading", { name: "Check in at Hotel Galata" })).toBeVisible();
    await expect(home.getByRole("link", { name: "Start the guided demo" })).toHaveAttribute(
      "href",
      "/app/demo",
    );
    await expect(home.getByRole("link", { name: "Start at the front desk" })).toHaveAttribute(
      "href",
      "/merchant",
    );
    await expect(page.getByTestId("guest-qr").locator("img")).toHaveAttribute(
      "src",
      /^data:image\/png/,
    );
    await expect(page.getByTestId("guest-qr").getByRole("link")).toHaveAttribute("href", "/wallet");
    const recent = page.getByTestId("recent-holds");
    await expect(recent.locator("[data-state=empty]")).toContainText("No holds yet");
    await expect(recent.locator('[data-arri="peek"]')).toBeVisible();
    await expect(home.locator('[data-arri="choosing"]')).toBeVisible();
  });

  test("a hold made at the desk shows on the beta home", async ({ page }) => {
    await page.goto("/merchant");
    await page.getByLabel("Amount ($, test USDC)", { exact: true }).fill("120");
    await page.getByRole("button", { name: "Create hold request", exact: true }).click();
    await expect(page.getByTestId("share-link")).toBeVisible();
    await page
      .getByRole("navigation", { name: "Beta app" })
      .getByRole("link", { name: "Overview" })
      .click();
    const rows = page.getByTestId("recent-holds").locator("[data-state=ready] li");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("$120");
    await expect(rows.first()).toContainText("Waiting for the guest");
  });

  test("one app shell for the home, the desk and the wallet, not the site's chrome", async ({
    page,
  }) => {
    for (const [path, current] of [
      ["/app", "Overview"],
      ["/merchant", "Front desk"],
      ["/wallet", "Guest wallet"],
    ] as const) {
      await page.goto(path);
      const nav = page.getByRole("navigation", { name: "Beta app" });
      await expect(nav.getByRole("link", { name: current })).toHaveAttribute(
        "aria-current",
        "page",
      );
      await expect(page.locator(".app-bar .badge-net")).toHaveText("Testnet");
      await expect(page.getByTestId("app-foot")).toContainText("Built on Stellar");
      // No site links, no rich footer, no smooth scrolling inside.
      await expect(page.getByRole("navigation", { name: "Site" })).toHaveCount(0);
      await expect(page.locator("footer.footer")).toHaveCount(0);
      // Without a gate there is no pass to end: the way out is a link back to the site.
      await expect(page.getByTestId("leave-beta")).toHaveAttribute("href", "/");
    }
  });

  test("on a phone the app bar keeps one row and every link its name", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto("/app");
    const bar = await page.locator(".app-bar .topbar-inner").boundingBox();
    expect(bar?.height ?? 0).toBeLessThanOrEqual(64);
    const scroll = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(scroll).toBeLessThanOrEqual(PHONE.width);
    await expect(page.getByRole("link", { name: "Arrha" }).first()).toBeVisible();
    // Beta UX phase 2: on a phone the way out sits in the More sheet, with the nav.
    await page.getByTestId("app-more").click();
    const more = page.getByRole("dialog", { name: "More" });
    await expect(more.getByRole("link", { name: "Back to the site" })).toBeVisible();
  });

  test("the door without a gate says so and continues to the beta home", async ({ page }) => {
    await page.goto("/beta");
    await expect(page.getByTestId("beta-code")).toContainText("local copy");
    await page.getByRole("link", { name: "Continue" }).click();
    await expect(page).toHaveURL(/\/app$/);
  });
});

test.describe("brand", () => {
  test("the seal mark is in the bar and the footer, and the favicons are the seal", async ({
    page,
    request,
  }) => {
    await mockChain(page);
    await page.goto("/developers");
    await expect(page.locator(".topbar .wordmark svg.mark")).toBeVisible();
    await expect(page.locator("footer .wordmark svg.mark")).toBeVisible();
    for (const path of ["/icon.svg", "/apple-icon.png", "/emblem/mark.svg"]) {
      expect((await request.get(path)).status(), path).toBe(200);
    }
    const icons = await page
      .locator('link[rel="icon"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? ""));
    expect(icons.some((h) => h.includes("icon.svg"))).toBe(true);
  });

  test("Arri's slot sits on the beta home, the door and the wallet's seal, always decorative", async ({
    page,
  }) => {
    await page.goto("/app");
    const arri = page.getByTestId("beta-home").locator('[data-arri="choosing"]');
    await expect(arri).toHaveAttribute("aria-hidden", "true");
    await page.goto("/beta");
    await expect(page.locator(".door-arch [data-arri]")).toHaveCount(1);
  });
});

test.describe("the companion", () => {
  /** The travelling Arri's box against the content column and the footer's slot. */
  const boxes = (page: Page) =>
    page.evaluate(() => {
      const r = (el: Element | null) => {
        const b = el?.getBoundingClientRect();
        return b ? { x: b.x, y: b.y, w: b.width, h: b.height } : null;
      };
      const main = document.querySelector<HTMLElement>("main#main");
      const pad = main ? parseFloat(getComputedStyle(main).paddingLeft) : 0;
      const m = main?.getBoundingClientRect();
      return {
        arri: r(document.querySelector("[data-testid=arri-companion]")),
        slot: r(document.querySelector("[data-testid=footer-arri]")),
        left: m ? m.left + pad : 0,
        right: m ? m.right - pad : 0,
        shown: Number(
          getComputedStyle(document.querySelector("[data-testid=arri-companion]") ?? document.body)
            .opacity,
        ),
      };
    });

  test("travels beside the text in the gutter, steps away for another Arri, and lands at the footer's far left", async ({
    page,
  }) => {
    await mockChain(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/safety");
    const companion = page.getByTestId("arri-companion");
    await expect(companion).toHaveCount(1);
    await expect(page.locator(".arri-companion")).toHaveAttribute("aria-hidden", "true");
    await expect(page.locator(".arri-companion")).toHaveCSS("pointer-events", "none");
    // Over the page head the head's own Arri is on screen: the companion is away.
    await expect(companion).toHaveAttribute("data-away", "");
    // Down the page: somewhere it is out, in the gutter, never over the content column.
    let seen = false;
    for (let i = 0; i < 40 && !seen; i++) {
      await page.mouse.wheel(0, 500);
      await page.waitForTimeout(250);
      const b = await boxes(page);
      if (b.arri && b.shown > 0.9 && (await companion.getAttribute("data-landing")) === null) {
        seen = true;
        expect(b.arri.x + b.arri.w <= b.left || b.arri.x >= b.right, JSON.stringify(b)).toBe(true);
      }
    }
    expect(seen).toBe(true);
    // The end of the page: it is the footer's own Arri, waving, at the far left.
    // (The smooth scroller owns the position after a wheel, so the wheel takes it there.)
    await expect
      .poll(
        async () => {
          await page.mouse.wheel(0, 2500);
          return page.locator("html").getAttribute("data-arri-travel");
        },
        { timeout: 20_000 },
      )
      .toBe("home");
    await page.waitForTimeout(300);
    const end = await boxes(page);
    expect(Math.abs((end.arri?.x ?? 0) - (end.slot?.x ?? 99))).toBeLessThan(3);
    expect(Math.abs((end.arri?.y ?? 0) - (end.slot?.y ?? 99))).toBeLessThan(3);
    const slot = page.getByTestId("footer-arri");
    await expect(slot.locator("svg.arri")).toBeVisible();
    await expect(slot.locator("svg.arri")).toHaveAttribute("data-arri", "waving");
  });

  test("lands on every page, follows client navigation, and the landing too", async ({ page }) => {
    await mockChain(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/developers");
    await page.locator(".topbar").getByRole("link", { name: "Use cases" }).click();
    await expect(page).toHaveURL(/\/use-cases$/);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.locator("html")).toHaveAttribute("data-arri-travel", "home");
    await page.goto("/");
    await expect(page.getByTestId("arri-companion")).toHaveCount(1);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.locator("html")).toHaveAttribute("data-arri-travel", "home");
  });

  test("on a phone and inside the beta only the footer's Arri: no travel", async ({ page }) => {
    await mockChain(page);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/how-it-works");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(400);
    await expect(page.getByTestId("arri-companion")).toHaveCount(0);
    await expect(page.getByTestId("footer-arri").locator("svg.arri")).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/wallet");
    await page.mouse.wheel(0, 900);
    await page.waitForTimeout(600);
    await expect(page.getByTestId("arri-companion")).toHaveCount(0);
  });
});

test.describe("page heroes", () => {
  const HEROES = [
    ["/how-it-works", "explaining"],
    ["/safety", "guarding"],
    ["/ledger", "inspecting"],
    ["/developers", "building"],
    ["/roadmap", "stargazing"],
    ["/brand", "posing"],
    ["/privacy", "reading"],
    ["/terms", "signing"],
  ] as const;
  for (const [path, scene] of HEROES) {
    test(`${path} opens with its own Arri scene, decorative`, async ({ page }) => {
      await mockChain(page);
      await page.goto(path);
      const stage = page.getByTestId("hero-stage");
      await expect(stage).toHaveAttribute("data-scene", scene);
      await expect(stage).toHaveAttribute("aria-hidden", "true");
      // One Arri per beat of the page's mini flow, crossfaded; the beat on screen shows one.
      await expect(stage.locator(".hs-pose [data-arri]")).toHaveCount(3);
      await expect(page.getByTestId("kword")).toHaveAttribute("aria-hidden", "true");
      // The page's own title is still the one h1, beside the stage.
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    });
  }

  test("the ledger and safety heroes show live testnet reads", async ({ page }) => {
    await mockChain(page);
    await page.goto("/ledger");
    await expect(page.getByTestId("hero-stage")).toContainText(
      /held|captured|released|nothing new/,
    );
    await page.goto("/safety");
    await expect(page.getByTestId("hero-stage")).toContainText(/contracts match|did not answer/);
  });

  test("the 404 and the beta home have their scenes; nothing overflows a phone", async ({
    page,
  }) => {
    await mockChain(page);
    await page.setViewportSize({ width: 375, height: 812 });
    for (const [path, scene] of [
      ["/no-such-page", "lost"],
      ["/app", "choosing"],
      ["/developers", "building"],
    ] as const) {
      await page.goto(path);
      await expect(page.getByTestId("hero-stage")).toHaveAttribute("data-scene", scene);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(wide, path).toBeLessThanOrEqual(375);
    }
  });

  test("a phone with a wide system font scrolls no page sideways", async ({ page }) => {
    // CI, 22 Dec: Linux's wider fonts made /app 398 px on a 375 px phone; macOS hid it. These
    // two have the same widths, so the check means the same on both.
    test.setTimeout(120_000);
    await mockChain(page);
    await page.setViewportSize({ width: 375, height: 812 });
    for (const path of ["/", "/app", "/app/demo", "/merchant", "/wallet", "/beta"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      for (const wide of [false, true]) {
        if (wide) {
          await page.evaluate(() => {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync('* { font-family: Verdana, "DejaVu Sans" !important }');
            document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
          });
        }
        const x = await page.evaluate(() => {
          scrollTo({ left: 500, behavior: "instant" });
          return { width: document.documentElement.scrollWidth, scrolled: scrollX };
        });
        expect(x, `${path}, ${wide ? "wide" : "own"} font`).toEqual({ width: 375, scrolled: 0 });
      }
    }
  });

  test("under reduced motion the scenes are still: their finished frame, no animation", async ({
    page,
  }) => {
    await mockChain(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/how-it-works");
    const stage = page.getByTestId("hero-stage");
    await expect(stage).toBeVisible();
    const running = await stage.evaluate((el) => el.getAnimations({ subtree: true }).length);
    expect(running).toBe(0);
    // Arri's phone shows the end of the story at once: the last beat, the rest released.
    const last = stage.locator(".hs-pose[data-b='2']");
    await expect(last.locator("[data-framing='closeup']")).toHaveCount(1);
    await expect(last).toHaveCSS("opacity", "1");
    await expect(last.locator(".arri-screen")).toHaveAttribute("data-screen", "released");
  });

  test("on a wide screen the hero pins for a short scrub; the word fills as the reader scrolls", async ({
    page,
  }) => {
    await mockChain(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/safety");
    const hero = page.getByTestId("page-hero");
    await expect(hero).toHaveCSS("position", "sticky");
    const track = page.getByTestId("hero-track");
    const p = () => track.evaluate((el) => Number(el.style.getPropertyValue("--p") || "0"));
    expect(await p()).toBeLessThan(0.2);
    await page.mouse.wheel(0, 1000);
    await expect.poll(p).toBeGreaterThan(0.6);
  });

  /** The mini flow's beats on screen: ghost words and lines with any opacity to speak of. */
  const shownBeats = (page: Page) =>
    page.evaluate(() => {
      const on = (sel: string) =>
        [...document.querySelectorAll<HTMLElement>(sel)]
          .filter((e) => Number(getComputedStyle(e).opacity) > 0.05)
          .map((e) => e.dataset.b);
      return { words: on(".mf-word"), lines: on(".mf-line") };
    });

  test("every page's mini flow shows one beat at a time, the word and the line together", async ({
    page,
  }) => {
    await mockChain(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const path of ["/how-it-works", "/use-cases", "/faq", "/safety", "/terms"]) {
      await page.goto(path);
      const track = page.getByTestId("hero-track");
      await expect(track).toHaveAttribute("style", /--p/);
      const len = await track.evaluate((el: HTMLElement) => el.offsetHeight - innerHeight);
      const seen = new Set<string>();
      for (const f of [0, 0.2, 0.5, 0.85, 1]) {
        await page.evaluate((y) => window.scrollTo(0, y), Math.round(f * len));
        await page.evaluate(
          () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
        );
        await page.waitForTimeout(250);
        const { words, lines } = await shownBeats(page);
        expect(words.length, `${path} at ${String(f)}`).toBeLessThanOrEqual(1);
        expect(lines, `${path} at ${String(f)}`).toEqual(words);
        for (const w of words) if (w) seen.add(w);
      }
      // The scrub reaches every beat on the way down.
      expect(seen.size, path).toBe(3);
    }
  });

  test("no mini flow repeats Arri: each beat shows a different state or screen", async ({
    page,
  }) => {
    await mockChain(page);
    for (const path of [
      "/how-it-works",
      "/use-cases",
      "/faq",
      "/safety",
      "/ledger",
      "/developers",
      "/roadmap",
      "/brand",
      "/privacy",
      "/terms",
    ]) {
      await page.goto(path);
      const poses = await page.locator(".hs-pose").evaluateAll((els) =>
        els.map((el) => {
          const svg = el.querySelector("svg.arri");
          const screen = el.querySelector(".arri-screen")?.getAttribute("data-screen") ?? "";
          return `${svg?.getAttribute("data-arri") ?? ""}/${screen}`;
        }),
      );
      expect(poses.length, path).toBe(3);
      expect(new Set(poses).size, `${path}: ${poses.join(", ")}`).toBe(3);
    }
  });

  test("the floating bar stays on top of what scrolls under it, the footer's line too", async ({
    page,
  }) => {
    await mockChain(page);
    for (const size of [{ width: 1440, height: 900 }, PHONE]) {
      await page.setViewportSize(size);
      for (const path of ["/", "/faq", "/how-it-works"]) {
        await page.goto(path);
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await expect(page.locator("html")).toHaveAttribute("data-nav", "float");
        const onTop = await page.evaluate(() => {
          const bar = document.querySelector(".topbar-inner");
          if (!bar) return false;
          const r = bar.getBoundingClientRect();
          // Across the pill, whatever lies under it, the bar is what is hit first.
          return [0.1, 0.3, 0.5, 0.7, 0.9].every((f) => {
            const hit = document.elementFromPoint(r.left + r.width * f, r.top + r.height / 2);
            return hit !== null && bar.contains(hit);
          });
        });
        expect(onTop, `${path} at ${String(size.width)}`).toBe(true);
        // The pill is painted in its own layer, above the page (a stacking context).
        await expect(page.locator(".topbar-inner")).toHaveCSS("isolation", "isolate");
      }
    }
  });

  test("a still mini flow (reduced motion, paused, no scripts) shows its last beat only", async ({
    page,
    browser,
  }) => {
    await mockChain(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/use-cases");
    await expect(page.getByTestId("hero-track")).toHaveAttribute("style", /--p:\s*1/);
    expect(await shownBeats(page)).toEqual({ words: ["2"], lines: ["2"] });
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const still = await ctx.newPage();
    await still.goto(page.url());
    expect(await shownBeats(still)).toEqual({ words: ["2"], lines: ["2"] });
    await ctx.close();
    // The 404: a one-beat flow, always still.
    await page.goto("/no-such-page");
    expect(await shownBeats(page)).toEqual({ words: ["0"], lines: ["0"] });
    await expect(page.locator(".mf-line")).toHaveText(
      "This page does not exist. Nothing was held or charged.",
    );
  });

  test("a page change morphs Arri and the ghost word; the sky and the bar stay", async ({
    page,
  }) => {
    await mockChain(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => {
      const log: string[][] = [];
      (window as unknown as { __vt: string[][] }).__vt = log;
      const start = document.startViewTransition.bind(document);
      document.startViewTransition = ((arg: Parameters<typeof start>[0]) => {
        const t = start(arg);
        void t.ready.then(() => {
          log.push(
            document
              .getAnimations()
              .map((a) => (a.effect as KeyframeEffect | null)?.pseudoElement ?? "")
              .filter(Boolean),
          );
        });
        return t;
      }) as typeof document.startViewTransition;
    });
    await page.goto("/how-it-works");
    await expect(page.getByTestId("hero-track")).toHaveAttribute("style", /--p/);
    await page.locator(".topbar").getByRole("link", { name: "Safety" }).click();
    await expect(page).toHaveURL(/\/safety$/);
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __vt: string[][] }).__vt.flat()))
      .toEqual(
        expect.arrayContaining([
          "::view-transition-group(arri)",
          "::view-transition-group(ghost-word)",
        ]),
      );
    // A link navigation starts at the top of the new page.
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test("Pause motion stops the scrub, smooth scrolling and animation, and is remembered", async ({
    page,
  }) => {
    await mockChain(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/how-it-works");
    await expect(page.locator("html")).toHaveAttribute("data-nav", "float");
    const pause = page.getByTestId("motion-switch");
    await pause.click();
    await expect(pause).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-motion", "paused");
    await expect(page.getByTestId("motion-switch")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("page-hero")).not.toHaveCSS("position", "sticky");
    await expect(page.getByTestId("hero-track")).toHaveAttribute("style", /--p:\s*1/);
    await expect(page.locator("html")).not.toHaveClass(/lenis/);
    await page.getByTestId("motion-switch").click();
    await expect(page.locator("html")).not.toHaveAttribute("data-motion", "paused");
  });

  test("the beta app and the door pause Arri with the landing's shared motion control", async ({
    page,
  }) => {
    await mockChain(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const path of ["/app", "/beta"]) {
      await page.goto(path);
      const arri = page.locator("svg.arri").first();
      await expect(arri).toBeVisible();
      const loops = () =>
        arri.evaluate(
          (el) =>
            el.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length,
        );
      await expect
        .poll(loops, { message: `${path}: Arri moves before the pause` })
        .toBeGreaterThan(0);
      const toggle = page.getByTestId("motion-toggle");
      await toggle.focus();
      await page.keyboard.press("Enter");
      await expect(page.locator("html")).toHaveAttribute("data-landing-motion", "paused");
      await expect.poll(loops, { message: `${path}: Arri is still after the pause` }).toBe(0);
      await page.keyboard.press("Enter");
      await expect(page.locator("html")).toHaveAttribute("data-landing-motion", "running");
    }
  });
});

/** Escrows built for holds cap a capture and expire too; the page must not suggest otherwise. */
for (const [lang, lines] of [
  [
    "en",
    [
      "Up to the approved amount too, in escrows built for holds.",
      "The payer, for every payment.",
      "At the deadline too, but someone must send a transaction to return the money.",
    ],
  ],
  [
    "tr",
    [
      "Ön provizyon için yapılmış emanetlerde o da onaylanan tutara kadar.",
      "Ödeyen, her ödemede.",
      "O da süre dolunca, ama paranın dönmesi için birinin işlem göndermesi gerekir.",
    ],
  ],
] as const) {
  test(`the escrow comparison is fair to escrow, ${lang}`, async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto(`/how-it-works?lang=${lang}`);
    for (const line of lines) {
      const cell = page.getByText(line, { exact: true });
      await cell.scrollIntoViewIfNeeded();
      await expect(cell).toBeVisible();
    }
    const wider = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(wider).toBe(0);
  });
}
