// Renders the night sea's still frames (public/sea/*.jpg) from the same shader the site runs
// live (src/components/site/sea/sea-gl.ts), in headless Chromium: one per theme and shape.
// The stills are what reduced motion, the site's pause, no WebGL, weak devices and no-JS show.
//
//   node scripts/render-sea-stills.mjs            write public/sea/
//   node scripts/render-sea-stills.mjs <dir> <t>  write elsewhere, at time t (tuning, frame strips)
import { readFileSync, mkdirSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const here = dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] ?? join(here, "..", "public", "sea");
const times = (process.argv[3] ?? "7.5").split(",").map(Number);
mkdirSync(out, { recursive: true });

const src = stripTypeScriptTypes(
  readFileSync(join(here, "..", "src", "components", "site", "sea", "sea-gl.ts"), "utf8"),
);

// The water's shapes: wide (desktop and tablet, all nine lights) and narrow (phones, five).
const SHAPES = [
  { name: "wide", width: 1600, height: 640, narrow: false },
  { name: "narrow", width: 780, height: 1240, narrow: true },
];

const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader"] });
const page = await browser.newPage();
await page.setContent("<!doctype html><body style='margin:0'><canvas id='c'></canvas></body>");
await page.addScriptTag({ type: "module", content: `${src}\nwindow.createSea = createSea;` });
await page.waitForFunction(() => "createSea" in window);

for (const theme of ["night", "dawn"]) {
  for (const s of SHAPES) {
    for (const t of times) {
      await page.setViewportSize({ width: s.width, height: s.height });
      await page.evaluate(
        ({ theme, s, t }) => {
          const c = document.getElementById("c");
          c.style.width = `${s.width}px`;
          c.style.height = `${s.height}px`;
          c.style.display = "block";
          const sea = window.createSea(c, { allowSoftware: true });
          if (!sea) throw new Error("no WebGL");
          sea.resize(s.width, s.height);
          sea.setTheme(theme);
          sea.setLights(s.narrow);
          sea.draw(t);
        },
        { theme, s, t },
      );
      const suffix = times.length > 1 ? `-${String(t)}` : "";
      await page.locator("#c").screenshot({
        path: join(out, `${theme}-${s.name}${suffix}.jpg`),
        type: "jpeg",
        quality: 80,
      });
    }
  }
}
await browser.close();
console.log(`stills written to ${out}`);
