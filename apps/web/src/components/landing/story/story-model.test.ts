import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  BEAT_STARTS,
  BEATS,
  CAPTURE,
  HOLD,
  LINES,
  NARROW,
  POSES,
  WALLET,
  WIDE,
  amountsAt,
  frameVars,
  stageCss,
  beatAt,
  local,
  track,
} from "./story-model.ts";

test("beats run in order and cover the whole scroll", () => {
  assert.equal(BEAT_STARTS.length, BEATS.length);
  assert.equal(POSES.length, BEATS.length);
  assert.equal(LINES.length, BEATS.length);
  for (let i = 1; i < BEAT_STARTS.length; i++) {
    assert.ok((BEAT_STARTS[i] ?? 0) > (BEAT_STARTS[i - 1] ?? 0));
  }
  assert.equal(beatAt(0), 0);
  assert.equal(beatAt(1), BEATS.length - 1);
  assert.equal(local(0, 1), 0);
  assert.equal(local(1, 1), 1);
});

test("the story's amounts: 200 held of 500, 140 taken, 60 back, never more than approved", () => {
  assert.deepEqual(amountsAt(0), { wallet: WALLET, free: WALLET, held: 0, hotel: 0 });
  const held = amountsAt(BEAT_STARTS[3] ?? 0);
  assert.deepEqual(held, { wallet: 500, free: 300, held: 200, hotel: 0 });
  // The 140 has landed; the rest is still held.
  const taken = amountsAt((BEAT_STARTS[3] ?? 0) + 0.5 * (1 - (BEAT_STARTS[3] ?? 0)));
  assert.deepEqual(taken, { wallet: 360, free: 300, held: 60, hotel: 140 });
  assert.deepEqual(amountsAt(1), { wallet: 360, free: 360, held: 0, hotel: 140 });
  // At every frame: what the guest owns is free plus held, and the hotel never gets more than
  // the guest approved.
  for (let p = 0; p <= 1; p += 0.001) {
    const a = amountsAt(p);
    assert.equal(a.wallet, a.free + a.held, `at ${String(p)}`);
    assert.ok(a.hotel <= HOLD && a.hotel <= CAPTURE);
    assert.equal(a.wallet + a.hotel, WALLET);
    // The wallet total is only ever 500 or 360: never a counted figure such as 404.
    assert.ok(a.wallet === WALLET || a.wallet === WALLET - CAPTURE, `wallet ${String(a.wallet)}`);
    assert.ok(a.hotel === 0 || a.hotel === CAPTURE);
    for (const [k, v] of [
      ["wallet", a.wallet],
      ["free", a.free],
      ["held", a.held],
      ["hotel", a.hotel],
    ] as const)
      assert.notEqual(v, 404, `${k} shows 404 at ${String(p)}`);
  }
});

test("scrolling never jumps: every channel moves by small steps", () => {
  for (const layout of [WIDE, NARROW]) {
    for (const keys of [layout.camera, layout.arri]) {
      let prev = track(keys, 0);
      for (let p = 0.001; p <= 1; p += 0.001) {
        const now = track(keys, p);
        now.forEach((v, k) => {
          assert.ok(Math.abs(v - (prev[k] ?? v)) < 1.5, `jump at ${String(p)}`);
        });
        prev = now;
      }
    }
  }
});

test("Arri starts as the small star and ends at the wallet, with the finished scene in full", () => {
  for (const layout of [WIDE, NARROW]) {
    const first = frameVars(0, layout);
    assert.equal(first.sp, 0, "the star is at its place");
    assert.equal(first.morph, 0);
    assert.equal(first.star, 1);
    assert.equal(first.mark, 1, "the wordmark is in full");
    // The night opens over the last frame: Arri, the money and the line stand there.
    const end = frameVars(1, layout);
    assert.equal(end.star, 0);
    for (const k of ["morph", "money", "hotel", "rel", "l3"] as const)
      assert.ok(Math.abs((end[k] ?? 0) - 1) < 1e-6, k);
    assert.equal(end.mark, 0);
  }
});

test("the opening stays short: four beats, and the open bill has time to be read", () => {
  assert.equal(BEATS.length, 4);
  let read = 0;
  for (let p = 0; p <= 1; p += 0.001) if ((frameVars(p, WIDE).l1 ?? 0) > 0.9) read += 0.001;
  // story.css: the story's scroll is 420svh less the screen and the night's stretch, 2.6 screens.
  assert.ok(read * 2.6 > 0.35, `the bill's line stands for ${String(read * 2.6)} screens`);
});

test("the morph is scrubbed: every value moves by small steps both ways", () => {
  const keys = ["sp", "spin", "star", "morph", "unfold", "face", "mark", "money", "ring", "cap"];
  for (const layout of [WIDE, NARROW]) {
    let prev = frameVars(0, layout);
    for (let p = 0.0005; p <= 1; p += 0.0005) {
      const now = frameVars(p, layout);
      for (const k of keys) {
        const step = Math.abs((now[k] ?? 0) - (prev[k] ?? 0));
        // The swap of star for Arri is the one quick cut, covered by the burst of light.
        // The swap and the parts' unfold happen under the burst of light.
        const quick = ["star", "morph", "unfold", "face"].includes(k);
        const limit = quick ? 0.35 : k === "spin" ? 6 : 0.12;
        assert.ok(step <= limit, `${k} jumps ${String(step)} at ${String(p)}`);
      }
      prev = now;
    }
  }
});

test("no figure on screen ever reads 404, at any scroll position", () => {
  const seen = new Set<number>();
  for (let i = 0; i <= 200_000; i++) {
    const a = amountsAt(i / 200_000);
    for (const [k, v] of [
      ["wallet", a.wallet],
      ["free", a.free],
      ["held", a.held],
      ["hotel", a.hotel],
    ] as const) {
      assert.notEqual(v, 404, `${k} at ${String(i / 200_000)}`);
      seen.add(v);
    }
  }
  // The sweep is fine enough to see every counted figure on either side of 404.
  assert.ok(seen.has(403) && seen.has(405));
});

test("story-stage.css is the model's frames (run pnpm gen:story after changing the model)", () => {
  const file = readFileSync(new URL("./story-stage.css", import.meta.url), "utf8");
  assert.equal(file, stageCss());
});
