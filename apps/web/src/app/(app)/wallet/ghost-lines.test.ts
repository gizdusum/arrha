import assert from "node:assert/strict";
import { test } from "node:test";
import { GHOST_LINES, GHOST_SLOW, GHOST_SLOW_MS, ghostElapsed, ghostLine } from "./ghost-lines.ts";

test("the status line says what is happening, and changes once, when the network is slow", () => {
  assert.equal(ghostLine("create", 0), "Setting up your wallet…");
  assert.equal(ghostLine("create", 24_999), "Setting up your wallet…");
  assert.equal(ghostLine("create", 25_000), GHOST_SLOW);
  assert.equal(ghostLine("connect", 0), "Finding your wallet…");
  assert.match(GHOST_SLOW, /Nothing is charged\.$/);
});

test("Android QA, 22 Dec: the wait counts from the passkey's answer, not from the tap", () => {
  const tapped = 1_000;
  const pinDone = tapped + 30_000; // 30 s in the OS passkey sheet
  // While the prompt is open, and right after the PIN: the first line, never the slow note.
  assert.equal(ghostLine("create", ghostElapsed(null, pinDone)), GHOST_LINES.create);
  assert.equal(ghostLine("create", ghostElapsed(pinDone, pinDone + 1_000)), GHOST_LINES.create);
  assert.equal(ghostLine("create", ghostElapsed(pinDone, pinDone + GHOST_SLOW_MS)), GHOST_SLOW);
  assert.equal(ghostElapsed(pinDone, pinDone - 5), 0);
});
