/**
 * Records the demo clips by driving the real Arrha app on Stellar testnet, on installed Chrome.
 *
 *   node record.ts [--base http://localhost:3100] [--guest virtual|phone] [--only landing|explorer]
 *
 * The story is the app's own guided demo (/app/demo): the front desk on the left, the guest's
 * phone (the real wallet page) on the right, in one continuous take.
 *
 * --guest virtual (default): the script plays both sides. The guest's passkey is a Chromium
 *   virtual authenticator, so there is no Face ID prompt; the render says so on these shots.
 * --guest phone: the script plays the front desk only and shows the demo's QR code. Scan it with
 *   an iPhone (screen recording on), create the wallet and approve with Face ID. The base URL
 *   must be an HTTPS host the phone can open.
 * --only landing|explorer: takes that clip again and merges its markers into clips/run.json, with
 *   no new testnet run.
 *
 * Environment (read here, never written anywhere):
 * - ARRHA_BETA_CODE: only for a build with the beta gate on. The local demo needs none.
 * - ARRHA_HTTP_USER, ARRHA_HTTP_PASSWORD: HTTP authentication in front of the site, if any.
 *
 * Writes clips/<name>.mp4 and clips/run.json (marker times in seconds from each clip's start, the
 * addresses and the transaction links). Clips are git-ignored.
 */
import { chromium, expect, type Browser, type Locator, type Page } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { SCALE, VIEW, chromeArgs, film, sizeWindow, type Film } from "./screen.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIPS = join(HERE, "clips");
const HORIZON = "https://horizon-testnet.stellar.org";
const CHAIN = { timeout: 180_000 };

const { values: args } = parseArgs({
  options: {
    base: { type: "string", default: "http://localhost:3100" },
    guest: { type: "string", default: "virtual" },
    only: { type: "string" },
  },
});
const BASE = args.base.replace(/\/$/, "");
const PHONE_GUEST = args.guest === "phone";
if (!PHONE_GUEST && args.guest !== "virtual") throw new Error("--guest is virtual or phone");
if (args.only !== undefined && !["landing", "explorer"].includes(args.only)) {
  throw new Error("--only takes landing or explorer");
}

const pause = (page: Page, seconds: number) => page.waitForTimeout(seconds * 1000);

async function newPage(browser: Browser): Promise<Page> {
  const { ARRHA_HTTP_USER: username, ARRHA_HTTP_PASSWORD: password } = process.env;
  const context = await browser.newContext({
    viewport: null,
    ...(username && password ? { httpCredentials: { username, password } } : {}),
  });
  // A visible pointer (a screencast has none), and no Next.js dev badge: it is a developer tool.
  await context.addInitScript(() => {
    const start = () => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(
        "nextjs-portal{display:none!important}" +
          "#demo-pointer{position:fixed;left:0;top:0;width:22px;height:22px;margin:-11px 0 0 -11px;" +
          "border-radius:50%;background:rgba(255,255,255,.35);border:2px solid #fff;z-index:2147483647;" +
          "box-shadow:0 0 0 1px rgba(0,0,0,.5);pointer-events:none;opacity:0;transition:opacity .2s;box-sizing:border-box}" +
          // The app dims the side whose turn it is not; whoever is on camera is lit instead.
          "html.film-guest .demo-phone-col,html.film-desk .demo-panel{opacity:1!important}" +
          "html.film-guest .demo-panel,html.film-desk .demo-phone-col{opacity:.55!important}" +
          // Scrolling inside the phone must not drag the page around it along.
          "html.film{overflow:hidden}html.film body{height:100vh;overflow:clip}" +
          "#demo-pointer.on{opacity:1}#demo-pointer.down{background:#ffc629}",
      );
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      const dot = document.createElement("div");
      dot.id = "demo-pointer";
      dot.setAttribute("aria-hidden", "true");
      document.documentElement.append(dot);
      // Chrome's screencast can leave out the last frame of an animation. A speck that is redrawn
      // four times a second, one shade off the ground, makes it send the page again.
      const speck = document.createElement("div");
      speck.setAttribute("aria-hidden", "true");
      speck.style.cssText =
        "position:fixed;right:0;bottom:0;width:2px;height:2px;z-index:2147483647;pointer-events:none";
      document.documentElement.append(speck);
      let shade = false;
      setInterval(() => {
        shade = !shade;
        speck.style.background = shade ? "#0b0b0b" : "#0a0a0a";
      }, 250);
      // It goes after a moment of rest, so that it does not cover what there is to read.
      let rest = 0;
      addEventListener("mousemove", (e) => {
        dot.classList.add("on");
        clearTimeout(rest);
        rest = window.setTimeout(leave, 1300);
        dot.style.transform = `translate(${String(e.clientX)}px,${String(e.clientY)}px)`;
      });
      // One pointer at a time: the page's goes when the mouse enters the phone's frame, and back.
      const leave = () => {
        dot.classList.remove("on");
      };
      document.documentElement.addEventListener("mouseleave", leave);
      addEventListener("mouseover", (e) => {
        if (e.target instanceof HTMLIFrameElement) leave();
      });
      addEventListener("mousedown", () => dot.classList.add("down"));
      addEventListener("mouseup", () => setTimeout(() => dot.classList.remove("down"), 250));
    };
    if (document.readyState === "loading") addEventListener("DOMContentLoaded", start);
    else start();
  });
  const page = await context.newPage();
  await sizeWindow(page);
  return page;
}

/** Passes the beta gate through the site's own door, before filming. Nothing when it is off. */
async function passGate(page: Page): Promise<void> {
  const res = await page.request.get(`${BASE}/api/beta/status`);
  if (!res.ok()) throw new Error(`${BASE}/api/beta/status answered HTTP ${String(res.status())}`);
  if (((await res.json()) as { gate?: boolean }).gate !== true) return;
  const code = process.env.ARRHA_BETA_CODE?.trim();
  if (!code) throw new Error("The beta gate is on. Set ARRHA_BETA_CODE in this terminal only.");
  const unlocked = await page.request.post(`${BASE}/api/beta/unlock`, { data: { code } });
  if (!unlocked.ok()) throw new Error(`The beta code was refused (${String(unlocked.status())}).`);
}

/** Scrolling inside the phone's frame can drag the page around it along: put that back. */
async function stayPut(page: Page): Promise<void> {
  await page.evaluate(() => {
    scrollTo(0, 0);
  });
}

/** Brings a card to the top of the phone, under the wallet's bar. */
async function showCard(page: Page, card: Locator): Promise<void> {
  await card.evaluate((el) => {
    scrollTo({ top: el.getBoundingClientRect().top + scrollY - 76, behavior: "smooth" });
  });
  await stayPut(page);
}

/** Scrolls smoothly to a control that is not well in view: a jump would look like a cut. */
async function reveal(page: Page, target: Locator): Promise<void> {
  const moved = await target.evaluate((el) => {
    const { top, bottom } = el.getBoundingClientRect();
    if (top > 90 && bottom < innerHeight - 40) return false;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    return true;
  });
  if (moved) await pause(page, 0.9);
  await stayPut(page);
}

/** Moves the pointer to a control like a person would, then presses it. */
async function tap(page: Page, target: Locator): Promise<void> {
  await expect(target).toBeEnabled(CHAIN);
  await reveal(page, target);
  await pause(page, 0.3);
  const box = await target.boundingBox();
  if (!box) throw new Error("nothing to press");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 24 });
  await pause(page, 0.35);
  await page.mouse.down();
  await pause(page, 0.08);
  await page.mouse.up();
}

const button = (scope: Page | Locator | ReturnType<Page["frameLocator"]>, name: string | RegExp) =>
  scope.getByRole("button", { name, exact: typeof name === "string" });

async function virtualPasskey(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable", { enableUI: false });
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

async function save(clip: Film, name: string): Promise<Record<string, number>> {
  const { seconds, longestGap, gapAt } = await clip.save(join(CLIPS, `${name}.mp4`));
  console.log(
    `[record] ${name}: ${seconds.toFixed(1)} s, longest still picture ${longestGap.toFixed(1)} s at ${gapAt.toFixed(1)} s`,
  );
  return clip.markers;
}

/** The landing's opening, then its scroll story: approve a limit, pay the real amount. */
async function recordLanding(browser: Browser): Promise<Record<string, number>> {
  const page = await newPage(browser);
  await page.goto(`${BASE}/`, { waitUntil: "load", timeout: 120_000 });
  await pause(page, 4);
  const clip = await film(page, join(CLIPS, "tmp-landing"), SCALE.landing);
  clip.mark("hero");
  await pause(page, 6);
  clip.mark("story");
  // An even scroll by the clock, slower than the shot: the render plays it faster, which gives
  // twice the frames and a smooth picture on a busy machine.
  await page.evaluate(
    ({ distance, ms }) =>
      new Promise<void>((done) => {
        const t0 = performance.now();
        const step = (now: number) => {
          const part = Math.min(1, (now - t0) / ms);
          scrollTo({ top: distance * part, behavior: "instant" });
          if (part < 1) requestAnimationFrame(step);
          else done();
        };
        requestAnimationFrame(step);
      }),
    { distance: 2_250, ms: 28_000 },
  );
  clip.mark("storyEnd");
  await pause(page, 0.5);
  const markers = await save(clip, "landing");
  await page.context().close();
  return markers;
}

/** Lights the side that is on camera. */
async function light(page: Page, side: "guest" | "desk"): Promise<void> {
  await page.evaluate((lit) => {
    const { classList } = document.documentElement;
    classList.add("film");
    classList.toggle("film-guest", lit === "guest");
    classList.toggle("film-desk", lit === "desk");
  }, side);
}

interface Story {
  markers: Record<string, number>;
  wallet: string | null;
  merchant: string | null;
  approve: string | null;
  charge: string | null;
}

async function recordStory(browser: Browser): Promise<Story> {
  const page = await newPage(browser);
  await passGate(page);
  if (!PHONE_GUEST) await virtualPasskey(page);
  // The wallet page is compiled before filming (`pnpm demo` runs the development server).
  await page.goto(`${BASE}/wallet`, { waitUntil: "load", timeout: 120_000 });
  await page.goto(`${BASE}/app/demo`, { waitUntil: "load", timeout: 120_000 });
  const start = button(page, "Start at the front desk");
  await expect(start).toBeEnabled({ timeout: 60_000 });
  await pause(page, 2);

  const clip = await film(page, join(CLIPS, "tmp-story"), SCALE.story);
  await page.mouse.move(VIEW.width / 2, VIEW.height - 40);
  clip.mark("intro");
  await pause(page, 6);
  await tap(page, start);

  // --- The desk asks for $200 (it makes its own testnet account first).
  const ask = button(page, "Ask to hold $200");
  await expect(ask).toBeEnabled({ timeout: 60_000 });
  clip.mark("ask");
  await pause(page, 2.5);
  await tap(page, ask);
  clip.mark("asking");
  await light(page, "desk");
  await expect(page.getByTestId("story-waiting")).toContainText(
    "Waiting for the guest to approve $200",
    CHAIN,
  );
  clip.mark("asked");
  await pause(page, 2.5);

  const phone = page.frameLocator('[data-testid="story-phone"]');
  let wallet: string | null = null;
  let approve: string | null = null;
  const request = phone.getByTestId("wallet-request").first();
  await expect(request).toContainText("$200", { timeout: 60_000 });
  const merchant = await request
    .getByTestId("pays-to")
    .locator("code")
    .first()
    .getAttribute("title", { timeout: 10_000 });
  if (PHONE_GUEST) {
    await tap(page, button(page, "Use a real second phone instead"));
    console.log("[record] Scan the QR code with the iPhone, create the wallet and approve.");
  } else {
    // --- The guest: a passkey wallet, 250 test USDC, one approval.
    await light(page, "guest");
    clip.mark("guest");
    await pause(page, 3);
    await tap(page, button(phone, /^Create wallet with /));
    clip.mark("creating");
    const account = phone.getByTestId("account-details");
    await expect(account).toContainText("Passkey wallet on Stellar testnet", CHAIN);
    clip.mark("created");
    wallet = await account.locator(".address code").first().getAttribute("title");
    await expect(phone.getByTestId("balances")).toContainText("$250", CHAIN);
    clip.mark("funded");
    await pause(page, 3.5);
    clip.mark("review");
    await tap(page, button(phone, "Review and approve"));
    const sheet = phone.getByTestId("approval-sheet");
    await expect(sheet).toBeVisible();
    await pause(page, 4);
    await tap(page, button(sheet, /^Approve with /));
    clip.mark("approving");
    const receipt = phone.getByTestId("receipt").first();
    await expect(receipt).toContainText("Held $200", CHAIN);
    approve = await receipt.getByTestId("tx-link").getAttribute("href", CHAIN);
    await light(page, "guest");
    clip.mark("approved");
    await showCard(page, phone.getByTestId("balances"));
    await expect(phone.getByTestId("balances")).toContainText("$50 free", CHAIN);
    // Once more when the receipt has taken its place above, which pushes the balance down.
    await pause(page, 1.5);
    await showCard(page, phone.getByTestId("balances"));
    await pause(page, 1);
    clip.mark("held");
    await pause(page, 6);

    // --- The guest tries to spend $51 of the $50 that is free.
    clip.mark("send");
    await tap(page, button(phone, "Send USDC"));
    const to = phone.getByLabel("Send to (Stellar address)", { exact: true });
    await expect(to).toBeVisible();
    await reveal(page, to);
    await to.fill(merchant ?? "", { timeout: 10_000 });
    const amount = phone.getByLabel("Send amount ($, test USDC)", { exact: true });
    await tap(page, amount);
    await amount.pressSequentially("51", { delay: 160 });
    await pause(page, 0.6);
    await tap(page, button(phone, "Send"));
    clip.mark("sending");
    const refused = phone.getByTestId("send-refused");
    await expect(refused).toContainText("You can send up to $50", CHAIN);
    await reveal(page, refused);
    clip.mark("sendRefused");
    await pause(page, 4);
    await tap(page, button(phone, "Close"));
    await showCard(page, phone.getByTestId("balances"));
  }

  await light(page, "desk");

  // --- The desk: $201 is refused, then $140 is charged and $60 goes back.
  const box = page.getByTestId("demo-box");
  const over = button(box, "Try to overcharge ($201)");
  await expect(over).toBeEnabled({ timeout: PHONE_GUEST ? 15 * 60_000 : 180_000 });
  await expect(page.getByTestId("story-approved")).toBeVisible(CHAIN);
  clip.mark("deskSees");
  await pause(page, 3);
  clip.mark("over");
  const confirm = page.getByTestId("confirm-action");
  await tap(page, over);
  clip.mark("overAsk");
  await pause(page, 0.8);
  await tap(page, button(page, "Charge $201"));
  await expect(confirm).toBeVisible();
  await pause(page, 2);
  await tap(page, button(confirm, "Charge $201"));
  clip.mark("overSent");
  await expect(page.getByTestId("story-refused")).toContainText(
    "The network said no. Nothing moved.",
    CHAIN,
  );
  clip.mark("overRefused");
  await pause(page, 4);
  clip.mark("charge");
  await tap(page, button(page, "Charge $140 instead"));
  await expect(confirm).toContainText("Charge $140 and release $60 to the guest?");
  await pause(page, 2.5);
  await tap(page, button(confirm, "Charge $140"));
  clip.mark("chargeSent");
  await expect(page.getByTestId("story-charged")).toContainText(
    "$140 charged. $60 went back to the guest.",
    CHAIN,
  );
  clip.mark("charged");
  await pause(page, 5);

  // --- The guest's side of it.
  if (!PHONE_GUEST) {
    await expect(phone.getByTestId("hold-result")).toContainText("$60 back", CHAIN);
    await expect(phone.getByTestId("balances")).toContainText("$110", CHAIN);
    await light(page, "guest");
    await showCard(page, phone.getByTestId("hold-result").first());
    await pause(page, 1);
    clip.mark("back");
    await pause(page, 5);
    clip.mark("free");
    await showCard(page, phone.getByTestId("balances"));
    await pause(page, 6);
  }
  const markers = await save(clip, "story");

  await page.context().close();
  return { markers, wallet, merchant, approve, charge: await chargeOf(wallet, merchant) };
}

/** The $140 transfer of this run, read from Horizon and not from the app being shown. */
async function chargeOf(wallet: string | null, merchant: string | null): Promise<string | null> {
  if (!merchant) return null;
  const res = await fetch(`${HORIZON}/accounts/${merchant}/operations?order=desc&limit=20`);
  const body = (await res.json()) as {
    _embedded: {
      records: {
        transaction_hash: string;
        asset_balance_changes?: { from?: string; to?: string; amount: string }[];
      }[];
    };
  };
  const hit = body._embedded.records.find((op) =>
    op.asset_balance_changes?.some(
      (c) =>
        c.to === merchant && Number(c.amount) === 140 && (wallet === null || c.from === wallet),
    ),
  );
  return hit ? `https://stellar.expert/explorer/testnet/tx/${hit.transaction_hash}` : null;
}

/** The charge on a public explorer that knows nothing of this app. */
async function recordExplorer(browser: Browser, tx: string): Promise<Record<string, number>> {
  const page = await newPage(browser);
  await page.goto(tx, { waitUntil: "load", timeout: 120_000 });
  // The contract call as it is on chain: 140 USDC in units of seven decimals.
  await expect(page.locator("body")).toContainText("1400000000", { timeout: 90_000 });
  await page.evaluate(() => {
    document.body.style.setProperty("zoom", "1.2");
  });
  await pause(page, 3);
  const clip = await film(page, join(CLIPS, "tmp-explorer"), SCALE.explorer);
  clip.mark("charge");
  await pause(page, 14);
  const markers = await save(clip, "explorer");
  await page.context().close();
  return markers;
}

async function main(): Promise<void> {
  mkdirSync(CLIPS, { recursive: true });
  const runFile = join(CLIPS, "run.json");
  // One browser a clip: the device scale belongs to the browser. On the phone route the window is
  // on screen, so the QR code can be scanned.
  const withBrowser = async <T>(scale: number, take: (b: Browser) => Promise<T>): Promise<T> => {
    const browser = await chromium.launch({
      channel: "chrome",
      headless: !PHONE_GUEST,
      args: chromeArgs(scale),
    });
    try {
      return await take(browser);
    } finally {
      await browser.close();
    }
  };
  const landingClip = () => withBrowser(SCALE.landing, recordLanding);
  const explorerClip = (tx: string) =>
    withBrowser(SCALE.explorer, (browser) => recordExplorer(browser, tx));

  if (args.only) {
    if (!existsSync(runFile)) throw new Error("--only needs an earlier clips/run.json");
    const run = JSON.parse(readFileSync(runFile, "utf8")) as {
      charge: string | null;
      markers: Record<string, unknown>;
    };
    run.markers[args.only] =
      args.only === "landing" ? await landingClip() : await explorerClip(run.charge ?? "");
    writeFileSync(runFile, `${JSON.stringify(run, null, 2)}\n`);
    return;
  }
  const landing = await landingClip();
  const { markers: story, ...run } = await withBrowser(SCALE.story, recordStory);
  const markers: Record<string, Record<string, number>> = { landing, story };
  const write = () => {
    const data = {
      mode: PHONE_GUEST ? "phone" : "virtual",
      base: BASE,
      recordedAt: new Date().toISOString(),
      ...run,
      markers,
    };
    writeFileSync(runFile, `${JSON.stringify(data, null, 2)}\n`);
  };
  // Written before the explorer too: the testnet run is the part that must not be lost.
  write();
  console.log(`[record] wallet ${String(run.wallet)}, merchant ${String(run.merchant)}`);
  console.log(`[record] approve ${String(run.approve)}\n[record] charge ${String(run.charge)}`);
  if (!run.charge) throw new Error("no transaction link for the charge");
  markers.explorer = await explorerClip(run.charge);
  write();
}

await main();
