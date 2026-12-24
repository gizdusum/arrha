/** The waiting demo desk asked the testnet node about 44 times a minute (docs/sealed-fixes.md). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readOften } from "./read-often.ts";

test("the waiting desk reads every 3 s for a minute, then every 10 s", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let reads = 0;
  let hidden = false;
  const readsIn = (seconds: number) => {
    const before = reads;
    for (let i = 0; i < seconds; i++) t.mock.timers.tick(1_000);
    return reads - before;
  };
  const poll = readOften(
    () => {
      reads += 1;
    },
    () => hidden,
  );
  assert.equal(reads, 1, "at once");
  for (let i = 0; i < 12; i++) assert.ok(readsIn(5) >= 1, "within 5 s in the first minute");
  assert.equal(readsIn(600), 60, "six a minute from then on");
  hidden = true;
  assert.equal(readsIn(600), 0, "nothing while hidden");
  hidden = false;
  poll.again();
  assert.equal(readsIn(60), 20, "looked at again: a quick minute");
  poll.stop();
  assert.equal(readsIn(60), 0);
});
