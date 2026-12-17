/**
 * Records the demo clips by driving the real Arrha app on Stellar testnet with Playwright.
 *
 *   node record.ts [--base http://localhost:3100] [--guest virtual|phone] [--wallet C...]
 *
 * --guest virtual (default): Playwright plays both sides. The guest is a phone-sized page with a
 *   Chromium virtual authenticator standing in for the passkey, so there is no Face ID prompt; the
 *   render labels these shots as a scripted run.
 * --guest phone: Playwright plays the merchant only. When the hold request is on screen, scan its
 *   QR with the iPhone (screen recording on), create the wallet and approve with Face ID. The
 *   script waits for the hold, then captures and releases. The base URL must be one the phone can
 *   open with passkeys (an HTTPS host name, such as the staging site). If the site sits behind
 *   HTTP authentication, set ARRHA_HTTP_USER and ARRHA_HTTP_PASSWORD in the environment.
 *
 * Writes clips/<name>.webm and clips/run.json (marker times in seconds from each clip's start,
 * plus the wallet and merchant addresses). Clips are git-ignored.
 */
import {
  chromium,
  expect,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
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
  },
});
const BASE = args.base.replace(/\/$/, "");
const PHONE_GUEST = args.guest === "phone";
if (!PHONE_GUEST && args.guest !== "virtual") throw new Error("--guest is virtual or phone");

// Videos are captured at the viewport's CSS size; render.ts scales them up to 1920x1080. A
// 1440x810 desktop keeps the console's text large enough to read in the video.
const DESKTOP = { width: 1440, height: 810 };
const PHONE = { width: 393, height: 852 };

const httpCredentials =
  process.env.ARRHA_HTTP_USER && process.env.ARRHA_HTTP_PASSWORD
    ? { username: process.env.ARRHA_HTTP_USER, password: process.env.ARRHA_HTTP_PASSWORD }
    : undefined;

interface Recorder {
  page: Page;
  context: BrowserContext;
  markers: Record<string, number>;
  mark(name: string): void;
}

/** A recorded context. Times are taken from page creation, which is when its video starts. */
async function recorder(browser: Browser, phone: boolean): Promise<Recorder> {
  const context = await browser.newContext({
    viewport: phone ? PHONE : DESKTOP,
    isMobile: phone,
    hasTouch: phone,
    ...(httpCredentials ? { httpCredentials } : {}),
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
async function type(page: Page, label: string | RegExp, text: string): Promise<void> {
  const field = page.getByLabel(label, { exact: typeof label === "string" });
  await field.fill("");
  await field.pressSequentially(text, { delay: 110 });
}

async function smoothScrollTo(page: Page, selector: string): Promise<void> {
  await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return;
    window.scrollTo({
      top: el.getBoundingClientRect().top + window.scrollY - 40,
      behavior: "smooth",
    });
  }, selector);
  await pause(page, 1.2);
}

async function balances(page: Page): Promise<Record<string, string>> {
  const box = page.getByTestId("balances");
  await expect(box).not.toContainText("…", { timeout: 30_000 });
  const read = async (name: string) =>
    (
      (await box
        .locator(`.balance:has(.balance-label:text-is("${name}")) .balance-value`)
        .textContent()) ?? ""
    ).trim();
  return {
    available: await read("Available"),
    held: await read("Held"),
    total: await read("Total USDC"),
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

async function recordLanding(browser: Browser): Promise<Recorder> {
  const rec = await recorder(browser, false);
  await rec.page.goto(`${BASE}/`);
  await pause(rec.page, 1);
  rec.mark("hero");
  await pause(rec.page, 13); // one full loop of the hold animation
  await smoothScrollTo(rec.page, "section[aria-labelledby=flow-title]");
  rec.mark("flow");
  await pause(rec.page, 12);
  await smoothScrollTo(rec.page, "section[aria-labelledby=uses-title]");
  rec.mark("uses");
  await pause(rec.page, 13);
  await save(rec, "landing");
  return rec;
}

async function main(): Promise<void> {
  mkdirSync(join(CLIPS, "tmp"), { recursive: true });
  // In phone mode the window is on screen, so the owner can scan the request's QR with the iPhone.
  const browser = await chromium.launch({ headless: !PHONE_GUEST });
  const run: Record<string, unknown> = {
    mode: PHONE_GUEST ? "phone" : "virtual",
    base: BASE,
    recordedAt: new Date().toISOString(),
  };
  const markers: Record<string, Record<string, number>> = {};

  // --- Merchant: fresh testnet account, then a 20 USDC hold request for Room 204.
  const m = await recorder(browser, false);
  await m.page.goto(`${BASE}/merchant`);
  await pause(m.page, 1.5);
  m.mark("setupStart");
  await m.page
    .getByRole("button", { name: "Set up testnet merchant account", exact: true })
    .click();
  await expect(m.page.getByText("Ready to receive USDC", { exact: true })).toBeVisible(CHAIN);
  m.mark("setupDone");
  const merchant = await m.page.locator(".account .address").first().getAttribute("title");
  run.merchant = merchant;
  await type(m.page, "Reference", "Room 204");
  await type(m.page, "Amount (USDC)", "20");
  await m.page.getByRole("combobox").selectOption({ label: "1 hour (demo)" });
  await pause(m.page, 0.6);
  await m.page.getByRole("button", { name: "Create hold request", exact: true }).click();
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
    const guest = await recorder(browser, true);
    g = guest;
    await virtualPasskey(g.page);
    await g.page.goto(link);
    await expect(
      g.page.getByRole("heading", { name: "A merchant is asking for a hold" }),
    ).toBeVisible();
    g.mark("open");
    await pause(g.page, 2.5);
    g.mark("createStart");
    await g.page.getByRole("button", { name: "Create wallet with passkey", exact: true }).click();
    await expect(g.page.getByText("Passkey · testnet", { exact: true })).toBeVisible(CHAIN);
    g.mark("created");
    run.wallet = await g.page.locator(".account .address").first().getAttribute("title");
    await expect(g.page.getByText(/50 test USDC are on the way/)).toBeVisible(CHAIN);
    await expect
      .poll(async () => (await guest.page.reload(), (await balances(guest.page)).total), {
        timeout: 120_000,
        intervals: [3_000],
      })
      .toBe("50.00");
    g.mark("funded");
    const request = g.page.getByTestId("wallet-request").first();
    await centre(request);
    await pause(g.page, 2);
    g.mark("approveStart");
    await request.getByRole("button", { name: "Approve hold", exact: true }).click();
    await expect(
      g.page.getByRole("heading", { name: "Active holds (1)", exact: true }),
    ).toBeVisible(CHAIN);
    g.mark("approved");
    await centre(g.page.getByTestId("balances"));
    await pause(g.page, 5);
    g.mark("sendStart");
    await centre(g.page.getByLabel(/^To/));
    await g.page.getByLabel(/^To/).fill(merchant ?? "");
    await type(g.page, "Send amount (USDC)", "31");
    await g.page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(g.page.getByTestId("action-error")).toContainText("held for a merchant");
    g.mark("sendRefused");
    await pause(g.page, 3);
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
  await pause(m.page, 2.5);

  // Partial capture: 5 of 20, the rest stays held.
  m.mark("captureStart");
  await type(m.page, "Capture amount (USDC)", "5");
  await hold.getByRole("checkbox", { name: "Release the rest" }).uncheck();
  await hold.getByRole("button", { name: "Capture", exact: true }).click();
  await expect(hold).toContainText("captured 5.00", CHAIN);
  m.mark("captured");
  await pause(m.page, 2);

  // Over-capture: 16 of the 15 left. Refused, nothing moves.
  await expect(hold.getByTestId("verification")).toContainText("Verified on chain", CHAIN);
  m.mark("overStart");
  await type(m.page, "Capture amount (USDC)", "16");
  await hold.getByRole("button", { name: "Capture", exact: true }).click();
  await expect(hold.getByTestId("action-error")).toContainText("larger than what is left", CHAIN);
  m.mark("overRefused");
  await pause(m.page, 3);

  // Release the other 15.
  m.mark("releaseStart");
  await hold.getByRole("button", { name: "Release all", exact: true }).click();
  await expect(
    m.page.getByTestId("merchant-hold").filter({ hasText: "Room 204" }).first(),
  ).toContainText("Released", CHAIN);
  m.mark("released");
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
    await pause(g.page, 3);
    await save(g, "guest");
    markers.guest = g.markers;
  }

  // --- stellar.expert: the guest wallet's calls (deploy, faucet, hold, capture). Its index trails
  // the ledger, so give it time first. Release is a call on the policy, so it is not listed here.
  const wallet = (run.wallet as string | null | undefined) ?? args.wallet ?? null;
  run.wallet = wallet;
  await new Promise((r) => setTimeout(r, 45_000));
  const x = await recorder(browser, false);
  await x.page.goto(
    wallet
      ? `https://stellar.expert/explorer/testnet/contract/${wallet}`
      : `https://stellar.expert/explorer/testnet/account/${merchant ?? ""}`,
  );
  await pause(x.page, 4);
  x.mark("wallet");
  await pause(x.page, 5);
  await x.page.mouse.wheel(0, 380);
  await pause(x.page, 9);
  await save(x, "explorer");
  markers.explorer = x.markers;

  markers.landing = (await recordLanding(browser)).markers;

  await browser.close();
  run.markers = markers;
  writeFileSync(join(CLIPS, "run.json"), `${JSON.stringify(run, null, 2)}\n`);
  console.log(`[record] wallet ${String(wallet)}, merchant ${String(merchant)}`);
  console.log(`[record] clips and run.json in ${CLIPS}`);
}

await main();
