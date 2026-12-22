import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// The passkey card only shows on a testnet build, so the offline e2e run cannot open it.
test("a cancelled passkey is explained above the buttons, where a phone shows it", () => {
  const source = readFileSync(new URL("./guest-wallet.tsx", import.meta.url), "utf8");
  const card = source.slice(source.indexOf("A test wallet that opens with your phone"));
  const error = card.indexOf("<ActionError");
  assert.ok(error > 0, "the card shows its error");
  assert.ok(error < card.indexOf("onClick={wallet.create}"), "above the create button");
});
