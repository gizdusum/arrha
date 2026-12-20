/**
 * Scroll performance probe for the public site and the app screens (docs/performance.md).
 *
 * For each page and profile it loads the page, waits for it to settle, then scrolls from the
 * top to the bottom (a scripted wheel through Lenis on desktop, a native touch fling on the
 * phone) while recording a Chromium performance trace. It prints one JSON line per run:
 *
 * - frames: rAF deltas during the scroll (p50, p95, max) and how many were over 1.5 and 3
 *   frame budgets ("jank" and "dropped");
 * - longTasks: main-thread tasks over 50 ms, with the worst one;
 * - loaf: the long animation frames' worst script sources (where the browser offers them);
 * - main thread time split into scripting, style and layout, paint and composite;
 * - gpuMem: the compositor's tile and resource memory (cc) and the GPU process's totals, from
 *   a memory dump taken half way down (headless Chromium reports no layer tree over CDP);
 * - Performance.getMetrics deltas (LayoutCount, RecalcStyleCount, ScriptDuration, ...).
 *
 * Usage (a production build on a local port; run one at a time on a shared machine):
 *   node scripts/perf-scroll.mjs --base http://localhost:3190 [--pages /,/safety]
 *     [--profiles desktop,phone,desktop-4x,phone-4x,desktop-swgl] [--trace-dir DIR]
 *
 * Profiles: desktop is 1440x900, mac1512 is 1512x982 and mac1728 is 1728x1117 (MacBook
 * sizes), all at 2x; phone is 375x812 at 3x with touch. "-trackpad" scrolls like a Mac trackpad
 * (many small wheel deltas, then a decaying momentum tail) instead of steady 100 px ticks;
 * "-4x" adds 4x CPU throttling; "-swgl" runs without the GPU (SwiftShader WebGL).
 * The GPU profiles use ANGLE on Metal (macOS); elsewhere pass --gpu-args.
 *
 * --engine webkit runs Playwright's WebKit (Safari's engine) instead. WebKit has no CDP, so
 * only the in-page numbers are recorded there: frame times, frames over budget, the sea's
 * draws per second and its drawing buffer, and style writes on <html>. No CPU throttling and
 * no touch flings there either.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, webkit } from "@playwright/test";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const BASE = arg("base", "http://localhost:3190");
const PAGES = arg("pages", "/").split(",");
const PROFILES = arg("profiles", "desktop,phone").split(",");
const TRACE_DIR = arg("trace-dir", "");
const ENGINE = arg("engine", "chromium");
/** For experiments only: CSS added to every page (the context bypasses the CSP for it). */
const INJECT_CSS = arg("inject-css", "");
const GPU_ARGS = arg("gpu-args", "--use-angle=metal,--enable-gpu,--ignore-gpu-blocklist").split(
  ",",
);

const SCRIPTING = new Set([
  "FunctionCall",
  "EvaluateScript",
  "TimerFire",
  "FireAnimationFrame",
  "EventDispatch",
  "v8.compile",
  "v8.evaluateModule",
  "MajorGC",
  "MinorGC",
  "V8.GC_SCAVENGER",
  "RunMicrotasks",
  "FireIdleCallback",
  "ParseHTML",
]);
const STYLE_LAYOUT = new Set([
  "UpdateLayoutTree",
  "RecalcStyle",
  "Layout",
  "InvalidateLayout",
  "ScheduleStyleRecalculation",
  "IntersectionObserverController::computeIntersections",
  "ResizeObserverController::BroadcastObservations",
]);
const PAINT = new Set([
  "PrePaint",
  "Paint",
  "PaintImage",
  "Layerize",
  "UpdateLayer",
  "CompositeLayers",
  "Commit",
  "Decode Image",
  "ImageDecodeTask",
]);

const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  mac1512: { width: 1512, height: 982 },
  mac1728: { width: 1728, height: 1117 },
  phone: { width: 375, height: 812 },
};

function profileOf(name) {
  const base = name.split("-")[0];
  const phone = base === "phone";
  return {
    name: ENGINE === "chromium" ? name : `${ENGINE}:${name}`,
    phone,
    trackpad: name.includes("trackpad"),
    throttle: name.includes("4x") ? 4 : 1,
    gpu: !name.includes("swgl"),
    viewport: VIEWPORTS[base] ?? VIEWPORTS.desktop,
  };
}

/** Sums top-level time per bucket on the renderer's main thread (nested events counted once). */
function summarizeTrace(events, from, to) {
  const main = events.find(
    (e) => e.name === "thread_name" && e.args?.name === "CrRendererMain" && e.ph === "M",
  );
  const pid = main?.pid;
  const tid = main?.tid;
  const out = { scripting: 0, styleLayout: 0, paint: 0, other: 0, longTasks: [] };
  const counted = events
    .filter(
      (e) => e.pid === pid && e.tid === tid && e.ph === "X" && e.ts >= from && e.ts <= to && e.dur,
    )
    .sort((a, b) => a.ts - b.ts || b.dur - a.dur);
  // Per bucket, skip events inside an already counted event of the same thread.
  let openEnd = 0;
  for (const e of counted) {
    if (e.name === "RunTask" && e.dur > 50_000)
      out.longTasks.push({ at: Math.round((e.ts - from) / 1000), ms: Math.round(e.dur / 1000) });
    let bucket = null;
    if (SCRIPTING.has(e.name)) bucket = "scripting";
    else if (STYLE_LAYOUT.has(e.name)) bucket = "styleLayout";
    else if (PAINT.has(e.name)) bucket = "paint";
    if (!bucket) continue;
    if (e.ts < openEnd) continue;
    out[bucket] += e.dur / 1000;
    openEnd = e.ts + e.dur;
  }
  // Compositor/GPU side: raster and GPU tasks anywhere in the trace window.
  out.raster = 0;
  out.gpu = 0;
  for (const e of events) {
    if (e.ph !== "X" || !e.dur || e.ts < from || e.ts > to) continue;
    if (e.name === "RasterTask") out.raster += e.dur / 1000;
    if (e.name === "GPUTask") out.gpu += e.dur / 1000;
  }
  for (const k of ["scripting", "styleLayout", "paint", "raster", "gpu"])
    out[k] = Math.round(out[k]);
  return out;
}

async function run(browser, path, prof) {
  const context = await browser.newContext({
    viewport: prof.viewport,
    deviceScaleFactor: prof.phone ? 3 : 2,
    isMobile: prof.phone,
    hasTouch: prof.phone,
    bypassCSP: Boolean(INJECT_CSS),
  });
  const page = await context.newPage();
  const cdp = ENGINE === "chromium" ? await context.newCDPSession(page) : null;
  await cdp?.send("Performance.enable");
  if (cdp && prof.throttle > 1)
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: prof.throttle });

  // In-page probes: rAF deltas, long tasks, long animation frames, layout shifts.
  await page.addInitScript(() => {
    const w = /** @type {any} */ (window);
    w.__perf = { deltas: [], long: [], loaf: [], cls: 0, on: false, draws: 0, htmlStyle: 0 };
    // The sea's frames: every WebGL draw call while measuring (the sea is the only WebGL).
    for (const C of [globalThis.WebGLRenderingContext, globalThis.WebGL2RenderingContext]) {
      if (!C) continue;
      const draw = C.prototype.drawArrays;
      C.prototype.drawArrays = function (...a) {
        if (w.__perf.on) w.__perf.draws++;
        return draw.apply(this, a);
      };
    }
    document.addEventListener("DOMContentLoaded", () => {
      new MutationObserver((l) => {
        if (w.__perf.on) w.__perf.htmlStyle += l.length;
      }).observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
    });
    let last = 0;
    const loop = (t) => {
      if (w.__perf.on && last) w.__perf.deltas.push(t - last);
      last = t;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    try {
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) if (w.__perf.on) w.__perf.long.push(e.duration);
      }).observe({ type: "longtask", buffered: false });
    } catch {
      // Not offered by this browser.
    }
    try {
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) {
          if (!w.__perf.on) continue;
          w.__perf.loaf.push({
            d: Math.round(e.duration),
            block: Math.round(e.blockingDuration ?? 0),
            style: Math.round(
              e.styleAndLayoutStart ? e.startTime + e.duration - e.styleAndLayoutStart : 0,
            ),
            scripts: (e.scripts ?? []).map((s) => ({
              d: Math.round(s.duration),
              fl: Math.round(s.forcedStyleAndLayoutDuration ?? 0),
              src: `${s.invoker ?? ""} ${(s.sourceURL ?? "").split("/").pop()}:${s.sourceFunctionName ?? ""}`,
            })),
          });
        }
      }).observe({ type: "long-animation-frame", buffered: false });
    } catch {
      // Not offered by this browser.
    }
    try {
      new PerformanceObserver((l) => {
        for (const e of l.getEntries())
          if (!e.hadRecentInput && w.__perf.on) w.__perf.cls += e.value;
      }).observe({ type: "layout-shift", buffered: false });
    } catch {
      // Not offered by this browser.
    }
  });

  await page.goto(BASE + path, { waitUntil: "load" });
  if (INJECT_CSS) await page.addStyleTag({ content: INJECT_CSS });
  await page.waitForTimeout(2500);
  const seaLive = await page.evaluate(
    () => document.querySelector(".bd-sea-live")?.hasAttribute("data-live") ?? null,
  );
  const scrollMax = await page.evaluate(
    () => document.documentElement.scrollHeight - window.innerHeight,
  );

  const metrics = async () =>
    cdp
      ? Object.fromEntries(
          (await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]),
        )
      : {};
  const before = await metrics();
  const traceEvents = [];
  cdp?.on("Tracing.dataCollected", (e) => {
    for (const v of e.value) traceEvents.push(v);
  });
  await cdp?.send("Tracing.start", {
    traceConfig: {
      includedCategories: [
        "devtools.timeline",
        "disabled-by-default-devtools.timeline",
        "disabled-by-default-devtools.timeline.frame",
        "toplevel",
        "blink",
        "cc",
        "gpu",
        "v8",
        "disabled-by-default-memory-infra",
      ],
      memoryDumpConfig: { triggers: [] },
    },
  });
  await page.evaluate(() => {
    /** @type {any} */ (window).__perf.on = true;
  });
  const t0 = Date.now();

  let dumped = false;
  const maybeDump = async (y) => {
    if (dumped || y < scrollMax / 2) return;
    dumped = true;
    await cdp?.send("Tracing.requestMemoryDump").catch(() => {});
  };
  if (prof.phone && cdp) {
    // Native touch flings, as a thumb does: about one screen each, until the bottom.
    for (let i = 0; i < 80; i++) {
      const y = await page.evaluate(() => window.scrollY);
      await maybeDump(y);
      if (y >= scrollMax - 2) break;
      await cdp.send("Input.synthesizeScrollGesture", {
        x: 187,
        y: 600,
        yDistance: -560,
        speed: 1600,
        gestureSourceType: "touch",
        repeatCount: 1,
      });
    }
  } else if (prof.trackpad) {
    // A Mac trackpad: a finger phase of small, growing deltas, then a momentum tail that
    // decays, events about 8 ms apart; a short pause, then the next swipe.
    await page.mouse.move(prof.viewport.width / 2, prof.viewport.height / 2);
    for (let g = 0; g < 120; g++) {
      const deltas = [2, 3, 4, 6, 8, 10, 12, 12, 12, 12];
      for (let v = 40; v > 0.5; v *= 0.94) deltas.push(Math.round(v * 10) / 10);
      for (const dy of deltas) {
        await page.mouse.wheel(0, dy);
        await page.waitForTimeout(8);
      }
      const y = await page.evaluate(() => window.scrollY);
      await maybeDump(y);
      if (y >= scrollMax - 2) break;
      await page.waitForTimeout(120);
    }
    await page.waitForTimeout(600);
  } else {
    // A steady wheel: 100 px a tick, ~60 ticks a second, through the smooth scroller.
    await page.mouse.move(prof.viewport.width / 2, prof.viewport.height / 2);
    for (let i = 0; i < 2000; i++) {
      await page.mouse.wheel(0, 100);
      await page.waitForTimeout(16);
      if (i % 10 === 0) {
        const y = await page.evaluate(() => window.scrollY);
        await maybeDump(y);
        if (y >= scrollMax - 2) break;
      }
    }
    await page.waitForTimeout(600);
  }
  const ms = Date.now() - t0;
  const perf = await page.evaluate(() => {
    const w = /** @type {any} */ (window);
    w.__perf.on = false;
    return w.__perf;
  });

  if (cdp) {
    const done = new Promise((r) => cdp.once("Tracing.tracingComplete", r));
    await cdp.send("Tracing.end");
    await done;
  }
  const after = await metrics();
  // The sea's drawing buffer against its CSS size: the DPR and pixel caps (sea.tsx).
  const sea = await page.evaluate(() => {
    const c = document.querySelector(".bd-sea-live");
    if (!(c instanceof HTMLCanvasElement) || !c.clientWidth) return null;
    return {
      css: `${c.clientWidth}x${c.clientHeight}`,
      buffer: `${c.width}x${c.height}`,
      scale: Math.round((c.width / c.clientWidth) * 100) / 100,
      dpr: window.devicePixelRatio,
    };
  });

  let from = Infinity;
  let to = 0;
  for (const e of traceEvents) {
    if (!e.ts) continue;
    if (e.ts < from) from = e.ts;
    if (e.ts > to) to = e.ts;
  }
  const trace = summarizeTrace(traceEvents, from, to);
  if (TRACE_DIR && cdp) {
    const file = join(TRACE_DIR, `${prof.name}${path.replace(/\//g, "_") || "_root"}.trace.json`);
    writeFileSync(file, JSON.stringify({ traceEvents }));
  }

  // GPU-side memory from the mid-scroll dump: the compositor's tiles and resources (cc) and
  // the GPU process's own totals.
  let ccMB = 0;
  let gpuMB = 0;
  for (const e of traceEvents) {
    if (e.ph === "v" && e.args?.dumps?.allocators) {
      const a = e.args.dumps.allocators;
      const size = (k) =>
        a[k]?.attrs?.size?.value ? parseInt(a[k].attrs.size.value, 16) / 1e6 : 0;
      ccMB = Math.max(ccMB, size("cc/resource_memory"));
      gpuMB = Math.max(
        gpuMB,
        size("gpu/gl") + size("gpu/shared_images") + size("gpu/transfer_cache"),
      );
    }
  }
  const d = perf.deltas.slice().sort((a, b) => a - b);
  const q = (p) =>
    d.length ? Math.round(d[Math.min(d.length - 1, Math.floor(p * d.length))] * 10) / 10 : 0;
  const budget = 1000 / 60;
  const loafTop = new Map();
  for (const f of perf.loaf)
    for (const s of f.scripts) loafTop.set(s.src, (loafTop.get(s.src) ?? 0) + s.d);
  const metric = (k) => Math.round(((after[k] ?? 0) - (before[k] ?? 0)) * 1000) / 1000;
  const result = {
    page: path,
    profile: prof.name,
    load: await loadavg(),
    seaLive,
    sea: sea && { ...sea, fps: Math.round((perf.draws / (ms / 1000)) * 10) / 10 },
    htmlStyleWrites: perf.htmlStyle,
    scrollPx: scrollMax,
    ms,
    frames: {
      n: d.length,
      p50: q(0.5),
      p95: q(0.95),
      max: q(1),
      jank: d.filter((x) => x > budget * 1.5).length,
      dropped: d.filter((x) => x > budget * 3).length,
    },
    longTasks: {
      n: perf.long.length,
      max: Math.round(Math.max(0, ...perf.long)),
      total: Math.round(perf.long.reduce((a, b) => a + b, 0)),
    },
    traceLongTasks: trace.longTasks.length,
    loafFrames: perf.loaf.length,
    loafTop: [...loafTop.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5),
    mainMs: {
      scripting: trace.scripting,
      styleLayout: trace.styleLayout,
      paint: trace.paint,
      raster: trace.raster,
      gpu: trace.gpu,
    },
    gpuMem: { ccMB: Math.round(ccMB), gpuMB: Math.round(gpuMB) },
    metrics: {
      layouts: metric("LayoutCount"),
      styles: metric("RecalcStyleCount"),
      layoutS: metric("LayoutDuration"),
      styleS: metric("RecalcStyleDuration"),
      scriptS: metric("ScriptDuration"),
      taskS: metric("TaskDuration"),
      heapMB: Math.round((after.JSHeapUsedSize ?? 0) / 1e6),
    },
    cls: Math.round(perf.cls * 1000) / 1000,
  };
  await context.close();
  return result;
}

async function loadavg() {
  const { execSync } = await import("node:child_process");
  try {
    return execSync("sysctl -n vm.loadavg").toString().trim().replace(/[{}]/g, "").trim();
  } catch {
    return "";
  }
}

const gpu =
  ENGINE === "webkit"
    ? await webkit.launch()
    : PROFILES.some((p) => !p.includes("swgl"))
      ? await chromium.launch({ args: GPU_ARGS })
      : null;
const soft =
  ENGINE === "chromium" && PROFILES.some((p) => p.includes("swgl"))
    ? await chromium.launch()
    : null;
for (const path of PAGES) {
  for (const name of PROFILES) {
    const prof = profileOf(name);
    const r = await run(prof.gpu ? gpu : soft, path, prof);
    console.log(JSON.stringify(r));
  }
}
await gpu?.close();
await soft?.close();
