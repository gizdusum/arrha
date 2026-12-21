import assert from "node:assert/strict";
import { test } from "node:test";
import { GHOST_LINES, GHOST_SLOW, ghostLine } from "./ghost-lines.ts";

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
