/**
 * Builds the demo video from the storyboard and the recorded clips.
 *
 *   node render.ts [--final]
 *
 * --final leaves out optional shots whose clip is missing (the guest's screens on the phone route
 * when they were not filmed) instead of showing a placeholder, and stops if a required shot has
 * no clip.
 *
 * Reads storyboard.ts, clips/run.json and clips/*.mp4 (from record.ts), plus an optional
 * clips/iphone.json that swaps shots for the owner's iPhone recording:
 *
 *   { "file": "iphone.mov", "shots": { "wallet": [12.0, 31.5], "approve": [40.0, 52.0] } }
 *
 * A shot set to null there is left out (for example "guard" if it was not recorded on the phone).
 *
 * Writes out/arrha-demo.mp4 (1920x1080, 30 fps, H.264, silent), out/arrha-demo.srt and
 * out/stills.png (two frames of every shot, to check the result at a glance).
 *
 * Subtitles are burned in as PNG overlays drawn by Chromium (Playwright), not with ffmpeg's
 * subtitles or drawtext filters: those need ffmpeg built with libass or freetype, which the
 * Homebrew build does not include. Everything here runs on ffmpeg's overlay filter alone.
 * A shot whose clip or markers are missing renders as a labelled placeholder, so a partial set of
 * clips still gives a full-length draft for checking the pacing.
 */
import { chromium, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { SHOTS, cues, timeline, type ClipName, type Shot } from "./storyboard.ts";

const { values: flags } = parseArgs({ options: { final: { type: "boolean", default: false } } });
const HERE = dirname(fileURLToPath(import.meta.url));
const CLIPS = join(HERE, "clips");
const OUT = join(HERE, "out");
const WORK = join(OUT, "work");
const W = 1920;
const H = 1080;
const FPS = 30;
/** The picture sits between a line for the tag and a line for the subtitle, so neither covers it. */
const TOP = 48;
const PICTURE = { width: 1664, height: 936 };
/** Above this speed-up the frame says "sped up". */
const SPEED_LABEL = 1.5;

interface Run {
  mode: "virtual" | "phone";
  wallet?: string | null;
  merchant?: string | null;
  markers: Partial<Record<ClipName, Record<string, number>>>;
}

interface IphoneManifest {
  file: string;
  /** In and out points in seconds; null drops the shot from the video and the subtitles. */
  shots: Record<string, [number, number] | null>;
}

function readJson(path: string): unknown {
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
}

const run = readJson(join(CLIPS, "run.json")) as Run | null;
const iphone = readJson(join(CLIPS, "iphone.json")) as IphoneManifest | null;

function ffmpeg(args: string[]): void {
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], {
    stdio: "inherit",
  });
}

/** "approved+2" → the approved marker plus two seconds. */
function at(markers: Record<string, number> | undefined, ref: string): number | null {
  const [name, offset] = ref.split("+");
  const base = markers?.[name ?? ""];
  return base === undefined ? null : base + Number(offset ?? 0);
}

// ---------- overlays and cards, drawn by Chromium ----------

const manrope = readFileSync(
  join(HERE, "../../apps/web/src/fonts/manrope/manrope-latin-wght-normal.woff2"),
).toString("base64");
const FONT = `Manrope, system-ui, sans-serif`;
const MONO = `ui-monospace, 'SF Mono', Menlo, Consolas, monospace`;
const YELLOW = "#ffc629";
const TEXT = "#f5f5f5";
const MUTED = "#a3a3a3";
const GROUND = "#0a0a0a";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

const page = (body: string, background = "transparent") => `<!doctype html><html><head><style>
  @font-face { font-family: Manrope; font-weight: 200 800;
    src: url(data:font/woff2;base64,${manrope}) format("woff2"); }
  html, body { margin: 0; width: ${String(W)}px; height: ${String(H)}px; background: ${background};
    font-family: ${FONT}; color: ${TEXT}; -webkit-font-smoothing: antialiased; overflow: hidden; }
</style></head><body>${body}</body></html>`;

const captionHtml = (text: string) =>
  page(`<div style="position:absolute;left:0;right:0;bottom:0;height:${String(H - TOP - PICTURE.height)}px;
    display:flex;align-items:center;justify-content:center;font-size:44px;font-weight:700;
    letter-spacing:-.01em;">${esc(text)}</div>`);

const tagHtml = (text: string) =>
  page(`<div style="position:absolute;left:${String((W - PICTURE.width) / 2)}px;top:0;height:${String(TOP)}px;
    display:flex;align-items:center;font:600 21px ${MONO};letter-spacing:.04em;color:${YELLOW};
    text-transform:uppercase;">${esc(text)}</div>`);

const wordmark = (size: number) =>
  `<div style="font-size:${String(size)}px;font-weight:800;letter-spacing:-.045em;line-height:1;">Arrha<span style="color:${YELLOW}">.</span></div>`;

function cardHtml(
  card: "title" | "different" | "honesty" | "outro" | "missing",
  detail = "",
): string {
  const centre = (inner: string) =>
    page(
      `<div style="position:absolute;inset:0 0 96px;display:flex;flex-direction:column;
      align-items:center;justify-content:center;gap:30px;text-align:center;">${inner}</div>`,
      GROUND,
    );
  const line = (text: string, size = 44, colour = MUTED) =>
    `<div style="font-size:${String(size)}px;font-weight:600;color:${colour};max-width:1500px;line-height:1.3;">${esc(text)}</div>`;
  switch (card) {
    case "title":
      return centre(
        wordmark(190) +
          `<div style="font-size:62px;font-weight:700;letter-spacing:-.02em;">Secure the promise,
            <span style="color:${YELLOW}">not the money.</span></div>` +
          line("Card-style holds for USDC. A demo on Stellar testnet.", 36),
      );
    case "different":
      return centre(
        line("Escrow holds exist, on Base and now on Stellar testnet.", 46) +
          line("Arrha's hold leaves the money in the payer's own wallet,", 52, TEXT) +
          line("and it frees itself at the deadline with no transaction.", 52, YELLOW),
      );
    case "honesty":
      return centre(
        line("What you just saw", 40, YELLOW) +
          line("Stellar testnet and test USDC. No real money.", 54, TEXT) +
          line("The contracts have not been audited.", 54, TEXT) +
          line("What is missing is listed in docs/LIMITATIONS.md.", 36),
      );
    case "outro":
      return centre(
        wordmark(160) +
          line("Built on Stellar", 50, TEXT) +
          line("arrha.app", 44, YELLOW) +
          line("github.com/gizdusum/arrha", 44, YELLOW) +
          line("Made by two people in Türkiye", 34),
      );
    case "missing":
      return centre(
        line("Clip missing", 56, "#ff6b6b") +
          detail
            .split("\n")
            .map((d, i) => line(d, i === 0 ? 40 : 30, i === 0 ? TEXT : MUTED))
            .join(""),
      );
  }
}

async function png(p: Page, html: string, file: string, opaque = false): Promise<string> {
  await p.setContent(html);
  await p.screenshot({ path: file, omitBackground: !opaque });
  return file;
}

// ---------- one shot → one segment ----------

interface Plan {
  /** ffmpeg input arguments for the picture. */
  input: string[];
  /** Filter chain from [0:v] to a 1920x1080 picture of exactly the shot's length. */
  picture: string;
  tag: string | null;
}

function tagFor(clip: ClipName | "iphone", speed: number): string | null {
  const base: Record<ClipName | "iphone", string | null> = {
    landing: null,
    story:
      run?.mode === "phone"
        ? "Scripted front desk · Stellar testnet"
        : "Scripted run · virtual passkey, no Face ID or Touch ID · Stellar testnet",
    iphone: "Real iPhone · Face ID · Stellar testnet",
    explorer: "stellar.expert · Stellar testnet",
  };
  const label = base[clip];
  // The landing is an animation the recorder scrolls at its own pace: there is no wait to admit.
  const fast =
    clip !== "landing" && speed >= SPEED_LABEL ? `Sped up ${String(Math.round(speed))}x` : null;
  return [label, fast].filter(Boolean).join(" · ") || null;
}

/** Trim [from, to] of a file and fit it to `seconds`, centred between the tag and the subtitle. */
function clipPlan(
  file: string,
  from: number,
  to: number,
  seconds: number,
  clip: ClipName | "iphone",
): Plan {
  const span = Math.max(0.1, to - from);
  const speed = span / seconds;
  const timing =
    speed > 1 ? `setpts=${(1 / speed).toFixed(5)}*(PTS-STARTPTS)` : "setpts=PTS-STARTPTS";
  const { width, height } = PICTURE;
  const frame =
    `scale=${String(width)}:${String(height)}:force_original_aspect_ratio=decrease:flags=lanczos,` +
    `pad=${String(W)}:${String(H)}:(ow-iw)/2:${String(TOP)}:color=0x0a0a0a`;
  return {
    input: ["-ss", from.toFixed(3), "-t", span.toFixed(3), "-i", file],
    picture: `${timing},fps=${String(FPS)},${frame},tpad=stop_mode=clone:stop_duration=${String(seconds)},trim=duration=${String(seconds)},setsar=1`,
    tag: tagFor(clip, speed),
  };
}

function stillPlan(file: string, seconds: number): Plan {
  return {
    input: ["-loop", "1", "-framerate", String(FPS), "-t", String(seconds), "-i", file],
    picture: `scale=${String(W)}:${String(H)},setsar=1`,
    tag: null,
  };
}

async function planShot(shot: Shot, index: number, p: Page): Promise<Plan> {
  const still = (card: Parameters<typeof cardHtml>[0], detail = "") =>
    png(p, cardHtml(card, detail), join(WORK, `card-${String(index)}.png`), true).then((f) =>
      stillPlan(f, shot.seconds),
    );

  const phoneShot = iphone?.shots[shot.id];
  if (iphone && phoneShot && existsSync(join(CLIPS, iphone.file))) {
    return clipPlan(join(CLIPS, iphone.file), phoneShot[0], phoneShot[1], shot.seconds, "iphone");
  }
  if (shot.source.kind === "card") return still(shot.source.card);

  const { clip, from, to } = shot.source;
  const file = join(CLIPS, `${clip}.mp4`);
  const markers = run?.markers[clip];
  const a = at(markers, from);
  const b = at(markers, to);
  if (!existsSync(file) || a === null || b === null) {
    return still("missing", `${shot.onScreen}\n${shot.id}: ${clip} ${from} to ${to}`);
  }
  const plan = clipPlan(file, a, b, shot.seconds, clip);
  console.log(
    `[render]   ${shot.id}: ${(b - a).toFixed(1)} s of ${clip} in ${String(shot.seconds)} s (${((b - a) / shot.seconds).toFixed(1)}x)`,
  );
  return plan;
}

async function renderShot(shot: Shot, index: number, p: Page): Promise<string> {
  const plan = await planShot(shot, index, p);
  const overlays: { file: string; start: number; end: number }[] = [];
  if (plan.tag) {
    overlays.push({
      file: await png(p, tagHtml(plan.tag), join(WORK, `tag-${String(index)}.png`)),
      start: 0,
      end: shot.seconds,
    });
  }
  const part = shot.seconds / shot.subtitles.length;
  for (const [i, text] of shot.subtitles.entries()) {
    overlays.push({
      file: await png(p, captionHtml(text), join(WORK, `cap-${String(index)}-${String(i)}.png`)),
      start: i * part,
      end: (i + 1) * part,
    });
  }

  const inputs = [...plan.input, ...overlays.flatMap((o) => ["-i", o.file])];
  let graph = `[0:v]${plan.picture}[v0]`;
  overlays.forEach((o, i) => {
    graph += `;[v${String(i)}][${String(i + 1)}:v]overlay=0:0:enable='gte(t,${o.start.toFixed(2)})*lt(t,${o.end.toFixed(2)})'[v${String(i + 1)}]`;
  });
  const out = join(WORK, `seg-${String(index).padStart(2, "0")}.mp4`);
  ffmpeg([
    ...inputs,
    "-filter_complex",
    graph,
    "-map",
    `[v${String(overlays.length)}]`,
    "-t",
    String(shot.seconds),
    "-r",
    String(FPS),
    "-c:v",
    "libx264",
    "-preset",
    "medium",
    "-crf",
    "20",
    "-pix_fmt",
    "yuv420p",
    "-an",
    out,
  ]);
  console.log(`[render] ${String(index + 1)}/${String(ACTIVE.length)} ${shot.id}`);
  return out;
}

// ---------- subtitles file ----------

const srtTime = (s: number) => {
  const ms = Math.round(s * 1000);
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(Math.floor(ms / 3_600_000))}:${p(Math.floor(ms / 60_000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};

/** Whether a shot has its picture: a card, an iPhone span, or a clip with both markers. */
function hasClip(shot: Shot): boolean {
  if (shot.source.kind === "card") return true;
  const phoneShot = iphone?.shots[shot.id];
  if (iphone && phoneShot && existsSync(join(CLIPS, iphone.file))) return true;
  const { clip, from, to } = shot.source;
  const markers = run?.markers[clip];
  return (
    existsSync(join(CLIPS, `${clip}.mp4`)) && at(markers, from) !== null && at(markers, to) !== null
  );
}

/**
 * The storyboard minus the shots iphone.json drops, and for --final minus optional shots that
 * have no clip.
 */
const ACTIVE = SHOTS.filter(
  (s) => iphone?.shots[s.id] !== null && !(flags.final && s.optional && !hasClip(s)),
);

function srt(): string {
  return cues(ACTIVE)
    .map((c, i) => `${String(i + 1)}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`)
    .join("\n");
}

// ---------- main ----------

async function main(): Promise<void> {
  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(WORK, { recursive: true });
  if (!run) console.warn("[render] clips/run.json missing: clip shots render as placeholders.");
  const missing = ACTIVE.filter((s) => !hasClip(s)).map((s) => s.id);
  if (flags.final && missing.length > 0) {
    throw new Error(`--final: no clip for ${missing.join(", ")}. Record them or drop them.`);
  }
  if (missing.length > 0) console.warn(`[render] placeholders for: ${missing.join(", ")}`);
  const total = ACTIVE.reduce((sum, s) => sum + s.seconds, 0);
  console.log(`[render] ${String(ACTIVE.length)} shots, ${String(total)} s`);

  const browser = await chromium.launch({ channel: "chrome" });
  const p = await browser.newPage({ viewport: { width: W, height: H } });
  const segments: string[] = [];
  for (const [i, shot] of ACTIVE.entries()) segments.push(await renderShot(shot, i, p));
  await browser.close();

  const list = join(WORK, "segments.txt");
  writeFileSync(list, segments.map((s) => `file '${s}'`).join("\n"));
  const video = join(OUT, "arrha-demo.mp4");
  ffmpeg([
    "-f",
    "concat",
    "-safe",
    "0",
    "-i",
    list,
    "-c",
    "copy",
    "-movflags",
    "+faststart",
    video,
  ]);
  writeFileSync(join(OUT, "arrha-demo.srt"), srt());
  // Two frames a shot, a quarter and nine tenths of the way in: blank or stuck ones stand out.
  const at = timeline(ACTIVE).flatMap(({ start, end }) =>
    [0.25, 0.9].map((f) => start + (end - start) * f),
  );
  const stills = at.map((t, i) => {
    const file = join(WORK, `still-${String(i).padStart(2, "0")}.png`);
    ffmpeg(["-ss", t.toFixed(2), "-i", video, "-frames:v", "1", "-vf", "scale=640:-1", file]);
    return file;
  });
  const rows = String(Math.ceil(stills.length / 4));
  ffmpeg([
    ...["-i", join(WORK, "still-%02d.png"), "-vf", `tile=4x${rows}:padding=6`, "-frames:v", "1"],
    join(OUT, "stills.png"),
  ]);
  const length = execFileSync(
    "ffprobe",
    ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", video],
    { encoding: "utf8" },
  );
  if (Math.abs(Number(length) - total) > 0.5) {
    throw new Error(
      `the video is ${length.trim()} s and the storyboard ${String(total)} s: a shot is short`,
    );
  }
  console.log(`[render] ${video}`);
  console.log(`[render] ${join(OUT, "stills.png")}`);
  console.log(`[render] ${join(OUT, "arrha-demo.srt")}`);
}

await main();
