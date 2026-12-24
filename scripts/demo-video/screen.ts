/**
 * Films a page at 1920x1080 through Chrome's own screencast.
 *
 * Playwright's recordVideo writes a low-bitrate VP8 at CSS size, which is soft at 1080p. Here
 * Chrome runs at 4/3 device pixels per CSS pixel, so a 1440x810 page gives 1920x1080 frames, and
 * every frame is kept as a JPEG with its own time. ffmpeg joins them with those times.
 */
import type { CDPSession, Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const VIEW = { width: 1440, height: 810 };
export const SCALE = 4 / 3;
/** The device scale must come from the browser: a context's own is not in the screencast. */
export const CHROME_ARGS = [`--force-device-scale-factor=${String(SCALE)}`, "--hide-scrollbars"];
/** Closest two frames are kept: 30 a second is what the video shows. */
const MIN_GAP = 1 / 32;

export interface Film {
  markers: Record<string, number>;
  mark(name: string): void;
  /** Stops filming and writes the clip. Returns its length and longest gap between frames. */
  save(file: string): Promise<{ seconds: number; longestGap: number; gapAt: number }>;
}

/** Sizes the window so the page itself is VIEW, whatever the browser's own bars take. */
export async function sizeWindow(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const { windowId } = await cdp.send("Browser.getWindowForTarget");
  for (let i = 0; i < 3; i++) {
    const inner = await page.evaluate(() => [innerWidth, innerHeight]);
    const { bounds } = await cdp.send("Browser.getWindowBounds", { windowId });
    const width = (bounds.width ?? 0) + VIEW.width - (inner[0] ?? 0);
    const height = (bounds.height ?? 0) + VIEW.height - (inner[1] ?? 0);
    if (width === bounds.width && height === bounds.height) return;
    await cdp.send("Browser.setWindowBounds", { windowId, bounds: { width, height } });
    await page.waitForTimeout(400);
  }
}

export async function film(page: Page, work: string): Promise<Film> {
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  const cdp: CDPSession = await page.context().newCDPSession(page);
  const frames: { file: string; at: number }[] = [];
  let filming = true;
  cdp.on("Page.screencastFrame", (f) => {
    // Chrome can send a frame or two after the stop.
    if (!filming) return;
    cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => undefined);
    const at = f.metadata.timestamp ?? Date.now() / 1000;
    const last = frames.at(-1);
    if (last && at - last.at < MIN_GAP) return;
    const file = join(work, `${String(frames.length).padStart(6, "0")}.jpg`);
    writeFileSync(file, Buffer.from(f.data, "base64"));
    frames.push({ file, at });
  });
  const markers: Record<string, number> = {};
  const wall: Record<string, number> = {};
  await cdp.send("Page.startScreencast", {
    format: "jpeg",
    quality: 92,
    maxWidth: 1920,
    maxHeight: 1080,
  });
  return {
    markers,
    mark(name) {
      wall[name] = Date.now() / 1000;
      console.log(`[record] ${name}`);
    },
    async save(file) {
      const end = Date.now() / 1000;
      filming = false;
      await cdp.send("Page.stopScreencast");
      const start = frames[0]?.at;
      if (start === undefined) throw new Error("the screencast gave no frame");
      for (const [name, at] of Object.entries(wall)) markers[name] = Math.max(0, at - start);
      markers.end = end - start;
      let longestGap = 0;
      let gapAt = 0;
      const lines = frames.flatMap((f, i) => {
        const gap = (frames[i + 1]?.at ?? Math.max(end, f.at + MIN_GAP)) - f.at;
        if (gap > longestGap) {
          longestGap = gap;
          gapAt = f.at - start;
        }
        return [`file '${f.file}'`, `duration ${gap.toFixed(4)}`];
      });
      // ffmpeg's concat ignores the last duration unless the file is named once more: without this
      // a clip that ends on a still picture loses it.
      lines.push(`file '${frames.at(-1)?.file ?? ""}'`);
      const list = join(work, "frames.txt");
      writeFileSync(list, lines.join("\n"));
      execFileSync(
        "ffmpeg",
        [
          ...["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", list],
          ...["-vf", "fps=30,scale=1920:1080,setsar=1", "-c:v", "libx264", "-preset", "veryfast"],
          ...["-crf", "14", "-pix_fmt", "yuv420p", file],
        ],
        { stdio: "inherit" },
      );
      rmSync(work, { recursive: true, force: true });
      return { seconds: end - start, longestGap, gapAt };
    },
  };
}
