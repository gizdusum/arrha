/**
 * Builds the demo video from the storyboard and the recorded clips.
 *
 *   node render.ts [--final]
 *
 * --final leaves out optional shots whose clip is missing (Arri's counter scene before it is on
 * the landing) instead of showing a placeholder, and stops if a required shot has no clip.
 *
 * Reads storyboard.ts, clips/run.json and clips/*.webm (from record.ts), plus an optional
 * clips/iphone.json that swaps shots for the owner's iPhone recording:
 *
 *   { "file": "iphone.mov", "shots": { "guest-create": [12.0, 31.5], "approve": [40.0, 52.0] } }
 *
 * A shot set to null there is left out (for example "guard" if it was not recorded on the phone).
 *
 * Writes out/arrha-demo.mp4 (1920x1080, 30 fps, H.264, silent) and out/arrha-demo.srt.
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
import { SHOTS, cues, type ClipName, type Shot } from "./storyboard.ts";

const { values: flags } = parseArgs({ options: { final: { type: "boolean", default: false } } });
const HERE = dirname(fileURLToPath(import.meta.url));
const CLIPS = join(HERE, "clips");
const OUT = join(HERE, "out");
const WORK = join(OUT, "work");
const W = 1920;
const H = 1080;
const FPS = 30;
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

const FONT = `-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif`;
const MONO = `ui-monospace, "SF Mono", Menlo, Consolas, monospace`;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

const page = (body: string, background = "transparent") => `<!doctype html><html><head><style>
  html, body { margin: 0; width: ${String(W)}px; height: ${String(H)}px; background: ${background};
    font-family: ${FONT}; color: #e6edf2; -webkit-font-smoothing: antialiased; overflow: hidden; }
</style></head><body>${body}</body></html>`;

const captionHtml = (text: string) =>
  page(`<div style="position:absolute;left:0;right:0;bottom:64px;text-align:center;">
    <span style="display:inline-block;max-width:1500px;padding:16px 34px;border-radius:16px;
      background:rgba(5,11,18,.86);font-size:46px;font-weight:600;line-height:1.25;
      letter-spacing:-.01em;">${esc(text)}</span></div>`);

const tagHtml = (text: string) =>
  page(`<div style="position:absolute;left:40px;top:36px;padding:10px 18px;border-radius:999px;
    background:rgba(5,11,18,.86);border:1px solid #56708a;font:600 22px ${MONO};
    letter-spacing:.04em;color:#f2a541;text-transform:uppercase;">${esc(text)}</div>`);

const WATER = `background:
  repeating-linear-gradient(to bottom, transparent 0 36px, rgba(143,184,222,.05) 36px 37px),
  radial-gradient(ellipse 80% 50% at 50% -10%, rgba(143,184,222,.12), transparent 70%), #050b12;`;

const wordmark = (size: number) =>
  `<div style="font-size:${String(size)}px;font-weight:800;letter-spacing:-.03em;">Arrha<span style="color:#f2a541">.</span></div>`;

function cardHtml(card: "title" | "honesty" | "outro" | "missing", detail = ""): string {
  const centre = (inner: string) =>
    `<div style="position:absolute;inset:0;${WATER}display:flex;flex-direction:column;
      align-items:center;justify-content:center;gap:28px;text-align:center;">${inner}</div>`;
  const line = (text: string, size = 44, colour = "#93a3b3") =>
    `<div style="font-size:${String(size)}px;color:${colour};max-width:1400px;">${esc(text)}</div>`;
  switch (card) {
    case "title":
      return page(
        centre(
          wordmark(150) +
            line("Card-style holds for USDC", 52, "#e6edf2") +
            line("Demo on Stellar testnet", 34, "#f2a541"),
        ),
      );
    case "honesty":
      return page(
        centre(
          line("What you just saw", 40, "#f2a541") +
            line("Stellar testnet only. Test USDC, no real funds.", 50, "#e6edf2") +
            line("The contracts have not been audited.", 50, "#e6edf2") +
            line("Limitations are listed in docs/LIMITATIONS.md.", 36),
        ),
      );
    case "outro":
      return page(
        centre(
          wordmark(130) +
            line("Built on Stellar", 48, "#e6edf2") +
            line("github.com/gizdusum/arrha", 44, "#f2a541"),
        ),
      );
    case "missing":
      return page(
        centre(
          line("Clip missing", 56, "#f3a39a") +
            detail
              .split("\n")
              .map((d, i) => line(d, i === 0 ? 40 : 30, i === 0 ? "#e6edf2" : "#93a3b3"))
              .join(""),
        ),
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
    merchant: "Scripted run · merchant console · testnet",
    guest: "Scripted run · virtual passkey, no Face ID · testnet",
    iphone: "Real iPhone · Face ID · testnet",
    explorer: "stellar.expert · testnet",
  };
  const label = base[clip];
  const fast = speed >= SPEED_LABEL ? `Sped up ${String(Math.round(speed))}x` : null;
  return [label, fast].filter(Boolean).join(" · ") || null;
}

/** Trim [from, to] of a file and fit it to `seconds`, phone-shaped clips centred in the frame. */
function clipPlan(
  file: string,
  from: number,
  to: number,
  seconds: number,
  phone: boolean,
  clip: ClipName | "iphone",
): Plan {
  const span = Math.max(0.1, to - from);
  const speed = span / seconds;
  const timing =
    speed > 1 ? `setpts=${(1 / speed).toFixed(5)}*(PTS-STARTPTS)` : "setpts=PTS-STARTPTS";
  const frame = phone
    ? `scale=-2:${String(H - 80)},pad=iw+4:ih+4:2:2:color=0x2c3e52,pad=${String(W)}:${String(H)}:(ow-iw)/2:(oh-ih)/2:color=0x050b12`
    : `scale=${String(W)}:${String(H)}:force_original_aspect_ratio=decrease,pad=${String(W)}:${String(H)}:(ow-iw)/2:(oh-ih)/2:color=0x050b12`;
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
    return clipPlan(
      join(CLIPS, iphone.file),
      phoneShot[0],
      phoneShot[1],
      shot.seconds,
      true,
      "iphone",
    );
  }
  if (shot.source.kind === "card") return still(shot.source.card);

  const { clip, from, to } = shot.source;
  const file = join(CLIPS, `${clip}.webm`);
  const markers = run?.markers[clip];
  const a = at(markers, from);
  const b = at(markers, to);
  if (!existsSync(file) || a === null || b === null) {
    return still("missing", `${shot.onScreen}\n${shot.id}: ${clip} ${from} to ${to}`);
  }
  const plan = clipPlan(file, a, b, shot.seconds, clip === "guest", clip);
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
    existsSync(join(CLIPS, `${clip}.webm`)) &&
    at(markers, from) !== null &&
    at(markers, to) !== null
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

  const browser = await chromium.launch();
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
  console.log(`[render] ${video}`);
  console.log(`[render] ${join(OUT, "arrha-demo.srt")}`);
}

await main();
