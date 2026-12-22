import assert from "node:assert/strict";
import { test } from "node:test";
import { GHOST_LINES, GHOST_SLOW, GHOST_SLOW_MS, ghostElapsed, ghostLine } from "./ghost-lines.ts";

test("Arri's line moves on every 4 s, holds the last one, then says the network is slow", () => {
  assert.equal(ghostLine("create", 0), "Arri is setting up your wallet…");
  assert.equal(ghostLine("create", 3_999), "Arri is setting up your wallet…");
  assert.equal(ghostLine("create", 4_000), "Building your wallet. Hang tight!");
  assert.equal(ghostLine("create", 8_000), "Almost there…");
  assert.equal(ghostLine("create", 24_999), "Almost there…");
  assert.equal(ghostLine("create", 25_000), GHOST_SLOW);
  assert.equal(ghostLine("connect", 0), "Arri is finding your wallet…");
  assert.match(GHOST_SLOW, /Nothing is charged\.$/);
  // Short lines only: one line on a 390 px phone at the ghost's size.
  for (const l of [...GHOST_LINES.create, ...GHOST_LINES.connect]) assert.ok(l.length <= 34, l);
});

test("Android QA, 22 Dec: the wait counts from the passkey's answer, not from the tap", () => {
  const tapped = 1_000;
  const pinDone = tapped + 30_000; // 30 s in the OS passkey sheet
  // While the prompt is open, and right after the PIN: the first line, never the slow note.
  assert.equal(ghostLine("create", ghostElapsed(null, pinDone)), GHOST_LINES.create[0]);
  assert.equal(ghostLine("create", ghostElapsed(pinDone, pinDone + 1_000)), GHOST_LINES.create[0]);
  assert.equal(ghostLine("create", ghostElapsed(pinDone, pinDone + GHOST_SLOW_MS)), GHOST_SLOW);
  assert.equal(ghostElapsed(pinDone, pinDone - 5), 0);
});
