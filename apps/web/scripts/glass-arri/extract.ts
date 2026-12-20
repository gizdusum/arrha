// Step 1 of the glass Arri pipeline (scripts/glass-arri/README.md): saves Arri's own drawing, in
// the pose the landing opens with, as arri-idle.svg beside this file. Needs a running dev server:
//   node --experimental-strip-types scripts/glass-arri/extract.ts http://localhost:3100/
import { writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const url = process.argv[2] ?? "http://localhost:3100/";
const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  reducedMotion: "reduce",
});
await page.goto(url, { waitUntil: "networkidle" });
const svg = await page.evaluate(() => {
  const el = document.querySelector(".st-still .st-arri svg.arri");
  if (!el) throw new Error("no story Arri on the page");
  const copy = el.cloneNode(true) as SVGSVGElement;
  copy.querySelectorAll("[style]").forEach((n) => n.removeAttribute("style"));
  copy.removeAttribute("style");
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  copy.setAttribute("width", "500");
  copy.setAttribute("height", "470");
  return copy.outerHTML;
});
await browser.close();
writeFileSync(new URL("./arri-idle.svg", import.meta.url), `${svg}\n`);
console.log(`arri-idle.svg: ${String(svg.length)} bytes`);
