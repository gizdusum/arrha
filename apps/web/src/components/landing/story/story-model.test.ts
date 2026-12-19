import assert from "node:assert/strict";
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
  const taken = amountsAt(BEAT_STARTS[4] ?? 0);
  assert.deepEqual(taken, { wallet: 360, free: 300, held: 60, hotel: 140 });
  assert.deepEqual(amountsAt(1), { wallet: 360, free: 360, held: 0, hotel: 140 });
  // At every frame: what the guest owns is free plus held, and the hotel never gets more than
  // the guest approved.
  for (let p = 0; p <= 1; p += 0.001) {
    const a = amountsAt(p);
    assert.equal(a.wallet, a.free + a.held, `at ${String(p)}`);
    assert.ok(a.hotel <= HOLD && a.hotel <= CAPTURE);
    assert.equal(a.wallet + a.hotel, WALLET);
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

test("Arri starts and ends as the small star", () => {
  for (const layout of [WIDE, NARROW]) {
    assert.ok((track(layout.arri, 0)[2] ?? 1) < 0.2);
    assert.ok((track(layout.arri, 1)[2] ?? 1) < 0.2);
  }
});
