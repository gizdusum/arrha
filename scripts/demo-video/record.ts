/**
 * Records the demo clips by driving the real Arrha app on Stellar testnet with Playwright.
 *
 *   node record.ts [--base http://localhost:3100] [--guest virtual|phone] [--wallet C...]
 *                  [--only landing]
 *
 * --guest virtual (default): Playwright plays both sides. The guest is a phone-sized page with a
 *   Chromium virtual authenticator standing in for the passkey, so there is no Face ID prompt; the
 *   render labels these shots as a scripted run.
 * --guest phone: Playwright plays the merchant only. When the hold request is on screen, scan its
 *   QR with the iPhone (screen recording on), create the wallet and approve with Face ID. The
 *   script waits for the hold, then captures and releases. The base URL must be one the phone can
 *   open with passkeys (an HTTPS host name, such as the staging site).
 * --only landing: records the landing clip alone and merges its markers into an existing
 *   clips/run.json, so the landing can be taken again without a new testnet run.
 *
 * Environment (read here, never written anywhere):
 * - ARRHA_BETA_CODE: a beta code for a build with the beta gate on (staging). The merchant side
 *   unlocks with it through /api/beta/unlock; the guest uses only the request link's own guest
 *   pass, as the iPhone does. Not needed when the gate is off (the local demo).
 * - ARRHA_HTTP_USER, ARRHA_HTTP_PASSWORD: HTTP authentication in front of the site, if any.
 *
 * Writes clips/<name>.webm and clips/run.json (marker times in seconds from each clip's start,
 * the wallet and merchant addresses, and the run's transaction links). Clips are git-ignored.
 */
import {
  chromium,
  expect,
  request as apiRequest,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIPS = join(HERE, "clips");
const CHAIN = { timeout: 180_000 };

const { values: args } = parseArgs({
  options: {
    base: { type: "string", default: "http://localhost:3100" },
    guest: { type: "string", default: "virtual" },
    wallet: { type: "string" },
    only: { type: "string" },
  },
});
const BASE = args.base.replace(/\/$/, "");
const PHONE_GUEST = args.guest === "phone";
if (!PHONE_GUEST && args.guest !== "virtual") throw new Error("--guest is virtual or phone");
if (args.only !== undefined && args.only !== "landing") throw new Error("--only takes landing");

// Videos are captured at the viewport's CSS size; render.ts scales them up to 1920x1080. A
// 1440x810 desktop keeps the console's text large enough to read in the video.
const DESKTOP = { width: 1440, height: 810 };
const PHONE = { width: 393, height: 852 };

const httpCredentials =
  process.env.ARRHA_HTTP_USER && process.env.ARRHA_HTTP_PASSWORD
    ? { username: process.env.ARRHA_HTTP_USER, password: process.env.ARRHA_HTTP_PASSWORD }
    : undefined;

type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;

/**
 * Passes the beta gate once, before any recording starts, and returns the cookie as a storage
 * state for the merchant's context. The code is sent to this site only and never printed.
 * With the gate off (the local demo) it returns undefined and nothing is sent.
 */
async function betaPass(): Promise<StorageState | undefined> {
  const api = await apiRequest.newContext({
    baseURL: BASE,
    ...(httpCredentials ? { httpCredentials } : {}),
  });
  try {
    const status = await api.get("/api/beta/status");
    // 404: a build from before the gate. Any other failure stops here, before anything is
    // filmed: a 401 is most likely the HTTP login in front of the site (ARRHA_HTTP_*).
    if (!status.ok() && status.status() !== 404) {
      const hint =
        status.status() === 401
          ? " The site asks for a login: set ARRHA_HTTP_USER and ARRHA_HTTP_PASSWORD."
          : "";
      throw new Error(`${BASE}/api/beta/status answered HTTP ${String(status.status())}.${hint}`);
    }
    const body = status.ok() ? ((await status.json()) as { gate?: boolean }) : { gate: false };
    if (body.gate !== true) {
      console.log("[record] beta gate: off on this build");
      return undefined;
    }
    const code = process.env.ARRHA_BETA_CODE?.trim();
    if (!code) {
      throw new Error(
        "This build has the beta gate on. Set ARRHA_BETA_CODE in this terminal (not in a file).",
      );
    }
    const res = await api.post("/api/beta/unlock", { data: { code } });
    if (!res.ok()) {
      const reason = ((await res.json().catch(() => ({}))) as { error?: string }).error ?? "";
      throw new Error(`The beta code was refused (HTTP ${String(res.status())}). ${reason}`);
    }
    console.log("[record] beta gate: unlocked for the merchant side");
    return await api.storageState();
  } finally {
    await api.dispose();
  }
}

interface Recorder {
  page: Page;
  context: BrowserContext;
  markers: Record<string, number>;
  mark(name: string): void;
}

/** A recorded context. Times are taken from page creation, which is when its video starts. */
async function recorder(
  browser: Browser,
  phone: boolean,
  storageState?: StorageState,
): Promise<Recorder> {
  const context = await browser.newContext({
    viewport: phone ? PHONE : DESKTOP,
    isMobile: phone,
    hasTouch: phone,
    ...(httpCredentials ? { httpCredentials } : {}),
    ...(storageState ? { storageState } : {}),
    recordVideo: {
      dir: join(CLIPS, "tmp"),
      size: phone ? PHONE : DESKTOP,
    },
  });
  // The Next.js dev-mode indicator is a developer tool, not part of the product.
  await context.addInitScript(() => {
    const hide = () => {
      const style = document.createElement("style");
      style.textContent = "nextjs-portal { display: none !important; }";
      document.head.append(style);
    };
    // The init script can run before <head> exists.
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", hide);
    else hide();
  });
  const page = await context.newPage();
  const t0 = Date.now();
  const markers: Record<string, number> = {};
  return {
    page,
    context,
    markers,
    mark(name) {
      markers[name] = (Date.now() - t0) / 1000;
      console.log(`[record] ${name} ${markers[name].toFixed(1)} s`);
    },
  };
}

async function save(rec: Recorder, name: string): Promise<void> {
  rec.mark("end");
  const video = rec.page.video();
  await rec.context.close();
  if (video) {
    await video.saveAs(join(CLIPS, `${name}.webm`));
    await video.delete();
  }
}

/** Brings an element to the middle of the screen, clear of the captions at the bottom. */
async function centre(locator: Locator): Promise<void> {
  await locator.evaluate((el) => {
    el.scrollIntoView({ block: "center", behavior: "smooth" });
  });
  await new Promise((r) => setTimeout(r, 800));
}

const pause = (page: Page, seconds: number) => page.waitForTimeout(seconds * 1000);

/** Types like a person, so the viewer can read what is entered. */
async function type(field: Locator, text: string): Promise<void> {
  await field.fill("");
  await field.pressSequentially(text, { delay: 110 });
}

/** The guest's balances once they have loaded. The legend leaves Held out while nothing is held. */
async function balances(page: Page): Promise<Record<string, string>> {
  const box = page.getByTestId("balances");
  await expect(box.getByTestId("balance-total")).toHaveText(/\d/, { timeout: 30_000 });
  const read = async (name: string) => {
    const value = box.locator(
      `.hold-bar-legend li:has(.hold-bar-label:text-is("${name}")) .hold-bar-value`,
    );
    return (await value.count()) === 0 ? "0.00" : ((await value.textContent()) ?? "").trim();
  };
  return {
    available: await read("Free"),
    held: await read("Held"),
    total: ((await box.getByTestId("balance-total").textContent()) ?? "").trim(),
  };
}

async function virtualPasskey(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
}

async function href(link: Locator): Promise<string | null> {
  return (await link.count()) > 0 ? link.first().getAttribute("href") : null;
}

// ---------- the landing ----------

/**
 * Where each landing shot looks, most specific first. The landing is being redesigned (design v4:
 * a booking page, then Arri's counter scene), so every shot tries a stable `data-demo-shot` hook
 * first, then today's section ids, and falls back to a scroll position if none is on the page.
 * The run records which one was used (run.json `landing`).
 */
const LANDING: Record<string, { hooks: string[]; fallback: number }> = {
  hero: {
    hooks: ['[data-demo-shot="hero"]', "[data-booking]", ".land-hero", "#hero-title"],
    fallback: 0,
  },
  flow: {
    hooks: [
      '[data-demo-shot="flow"]',
      "section#how",
      "section[aria-labelledby=how-title]",
      "section[aria-labelledby=flow-title]",
    ],
    fallback: 0.3,
  },
  uses: {
    hooks: [
      '[data-demo-shot="uses"]',
      "section#uses",
      "section[aria-labelledby=uses-title]",
      "section#problem",
    ],
    fallback: 0.5,
  },
};

/** Arri's counter scene (design v4); absent until the CounterScene component lands. */
const COUNTER_HOOKS = [
  '[data-demo-shot="arri"]',
  '[data-testid="counter-scene"]',
  "[data-counter-scene]",
  '[data-scene="counter"]',
];

/** The first hook present on the page, or null. */
async function firstHook(page: Page, hooks: string[]): Promise<string | null> {
  for (const hook of hooks) {
    if ((await page.locator(hook).count()) > 0) return hook;
  }
  return null;
}

/** Smoothly scrolls to a hook's top, or to a fraction of the page when no hook is there. */
async function landingGo(page: Page, shot: string): Promise<string> {
  const spec = LANDING[shot];
  if (!spec) throw new Error(`no landing shot ${shot}`);
  const hook = await firstHook(page, spec.hooks);
  await page.evaluate(
    ({ sel, fraction }) => {
      const el = sel ? document.querySelector(sel) : null;
      const top = el
        ? el.getBoundingClientRect().top + window.scrollY - 96
        : (document.documentElement.scrollHeight - window.innerHeight) * fraction;
      window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    },
    { sel: hook, fraction: spec.fallback },
  );
  await pause(page, 1.4);
  const used = hook ?? `scroll ${String(spec.fallback * 100)}%`;
  if (!hook) console.warn(`[record] landing ${shot}: no hook found, used ${used}`);
  return used;
}

/**
 * Arri's four moves: the counter scene is scroll-scrubbed, so scroll through it slowly in four
 * equal steps, pausing on each. Marks arri1..arri4 and arriEnd; nothing when the scene is absent,
 * and the render then shows a labelled placeholder for the shot.
 */
async function landingArri(rec: Recorder): Promise<string | null> {
  const hook = await firstHook(rec.page, COUNTER_HOOKS);
  if (!hook) {
    console.warn("[record] landing arri: no counter scene on this build, shot left out");
    return null;
  }
  const range = await rec.page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const top = el.getBoundingClientRect().top + window.scrollY;
    // A pinned scene is taller than the screen: its scrub runs from its top to its end.
    const length = Math.max(window.innerHeight, el.scrollHeight - window.innerHeight);
    return { top, length };
  }, hook);
  if (!range) return null;
  await rec.page.evaluate((top) => window.scrollTo({ top, behavior: "smooth" }), range.top);
  await pause(rec.page, 1.2);
  for (let move = 1; move <= 4; move++) {
    rec.mark(`arri${String(move)}`);
    // Small wheel steps, so a scroll-scrubbed animation plays rather than jumps.
    const steps = 24;
    for (let i = 0; i < steps; i++) {
      await rec.page.mouse.wheel(0, range.length / 4 / steps);
      await pause(rec.page, 0.08);
    }
    await pause(rec.page, 2.5);
  }
  rec.mark("arriEnd");
  return hook;
}

async function recordLanding(browser: Browser): Promise<{
  markers: Record<string, number>;
  used: Record<string, string | null>;
}> {
  // The landing is public: filmed as a first-time visitor sees it, without the beta cookie.
  const rec = await recorder(browser, false);
  await rec.page.goto(`${BASE}/`);
  await rec.page.mouse.move(DESKTOP.width / 2, DESKTOP.height / 2);
  const used: Record<string, string | null> = {};
  used.hero = await landingGo(rec.page, "hero");
  await pause(rec.page, 1);
  rec.mark("hero");
  await pause(rec.page, 13); // one full loop of the hold animation
  used.arri = await landingArri(rec);
  used.flow = await landingGo(rec.page, "flow");
  rec.mark("flow");
  await pause(rec.page, 12);
  used.uses = await landingGo(rec.page, "uses");
  rec.mark("uses");
  await pause(rec.page, 13);
  await save(rec, "landing");
  return { markers: rec.markers, used };
}

// ---------- the run ----------

async function main(): Promise<void> {
  mkdirSync(join(CLIPS, "tmp"), { recursive: true });
  const runFile = join(CLIPS, "run.json");

  if (args.only === "landing") {
    if (!existsSync(runFile)) throw new Error("--only landing needs an earlier clips/run.json");
    const run = JSON.parse(readFileSync(runFile, "utf8")) as {
      markers: Record<string, unknown>;
      landing?: unknown;
    };
    const browser = await chromium.launch();
    const landing = await recordLanding(browser);
    await browser.close();
    run.markers.landing = landing.markers;
    run.landing = landing.used;
    writeFileSync(runFile, `${JSON.stringify(run, null, 2)}\n`);
    console.log(`[record] landing taken again, run.json updated`);
    return;
  }

  const desk = await betaPass();
  // In phone mode the window is on screen, so the owner can scan the request's QR with the iPhone.
  const browser = await chromium.launch({ headless: !PHONE_GUEST });
  const run: Record<string, unknown> = {
    mode: PHONE_GUEST ? "phone" : "virtual",
    base: BASE,
    recordedAt: new Date().toISOString(),
  };
  const txs: Record<string, string | null> = {};
  const markers: Record<string, Record<string, number>> = {};
  const started = Date.now();

  // --- Merchant: fresh testnet account, then a 20 USDC hold request for Room 204.
  const m = await recorder(browser, false, desk);
  await m.page.goto(`${BASE}/merchant`);
  const setup = m.page.getByRole("button", { name: "Set up the front desk", exact: true });
  await expect(setup).toBeEnabled({ timeout: 30_000 });
  await pause(m.page, 1.5);
  m.mark("setupStart");
  await setup.click();
  const deskAddress = m.page.getByTestId("desk-address").locator(".address code");
  await expect(deskAddress).toBeVisible(CHAIN);
  m.mark("setupDone");
  await pause(m.page, 1.5);
  const merchant = await deskAddress.getAttribute("title");
  run.merchant = merchant;
  m.mark("requestStart");
  await type(m.page.getByLabel("Reference", { exact: true }), "Room 204");
  await type(m.page.getByLabel("Amount (USDC)", { exact: true }), "20");
  await m.page.getByRole("combobox").selectOption({ label: "1 hour (demo)" });
  await pause(m.page, 0.6);
  await m.page.getByRole("button", { name: "Create hold request", exact: true }).click();
  // The link waits for its beta guest pass (none when the gate is off).
  await expect(m.page.getByTestId("share-link")).toHaveValue(/\/wallet\?/, { timeout: 30_000 });
  const link = await m.page.getByTestId("share-link").inputValue();
  m.mark("requestCreated");
  await centre(m.page.getByTestId("share-link"));
  await pause(m.page, 3);

  let g: Recorder | null = null;
  if (PHONE_GUEST) {
    console.log(
      `\n[record] Scan the QR in the browser window with the iPhone, or open:\n  ${link}\n`,
    );
    console.log("[record] Create the wallet, approve the hold with Face ID. Waiting up to 15 min.");
  } else {
    // --- Guest (scripted): opens the link, passkey wallet, faucet, approve, guard refuses.
    // No beta cookie: like the iPhone, the guest gets in with the link's own guest pass.
    const guest = await recorder(browser, true);
    g = guest;
    await virtualPasskey(g.page);
    await g.page.goto(link);
    const preview = g.page.getByTestId("wallet-request").first();
    await expect(preview).toContainText("20.00 USDC", { timeout: 30_000 });
    g.mark("open");
    await pause(g.page, 2.5);
    g.mark("createStart");
    await g.page.getByRole("button", { name: "Create wallet with passkey", exact: true }).click();
    await expect(g.page.getByText("Passkey · testnet", { exact: true })).toBeVisible(CHAIN);
    g.mark("created");
    run.wallet = await g.page.locator(".account .address code").first().getAttribute("title");
    await expect(g.page.getByText(/50 test USDC are on the way/)).toBeVisible(CHAIN);
    await expect
      .poll(async () => (await guest.page.reload(), (await balances(guest.page)).total), {
        timeout: 120_000,
        intervals: [3_000],
      })
      .toBe("50.00");
    await centre(g.page.getByTestId("balances"));
    g.mark("funded");
    await pause(g.page, 3.5);
    const request = g.page.getByTestId("wallet-request").first();
    await centre(request);
    await pause(g.page, 2);
    g.mark("approveStart");
    await request.getByRole("button", { name: "Approve hold", exact: true }).click();
    const receipt = g.page.getByTestId("receipt").first();
    await expect(receipt).toContainText("Held 20.00 USDC", CHAIN);
    await expect(receipt.getByTestId("tx-link")).toHaveCount(1, CHAIN);
    txs.approve = await href(receipt.getByTestId("tx-link"));
    await expect(
      g.page.getByRole("heading", { name: "Active holds (1)", exact: true }),
    ).toBeVisible(CHAIN);
    g.mark("approved");
    await centre(g.page.getByTestId("balances"));
    await pause(g.page, 5);
    g.mark("sendStart");
    await g.page.getByRole("button", { name: "Send USDC", exact: true }).click();
    const to = g.page.getByLabel("Send to (Stellar address)", { exact: true });
    await centre(to);
    await to.fill(merchant ?? "");
    await type(g.page.getByLabel("Send amount (USDC)", { exact: true }), "31");
    await g.page.getByRole("button", { name: "Send", exact: true }).click();
    const refused = g.page.getByTestId("send-refused");
    await expect(refused).toContainText("You can send up to 30.00 USDC.", CHAIN);
    await centre(refused);
    g.mark("sendRefused");
    await pause(g.page, 4.5);
  }

  // --- Merchant: the hold arrives and is verified on chain.
  const hold = m.page.getByTestId("merchant-hold").filter({ hasText: "Room 204" }).first();
  await expect
    .poll(
      async () => {
        await m.page.reload();
        // The holds list loads after the page; give it a moment before reading.
        await hold.waitFor({ timeout: 15_000 }).catch(() => undefined);
        return ((await hold.count()) > 0 && (await hold.textContent())?.includes("Held")) ?? false;
      },
      { timeout: PHONE_GUEST ? 15 * 60_000 : 120_000, intervals: [5_000] },
    )
    .toBe(true);
  await centre(hold);
  m.mark("holdSeen");
  await expect(hold.getByTestId("verification")).toContainText("Verified on chain", CHAIN);
  m.mark("holdVerified");
  await pause(m.page, 5);

  // Partial capture: 5 of 20, the rest stays held.
  m.mark("captureStart");
  await type(hold.getByLabel("Capture amount (USDC)", { exact: true }), "5");
  await hold.getByRole("checkbox", { name: "Release the rest" }).uncheck();
  await hold.getByRole("button", { name: "Capture", exact: true }).click();
  await expect(hold.getByTestId("confirm-action")).toContainText("15.00 stays held");
  await pause(m.page, 1.2);
  await hold.getByRole("button", { name: "Capture 5.00", exact: true }).click();
  await expect(hold).toContainText("captured 5.00 of 20.00", CHAIN);
  m.mark("captured");
  const captureTx = hold.getByTestId("receipt").getByRole("link", { name: /^Transaction / });
  await expect(captureTx).toHaveCount(1, CHAIN);
  txs.capture = await href(captureTx);
  await pause(m.page, 2);

  // Over-capture: 16 of the 15 left. The network refuses it, nothing moves.
  await expect(hold.getByTestId("verification")).toContainText("Verified on chain", CHAIN);
  m.mark("overStart");
  await type(hold.getByLabel("Capture amount (USDC)", { exact: true }), "16");
  await hold.getByRole("button", { name: "Try anyway (will be refused)", exact: true }).click();
  await expect(hold.getByTestId("confirm-action")).toContainText("more than the 15.00 left");
  await pause(m.page, 1.2);
  await hold.getByRole("button", { name: "Capture 16.00", exact: true }).click();
  const over = hold.getByTestId("chain-progress");
  await expect(over).toContainText("larger than what is left of the hold", CHAIN);
  await centre(over);
  m.mark("overRefused");
  await pause(m.page, 3);
  await hold.getByRole("button", { name: "Back", exact: true }).click();
  await expect(hold).toContainText("captured 5.00 of 20.00");

  // Release the other 15.
  m.mark("releaseStart");
  await hold.getByRole("button", { name: "Release all", exact: true }).click();
  await pause(m.page, 1);
  await hold.getByRole("button", { name: "Release 15.00", exact: true }).click();
  const closed = m.page
    .getByTestId("merchant-hold")
    .filter({ hasText: "Captured 5.00 · released 15.00" })
    .first();
  await expect(closed.getByTestId("outcome")).toBeVisible(CHAIN);
  await centre(closed);
  m.mark("released");
  const releaseTx = closed.getByTestId("receipt").getByRole("link", { name: /^Transaction / });
  await expect(releaseTx).toHaveCount(1, CHAIN);
  txs.release = await href(releaseTx);
  await pause(m.page, 3);
  await save(m, "merchant");
  markers.merchant = m.markers;

  // --- Guest: 50 - 5 captured = 45, nothing held.
  if (g) {
    const guest = g;
    g.mark("finalStart");
    await expect
      .poll(async () => (await guest.page.reload(), await balances(guest.page)), {
        timeout: 90_000,
        intervals: [3_000],
      })
      .toEqual({ available: "45.00", held: "0.00", total: "45.00" });
    await centre(g.page.getByTestId("balances"));
    g.mark("finalBalances");
    await pause(g.page, 4.5);
    await save(g, "guest");
    markers.guest = g.markers;
  }
  run.liveSeconds = Math.round((Date.now() - started) / 1000);

  // --- stellar.expert: the guest wallet's calls (deploy, faucet, hold, capture), then the
  // release, which is a call on the policy contract and so has its own transaction page. The
  // explorer's index trails the ledger, so give it time first.
  const wallet = (run.wallet as string | null | undefined) ?? args.wallet ?? null;
  run.wallet = wallet;
  run.txs = txs;
  await new Promise((r) => setTimeout(r, 45_000));
  const x = await recorder(browser, false);
  await x.page.goto(
    wallet
      ? `https://stellar.expert/explorer/testnet/contract/${wallet}`
      : `https://stellar.expert/explorer/testnet/account/${merchant ?? ""}`,
  );
  await pause(x.page, 4);
  x.mark("wallet");
  await pause(x.page, 4);
  await x.page.mouse.move(DESKTOP.width / 2, DESKTOP.height / 2);
  await x.page.mouse.wheel(0, 380);
  await pause(x.page, 5);
  if (txs.release) {
    await x.page.goto(txs.release);
    await pause(x.page, 3);
    x.mark("release");
    await pause(x.page, 5);
  }
  await save(x, "explorer");
  markers.explorer = x.markers;

  const landing = await recordLanding(browser);
  markers.landing = landing.markers;
  run.landing = landing.used;

  await browser.close();
  run.markers = markers;
  writeFileSync(runFile, `${JSON.stringify(run, null, 2)}\n`);
  console.log(`[record] wallet ${String(wallet)}, merchant ${String(merchant)}`);
  for (const [step, url] of Object.entries(txs)) console.log(`[record] ${step} ${String(url)}`);
  console.log(`[record] clips and run.json in ${CLIPS}`);
}

await main();
