// Step 2 of the glass Arri pipeline (README.md beside this file): renders the glass Arri with
// three.js in headless Chromium (render.html, render.mjs) and writes the hero's images to
// public/hero/. Run from apps/web:
//   node --experimental-strip-types --no-warnings scripts/glass-arri/render.ts
import { createServer } from "node:http";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const OUT = join(ROOT, "public/hero");
const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
};
/** The widths written: 2x for the wide entrance, and one for phones and the reduced still. */
const WIDTHS = [1400, 720];
/** One night glass for both themes: Arri is the night's star, and at dawn a pale glass reads as a
 * ghost. (render.mjs keeps a dawn backdrop for a later try.) */
const THEMES = ["night"] as const;

const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent((req.url ?? "/").split("?")[0] ?? "/"));
  const file = join(ROOT, path);
  if (!file.startsWith(ROOT)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const body = readFileSync(file);
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const address = server.address();
const port = typeof address === "object" && address ? address.port : 0;

const browser = await chromium.launch({
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage();
page.on("console", (m) => console.log(`[page] ${m.text()}`));
page.on("pageerror", (e) => console.error(`[page error] ${e.message}`));
await page.goto(`http://127.0.0.1:${String(port)}/scripts/glass-arri/render.html`);
await page.waitForFunction(() => (window as unknown as { rendererReady?: boolean }).rendererReady);

const svgText = readFileSync(new URL("./arri-idle.svg", import.meta.url), "utf8");
mkdirSync(OUT, { recursive: true });
const preview = process.argv[2];
for (const theme of THEMES) {
  for (const width of WIDTHS) {
    const result = await page.evaluate(
      (args) =>
        (
          window as unknown as {
            renderArri: (a: typeof args) => Promise<{ webp: string; png: string }>;
          }
        ).renderArri(args),
      { svgText, theme, width },
    );
    const webp = Buffer.from(result.webp.split(",")[1] ?? "", "base64");
    const name = `arri-glass-${theme}-${String(width)}.webp`;
    writeFileSync(join(OUT, name), webp);
    console.log(`${name}: ${String(Math.round(webp.length / 1024))} KB`);
    if (preview) {
      writeFileSync(
        join(preview, `arri-glass-${theme}-${String(width)}.png`),
        Buffer.from(result.png.split(",")[1] ?? "", "base64"),
      );
    }
  }
}
await browser.close();
server.close();
