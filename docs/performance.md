# Scroll performance

Testers said the landing stutters ("kasma") while scrolling down. This note records how it was
measured, what caused it, what changed, and what is left. The probe is
`apps/web/scripts/perf-scroll.mjs`; the regression check is `apps/web/e2e/scroll-perf.spec.ts`.

## How it is measured

A production build (`NEXT_PUBLIC_ARRHA_BACKEND=mock`, `next start`) and Playwright Chromium, one
run at a time on a shared machine (the load average is printed with every run). Each run loads a
page, waits 2.5 s, then scrolls from the top to the bottom while recording a Chromium trace:

- **desktop**: 1440x900 at 2x, a steady wheel (100 px a tick, about 60 a second) through Lenis;
- **phone**: 375x812 at 3x with touch, native touch flings of about one screen each;
- **-4x**: the same with 4x CPU throttling (a mid-range laptop or phone, roughly);
- **desktop-swgl**: no GPU (SwiftShader WebGL); the sea keeps its still frame there by design.

The GPU profiles use ANGLE on Metal, so the WebGL sea really runs. Recorded per run: rAF frame
times (p50, p95, max; "janky" over 25 ms, "dropped" over 50 ms), long tasks, long animation
frames and their scripts, main-thread time by kind, `Performance.getMetrics` (style recalcs,
layouts), cumulative layout shift, and GPU memory from a memory dump half way down.

```bash
cd apps/web
NEXT_PUBLIC_ARRHA_BACKEND=mock NEXT_DIST_DIR=.next-perf pnpm exec next build
NEXT_PUBLIC_ARRHA_BACKEND=mock NEXT_DIST_DIR=.next-perf pnpm exec next start --port 3190 &
node scripts/perf-scroll.mjs --base http://localhost:3190 --pages / --profiles desktop,phone,desktop-4x,phone-4x,desktop-swgl
```

## Root causes

1. **Custom properties on `<html>` every frame.** The scroll clock's subscribers wrote `--dawn`
   (the night-to-dawn sky) and `--flood-r/x/y` (the proof's amber circle, whose centre follows
   the scroll even while the circle is empty) on the root element. Custom properties inherit,
   so every frame restyled all ~1,040 elements of the landing, 7.2 s of style work in a 15 s
   scroll on desktop and 21.8 s at 4x CPU.
2. **A forced restyle inside the frame.** The flood read `documentElement.clientWidth` every
   frame, right after the other subscribers had written, which forced that whole-page restyle
   in the middle of the animation frame instead of once in the rendering step.
3. **The flood's ink transition on every element.** At the flood's midpoint
   `html[data-flood-switch] :is(body, body *)` gave every element a 320 ms colour transition.
   Each switch (in and out) cost about a dozen whole-page restyles of ~30 ms each: two visible
   hitches, exactly where testers scrolled into the proof.
4. **Smaller ones.** The dawn and the story's glow repainted full-screen gradients each frame
   (their gradients took the scroll and pointer values); the companion rewrote
   `data-arri-travel="home"` every frame at the bottom of the page; Lenis ran on touch-only
   phones, where it leaves scrolling native anyway and only adds a scroll handler.

Checked and not a cause: the WebGL sea (30 fps, about 0.6 ms GPU per frame on desktop, already
off while the flood covers it), the ghost cards' `backdrop-filter` (removing it changed nothing
measurable, with and without a GPU, so it stays), the twinkling stars (opacity, compositor), the
pointer clock (pointer moves only), layout shift (0 everywhere, before and after), and the app
screens `/app`, `/merchant`, `/wallet` (no scroll-linked motion; already smooth).

## What changed

- `--dawn` is written on the sky layer itself, only when it changes, and the dawn is drawn once
  at full strength and faded in with `opacity` (no gradient repaint).
- The flood's properties live on a `.flood-layer` wrapper (`display: contents`), are written
  only when they change, and the circle's centre is not followed while there is no flood; the
  layers are hidden then. The viewport width is measured on resize, not per frame.
- The ink transition covers only what is on screen at the switch: the bar, the pause control,
  the proof and the beta sections.
- The story's glow is two pre-drawn lights moved with transforms.
- The companion writes `data-arri-travel` only when it changes; the close-up steps read the
  window width on resize.
- Lenis is not started on touch-only devices (a tablet with a trackpad or mouse keeps it).

No visual change: screenshots at eight scroll positions on desktop and phone, before and after,
match apart from the twinkle, sea and Arri timing.

## Before and after

Each cell is before → after. The after runs had a higher load average from other work on the
machine, so the after numbers are conservative.

| Page            | Profile      | Frame p95 / max (ms)        | Janky frames (>25 ms) | Dropped (>50 ms) | Long tasks (count, worst ms) | Style recalc (s) | Main thread busy (s) | Load avg      |
| --------------- | ------------ | --------------------------- | --------------------- | ---------------- | ---------------------------- | ---------------- | -------------------- | ------------- |
| `/`             | desktop      | 16.8 / 166.7 → 16.8 / 50    | 23 → 1                | 11 → 0           | 9, 151 → 0, 0                | 7.18 → 1.44      | 9.27 → 2.83          | 4.94 → 13.25  |
| `/`             | phone        | 16.8 / 300 → 16.8 / 50.1    | 26 → 4                | 8 → 1            | 4, 86 → 0, 0                 | 3.16 → 1.01      | 4.37 → 1.93          | 5.11 → 10.62  |
| `/`             | desktop-4x   | 66.7 / 366.7 → 33.2 / 250   | 472 → 41              | 164 → 6          | 246, 339 → 4, 85             | 21.77 → 6.92     | 28.15 → 13.43        | 19.80 → 16.60 |
| `/`             | phone-4x     | 66.7 / 366.7 → 33.4 / 216.7 | 139 → 170             | 60 → 11          | 43, 347 → 6, 106             | 6.16 → 3.59      | 9.22 → 7.18          | 16.32 → 20.12 |
| `/`             | desktop-swgl | 16.8 / 133.3 → 16.7 / 50    | 22 → 6                | 7 → 0            | 8, 118 → 0, 0                | 7.48 → 1.68      | 9.62 → 3.25          | 12.76 → 20.01 |
| `/how-it-works` | desktop      | 16.8 / 183.3 → 16.7 / 33.4  | 10 → 1                | 5 → 0            | 0, 0 → 0, 0                  | 4.32 → 0.54      | 6.79 → 1.99          | 9.29 → 19.35  |
| `/how-it-works` | phone        | 16.8 / 183.2 → 16.7 / 33.4  | 9 → 1                 | 4 → 0            | 0, 0 → 0, 0                  | 2.44 → 0.30      | 4.39 → 1.38          | 8.15 → 15.41  |
| `/use-cases`    | desktop      | 16.7 / 50.1 → 16.8 / 16.8   | 1 → 0                 | 1 → 0            | 0, 0 → 0, 0                  | 0.98 → 0.22      | 1.65 → 0.66          | 9.13 → 14.18  |
| `/use-cases`    | phone        | 16.8 / 33.3 → 16.8 / 16.8   | 1 → 0                 | 0 → 0            | 0, 0 → 0, 0                  | 0.37 → 0.08      | 0.71 → 0.30          | 9.76 → 14.09  |
| `/safety`       | desktop      | 16.7 / 183.4 → 16.8 / 16.8  | 5 → 0                 | 2 → 0            | 0, 0 → 0, 0                  | 3.42 → 0.36      | 5.16 → 1.12          | 11.94 → 11.63 |
| `/safety`       | phone        | 16.8 / 166.8 → 16.8 / 33.4  | 14 → 11               | 2 → 0            | 0, 0 → 0, 0                  | 1.50 → 0.20      | 2.40 → 0.69          | 14.74 → 11.07 |
| `/ledger`       | desktop      | 16.8 / 83.4 → 16.8 / 16.8   | 3 → 0                 | 1 → 0            | 0, 0 → 0, 0                  | 2.07 → 0.32      | 3.22 → 0.95          | 12.54 → 9.32  |
| `/ledger`       | phone        | 16.8 / 49.9 → 16.8 / 33.4   | 15 → 13               | 0 → 0            | 0, 0 → 0, 0                  | 0.96 → 0.12      | 1.58 → 0.50          | 9.98 → 8.20   |
| `/developers`   | desktop      | 16.8 / 83.2 → 16.7 / 16.8   | 2 → 0                 | 1 → 0            | 0, 0 → 0, 0                  | 1.55 → 0.31      | 2.49 → 0.97          | 8.62 → 8.10   |
| `/developers`   | phone        | 16.8 / 50 → 16.8 / 33.4     | 7 → 7                 | 0 → 0            | 0, 0 → 0, 0                  | 0.67 → 0.10      | 1.16 → 0.36          | 8.00 → 7.01   |
| `/faq`          | desktop      | 16.8 / 33.3 → 16.8 / 16.8   | 1 → 0                 | 0 → 0            | 0, 0 → 0, 0                  | 0.72 → 0.16      | 1.25 → 0.48          | 8.08 → 6.16   |
| `/faq`          | phone        | 16.8 / 33.3 → 16.8 / 16.8   | 1 → 0                 | 0 → 0            | 0, 0 → 0, 0                  | 0.20 → 0.07      | 0.44 → 0.22          | 7.69 → 5.91   |
| `/roadmap`      | desktop      | 16.8 / 50 → 16.8 / 16.8     | 1 → 0                 | 0 → 0            | 0, 0 → 0, 0                  | 0.80 → 0.25      | 1.36 → 0.74          | 7.71 → 6.82   |
| `/roadmap`      | phone        | 16.8 / 33.3 → 16.8 / 33.4   | 2 → 3                 | 0 → 0            | 0, 0 → 0, 0                  | 0.29 → 0.08      | 0.56 → 0.29          | 6.85 → 6.44   |
| `/brand`        | desktop      | 16.7 / 50 → 16.7 / 16.8     | 1 → 0                 | 0 → 0            | 0, 0 → 0, 0                  | 1.00 → 0.22      | 1.63 → 0.70          | 6.18 → 6.06   |
| `/brand`        | phone        | 16.8 / 33.3 → 16.8 / 16.8   | 1 → 0                 | 0 → 0            | 0, 0 → 0, 0                  | 0.42 → 0.10      | 0.78 → 0.35          | 6.00 → 5.98   |
| `/privacy`      | desktop      | 16.7 / 33.3 → 16.7 / 16.8   | 1 → 0                 | 0 → 0            | 0, 0 → 0, 0                  | 0.79 → 0.20      | 1.34 → 0.63          | 5.75 → 5.51   |
| `/privacy`      | phone        | 16.7 / 33.3 → 16.7 / 16.8   | 2 → 0                 | 0 → 0            | 0, 0 → 0, 0                  | 0.30 → 0.09      | 0.60 → 0.29          | 5.53 → 6.19   |
| `/terms`        | desktop      | 16.8 / 33.3 → 16.8 / 16.8   | 1 → 0                 | 0 → 0            | 0, 0 → 0, 0                  | 0.76 → 0.17      | 1.31 → 0.51          | 5.67 → 5.54   |
| `/terms`        | phone        | 16.7 / 33.3 → 16.8 / 16.8   | 1 → 0                 | 0 → 0            | 0, 0 → 0, 0                  | 0.27 → 0.08      | 0.53 → 0.25          | 6.49 → 5.10   |
| `/app`          | desktop      | 16.7 / 16.8 → 16.8 / 16.8   | 0 → 0                 | 0 → 0            | 0, 0 → 0, 0                  | 0.01 → 0.01      | 0.07 → 0.06          | 9.26 → 4.85   |
| `/app`          | phone        | 16.8 / 16.8 → 16.7 / 16.8   | 0 → 0                 | 0 → 0            | 0, 0 → 0, 0                  | 0.01 → 0.01      | 0.09 → 0.08          | 8.51 → 4.62   |
| `/merchant`     | desktop      | 16.8 / 16.8 → 16.7 / 16.8   | 0 → 0                 | 0 → 0            | 0, 0 → 0, 0                  | 0.00 → 0.00      | 0.02 → 0.03          | 8.07 → 5.05   |
| `/merchant`     | phone        | 16.8 / 33.3 → 16.8 / 33.3   | 1 → 1                 | 0 → 0            | 0, 0 → 0, 0                  | 0.00 → 0.00      | 0.04 → 0.04          | 7.51 → 6.33   |
| `/wallet`       | desktop      | 16.7 / 16.8 → 16.7 / 16.8   | 0 → 0                 | 0 → 0            | 0, 0 → 0, 0                  | 0.00 → 0.00      | 0.02 → 0.02          | 7.51 → 6.33   |
| `/wallet`       | phone        | 16.7 / 16.7 → 16.7 / 16.7   | 0 → 0                 | 0 → 0            | 0, 0 → 0, 0                  | 0.00 → 0.00      | 0.01 → 0.01          | 6.98 → 5.98   |

GPU memory, landing, half way down (after): desktop 75 MB compositor tiles (219 MB in the GPU
process), phone 6 MB (65 MB). Layer counts are not available from headless Chromium over CDP.

## What is left

- At 4x CPU the landing still misses frames now and then inside the story (p95 33 ms): each
  frame restyles the story stage's subtree (its scroll values are inherited custom properties)
  and repaints Arri's SVG pose animations, which Chromium cannot run on the compositor. Moving
  the story's per-frame values from custom properties to direct `transform` and `opacity`
  writes on the few elements that move would take most of that away; it touches the story's
  generated still frames too, so it is a separate change.
- Real devices were not measured: the phone profile is emulation on an Apple M4 Pro, and the
  GPU cost of `backdrop-filter` on a mid-range Android GPU is not represented.

## Regression check

`e2e/scroll-perf.spec.ts` scrolls the landing top to bottom on the dev server and asserts no
style writes on `<html>` while scrolling, under 2.8 restyles per frame on average (2.3 after,
3.2 before), under 250 ms of forced style and layout in animation frames, and no long task over
400 ms. The bounds are loose on purpose, so a loaded machine does not make it flake.
