import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SCENES,
  clockText,
  frameAt,
  guardFigure,
  onStage,
  opened,
  reach,
  readAt,
} from "./night-model.ts";

test("the night only runs forward, from check-in to checkout", () => {
  let last = 0;
  for (let p = 0; p <= 1; p += 0.001) {
    const { clock } = frameAt(p);
    assert.ok(clock >= last, `the clock went back at ${String(p)}`);
    last = clock;
  }
  assert.equal(clockText(frameAt(0).clock), "19:40");
  assert.equal(clockText(frameAt(1).clock), "08:30");
});

test("one scene opens at a time, and every scene has a stretch where it stands alone and reads", () => {
  for (let p = 0; p <= 1; p += 0.001) {
    const moving = SCENES.filter((_, i) => i > 0 && opened(p, i) > 0 && opened(p, i) < 1);
    assert.ok(moving.length <= 1);
    assert.ok(frameAt(p).copy.filter((c) => c > 0).length <= 1, "two scenes speak at once");
  }
  SCENES.forEach((_, i) => {
    const f = frameAt(readAt(i));
    assert.equal(f.active, i);
    assert.equal(f.ring, 0);
    assert.equal(f.copy[i], 1);
  });
});

test("the guard never lets 201 stand", () => {
  assert.deepEqual(guardFigure(0), { value: 200, refused: false });
  assert.equal(guardFigure(0.4).value, 201);
  assert.deepEqual(guardFigure(1), { value: 200, refused: true });
});

test("the ring covers the stage from anywhere on it", () => {
  for (const [w, h] of [
    [390, 844],
    [1440, 900],
  ] as const) {
    const [x, y] = onStage([0.66, 0.55], 16 / 9, w, h);
    const r = reach(x, y, w, h);
    for (const [cx, cy] of [
      [0, 0],
      [w, 0],
      [0, h],
      [w, h],
    ] as const)
      assert.ok(Math.hypot(cx - x, cy - y) <= r + 0.001);
  }
});
