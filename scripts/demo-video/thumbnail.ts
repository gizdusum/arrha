/**
 * Draws the video's thumbnail, out/thumbnail.png at 1280x720, for the upload page. Arri comes from
 * the running app (`pnpm demo`), so that he looks as he does there.
 */
import { chromium, type Browser } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = join(HERE, "../../apps/web");
const manrope = readFileSync(
  join(WEB, "src/fonts/manrope/manrope-latin-wght-normal.woff2"),
).toString("base64");

/** Arri as the app draws him, on nothing. */
async function drawArri(browser: Browser): Promise<string> {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 3,
    reducedMotion: "reduce",
  });
  await page.goto("http://localhost:3100/design-system/arri");
  const svg = page.locator('svg[data-arri="greeting"]').first();
  await svg.waitFor();
  await svg.evaluate((el) => {
    // A copy, alone on a page without a ground.
    const copy = el.cloneNode(true) as SVGElement;
    copy.id = "thumbnail-arri";
    copy.setAttribute("style", "position:fixed;left:40px;top:40px;width:460px;height:auto");
    document.documentElement.append(copy);
    // Hidden, not removed: the copy still takes its gradients from the first drawing.
    document.body.style.visibility = "hidden";
    document.body.style.setProperty("background", "transparent", "important");
    document.documentElement.style.setProperty("background", "transparent", "important");
  });
  const picture = await page.locator("#thumbnail-arri").screenshot({ omitBackground: true });
  await page.close();
  return picture.toString("base64");
}

// The lower right corner stays empty: YouTube writes the length there.
const html = (arri: string) => `<!doctype html><html><head><style>
  @font-face { font-family: Manrope; font-weight: 200 800;
    src: url(data:font/woff2;base64,${manrope}) format("woff2"); }
  body { margin: 0; width: 1280px; height: 720px; overflow: hidden; position: relative;
    font-family: Manrope, system-ui, sans-serif; color: #f5f5f5; background: #0a0a0a; }
  .words { position: absolute; left: 72px; top: 64px; }
  .name { font-size: 64px; font-weight: 800; letter-spacing: -.045em; }
  .big { margin-top: 44px; font-size: 118px; font-weight: 800; letter-spacing: -.04em; line-height: 1.12; }
  .foot { margin-top: 48px; font-size: 38px; font-weight: 700; color: #a3a3a3; }
  b { font-weight: 800; color: #ffc629; }
  img { position: absolute; right: 44px; top: 100px; width: 460px; }
</style></head><body>
  <img src="data:image/png;base64,${arri}" alt="">
  <div class="words">
    <div class="name">Arrha<b>.</b></div>
    <div class="big">Hold <b>$200</b><br>Charge <b>$140</b><br><b>$60</b> is back</div>
    <div class="foot">Demo with test USDC · Built on Stellar</div>
  </div>
</body></html>`;

mkdirSync(join(HERE, "out"), { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const arri = await drawArri(browser);
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.setContent(html(arri));
await page.evaluate(() => document.fonts.ready);
const file = join(HERE, "out/thumbnail.png");
await page.screenshot({ path: file });
await browser.close();
console.log(`[thumbnail] ${file}`);
