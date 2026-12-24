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
import { BT709, SCALE, VIEW } from "./screen.ts";
import {
  SHOTS,
  VIEWS,
  captions,
  cues,
  timeline,
  type ClipName,
  type Shot,
  type View,
} from "./storyboard.ts";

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
const PICTURE = { width: W, height: 918 };
/** How long the camera takes from one view to the next. */
const MOVE = 1.4;
/** The page with room around it, in CSS pixels, so that a view may look past its edge. */
const STAGE = { width: 2 * PICTURE.width, height: 2 * PICTURE.height };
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

/** "approved+2" → the approved marker plus two seconds; "approved-1" → one second before it. */
function at(markers: Record<string, number> | undefined, ref: string): number | null {
  const [, name, offset] = /^(\w+)([+-][\d.]+)?$/.exec(ref) ?? [];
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
    display:flex;align-items:center;justify-content:center;font-size:56px;font-weight:700;white-space:nowrap;
    letter-spacing:-.01em;">${esc(text)}</div>`);

const tagHtml = (text: string) =>
  page(`<div style="position:absolute;left:28px;top:0;height:${String(TOP)}px;
    display:flex;align-items:center;font:600 26px ${MONO};letter-spacing:.04em;color:${YELLOW};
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
  /** ffmpeg input arguments, one set for each piece of the picture. */
  inputs: string[][];
  /** For each input the filter chain to a 1920x1080 picture; the pieces play one after another. */
  pictures: string[];
  /** The line above the picture, with the piece of the shot it belongs to. */
  tags: { text: string | null; start: number; end: number }[];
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

/** Plays `span` seconds of an input in `frames` frames: faster if longer, held at the end if not. */
function timing(span: number, frames: number): string {
  const speed = Math.max(1, span / (frames / FPS));
  return (
    `setpts=${(1 / speed).toFixed(5)}*(PTS-STARTPTS),fps=${String(FPS)},` +
    `tpad=stop_mode=clone:stop_duration=${String(frames / FPS)},trim=end_frame=${String(frames)}`
  );
}

const onGround = `pad=${String(W)}:${String(H)}:(ow-iw)/2:${String(TOP)}:color=0x0a0a0a,setsar=1`;

/** The whole picture, as large as fits. */
function whole(span: number, frames: number): string {
  const { width, height } = PICTURE;
  return (
    `${timing(span, frames)},scale=${String(width)}:${String(height)}:` +
    `force_original_aspect_ratio=decrease:flags=lanczos,${onGround}`
  );
}

/** The landing fills the width; a strip above and below it is cut. */
function fullWidth(span: number, frames: number): string {
  const { width, height } = PICTURE;
  return `${timing(span, frames)},scale=${String(width)}:-2,crop=${String(width)}:${String(height)},${onGround}`;
}

/** The camera: gliding from one view of the page to another, then standing still. */
function camera(clip: ClipName, span: number, frames: number, from: View, to: View): string {
  const scale = SCALE[clip];
  const stage = [STAGE.width * scale, STAGE.height * scale];
  const [padX, padY] = [(STAGE.width - VIEW.width) / 2, (STAGE.height - VIEW.height) / 2];
  for (const { width } of [from, to]) {
    if (PICTURE.width / width > scale)
      throw new Error(`a view of ${String(width)} px is not sharp`);
  }
  const ease = `(1-pow(1-min(on/${String(MOVE * FPS)},1),2)*(1+2*min(on/${String(MOVE * FPS)},1)))`;
  const mix = (a: number, b: number) =>
    a === b ? String(a) : `(${String(a)}+(${String(b - a)})*${ease})`;
  const width = mix(from.width, to.width);
  const zoom = `${String(STAGE.width)}/${width}`;
  // zoompan's x and y are the top left corner, in pixels of the filmed page.
  const x = `(${mix(from.x, to.x)}+${String(padX)})*${String(scale)}-iw/zoom/2`;
  const y = `(${mix(from.y, to.y)}+${String(padY)})*${String(scale)}-ih/zoom/2`;
  return (
    `${timing(span, frames)},` +
    `pad=${String(stage[0])}:${String(stage[1])}:${String(padX * scale)}:${String(padY * scale)}:color=0x0a0a0a,` +
    `zoompan=z='${zoom}':x='${x}':y='${y}':d=1:s=${String(PICTURE.width)}x${String(PICTURE.height)}:fps=${String(FPS)},` +
    onGround
  );
}

function stillPlan(file: string, seconds: number): Plan {
  return {
    inputs: [["-loop", "1", "-framerate", String(FPS), "-t", String(seconds), "-i", file]],
    pictures: [
      `scale=${String(W)}:${String(H)}:out_range=tv:out_color_matrix=bt709:flags=bicubic+accurate_rnd+full_chroma_int,format=yuv420p,setsar=1`,
    ],
    tags: [],
  };
}

/** Where the camera was left, so that the next beat of the same clip starts from there. */
let last: { clip: ClipName; view: View } | null = null;

async function planShot(shot: Shot, index: number, p: Page): Promise<Plan> {
  const still = (card: Parameters<typeof cardHtml>[0], detail = "") =>
    png(p, cardHtml(card, detail), join(WORK, `card-${String(index)}.png`), true).then((f) =>
      stillPlan(f, shot.seconds),
    );

  const phoneShot = iphone?.shots[shot.id];
  if (iphone && phoneShot && existsSync(join(CLIPS, iphone.file))) {
    const [from, to] = phoneShot;
    const span = to - from;
    const file = join(CLIPS, iphone.file);
    return {
      inputs: [["-ss", String(from), "-t", String(span), "-i", file]],
      pictures: [whole(span, Math.round(shot.seconds * FPS))],
      tags: [{ text: tagFor("iphone", span / shot.seconds), start: 0, end: shot.seconds }],
    };
  }
  if (shot.source.kind === "card") return still(shot.source.card);

  const { clip, beats } = shot.source;
  if (!hasClip(shot)) {
    return still("missing", `${shot.onScreen}\n${shot.id}: ${clip}`);
  }
  const file = join(CLIPS, `${clip}.mp4`);
  const markers = run?.markers[clip];
  const plan: Plan = { inputs: [], pictures: [], tags: [] };
  let start = 0;
  for (const b of beats) {
    const from = at(markers, b.from) ?? 0;
    const span = Math.max(0.1, (at(markers, b.to) ?? 0) - from);
    const frames = Math.round(b.seconds * FPS);
    const view = VIEWS[b.view];
    const before = last?.clip === clip ? last.view : view;
    if (before !== view && b.seconds < MOVE) {
      throw new Error(`${shot.id}: a beat of ${String(b.seconds)} s is too short to move in`);
    }
    plan.inputs.push(["-ss", from.toFixed(3), "-t", span.toFixed(3), "-i", file]);
    plan.pictures.push(
      clip === "landing" ? fullWidth(span, frames) : camera(clip, span, frames, before, view),
    );
    last = { clip, view };
    plan.tags.push({ text: tagFor(clip, span / b.seconds), start, end: start + b.seconds });
    start += b.seconds;
    console.log(
      `[render]   ${shot.id}: ${span.toFixed(1)} s in ${String(b.seconds)} s (${(span / b.seconds).toFixed(1)}x), ${b.view}`,
    );
  }
  return plan;
}

async function renderShot(shot: Shot, index: number, p: Page): Promise<string> {
  const plan = await planShot(shot, index, p);
  const overlays: { file: string; start: number; end: number }[] = [];
  for (const [i, { text, start, end }] of plan.tags.entries()) {
    if (!text) continue;
    const file = join(WORK, `tag-${String(index)}-${String(i)}.png`);
    overlays.push({ file: await png(p, tagHtml(text), file), start, end });
  }
  for (const [i, { text, start, end }] of captions(shot).entries()) {
    const file = join(WORK, `cap-${String(index)}-${String(i)}.png`);
    overlays.push({ file: await png(p, captionHtml(text), file), start, end });
  }

  const pieces = plan.pictures.length;
  const inputs = [...plan.inputs.flat(), ...overlays.flatMap((o) => ["-i", o.file])];
  let graph = plan.pictures.map((f, i) => `[${String(i)}:v]${f}[p${String(i)}];`).join("");
  graph += `${plan.pictures.map((_, i) => `[p${String(i)}]`).join("")}concat=n=${String(pieces)}:v=1:a=0[v0]`;
  overlays.forEach((o, i) => {
    graph +=
      `;[${String(i + pieces)}:v]scale=out_range=tv:out_color_matrix=bt709:flags=bicubic+accurate_rnd+full_chroma_int,format=yuva420p[o${String(i)}]` +
      `;[v${String(i)}][o${String(i)}]overlay=0:0:enable='gte(t,${o.start.toFixed(2)})*lt(t,${o.end.toFixed(2)})'[v${String(i + 1)}]`;
  });
  graph += `;[v${String(overlays.length)}]${BT709}[out]`;
  const out = join(WORK, `seg-${String(index).padStart(2, "0")}.mp4`);
  ffmpeg([
    ...inputs,
    ...["-filter_complex", graph, "-map", "[out]"],
    ...["-t", String(shot.seconds), "-r", String(FPS), "-c:v", "libx264", "-preset", "medium"],
    ...["-crf", "18", "-pix_fmt", "yuv420p", "-an", out],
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
  const { clip, beats } = shot.source;
  const markers = run?.markers[clip];
  return (
    existsSync(join(CLIPS, `${clip}.mp4`)) &&
    beats.every((b) => at(markers, b.from) !== null && at(markers, b.to) !== null)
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
