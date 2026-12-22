import assert from "node:assert/strict";
import { mock, test } from "node:test";
import {
  ARRI_DELAY_MS,
  ARRI_DONE,
  ARRI_DONE_MS,
  ARRI_LINES,
  ARRI_SHARED,
  ARRI_SLOW,
  ARRI_SLOW_MS,
  ARRI_STEP_MS,
  arriLine,
  arriScript,
  type ArriWorkKind,
} from "./arri-lines.ts";
import {
  beginArriWork,
  clearArriWork,
  endArriBeat,
  openPasskeyPrompt,
  readArriWork,
} from "./arri-work.ts";

const KINDS = Object.keys(ARRI_LINES) as ArriWorkKind[];

test("a new line every 3 s, the last one held, then the calm note after 25 s", () => {
  for (const kind of KINDS) {
    const script = arriScript(kind);
    assert.equal(new Set(script).size, script.length, `${kind} repeats a line`);
    assert.equal(arriLine(kind, 0), ARRI_LINES[kind][0]);
    assert.equal(arriLine(kind, ARRI_STEP_MS - 1), ARRI_LINES[kind][0]);
    assert.equal(arriLine(kind, ARRI_STEP_MS), "Arri is hungry but still working…");
    script.forEach((line, i) => {
      assert.equal(arriLine(kind, i * ARRI_STEP_MS), line);
    });
    assert.equal(arriLine(kind, ARRI_SLOW_MS - 1), "Almost there…");
    assert.equal(arriLine(kind, ARRI_SLOW_MS), ARRI_SLOW[kind]);
    assert.equal(arriLine(kind, 10 * ARRI_SLOW_MS), ARRI_SLOW[kind]);
  }
  assert.equal(arriLine("send", -5), ARRI_LINES.send[0]);
});

test("the slow note never says nothing is charged while money is moving", () => {
  for (const kind of ["charge", "send", "settle"] as const) {
    assert.doesNotMatch(ARRI_SLOW[kind], /nothing/i);
    assert.match(ARRI_SLOW[kind], /No need to/);
  }
  for (const kind of KINDS) assert.match(ARRI_SLOW[kind], /The network is slow right now\./);
});

test("lines are whole, short sentences that fit the bubble", () => {
  const short = [...KINDS.flatMap((k) => [...ARRI_LINES[k], ARRI_DONE[k]]), ...ARRI_SHARED];
  for (const line of short) {
    assert.ok(line.length <= 42, line);
    assert.match(line, /^[A-Z].*[.!…]$/, line);
  }
  assert.equal(Math.max(ARRI_DONE_MS, 700), 700); // the happy beat never lasts longer
});

test("one action: Arri works, then a happy beat only if it was on screen", (t) => {
  t.after(clearArriWork);
  mock.timers.enable({ apis: ["Date"], now: 1_000 });
  t.after(() => {
    mock.timers.reset();
  });
  const quick = beginArriWork("send");
  assert.equal(readArriWork().current?.kind, "send");
  mock.timers.tick(ARRI_DELAY_MS - 1);
  quick.done();
  assert.deepEqual(readArriWork(), { current: null, finished: null });

  const slow = beginArriWork("charge");
  mock.timers.tick(5_000);
  slow.done();
  assert.equal(readArriWork().current, null);
  assert.equal(readArriWork().finished?.kind, "charge");
  slow.fail(); // ended already: nothing changes
  assert.equal(readArriWork().finished?.kind, "charge");
  endArriBeat();
  assert.equal(readArriWork().finished, null);
});

test("a failure leaves at once, without a beat", (t) => {
  t.after(clearArriWork);
  mock.timers.enable({ apis: ["Date"], now: 1_000 });
  t.after(() => {
    mock.timers.reset();
  });
  const w = beginArriWork("approve");
  mock.timers.tick(9_000);
  w.fail();
  assert.deepEqual(readArriWork(), { current: null, finished: null });
});

test("never while a passkey prompt is open, whatever else is running", (t) => {
  t.after(clearArriWork);
  const topup = beginArriWork("topup");
  const signed = openPasskeyPrompt();
  assert.equal(readArriWork().current, null);
  const other = beginArriWork("send");
  assert.equal(readArriWork().current, null);
  signed();
  signed(); // twice is once
  assert.equal(readArriWork().current?.kind, "send");
  other.done(); // another action is still running: no beat over it
  assert.equal(readArriWork().finished, null);
  assert.equal(readArriWork().current?.kind, "topup");
  topup.stop();
  assert.equal(readArriWork().current, null);
});

test("a page change forgets the action; its late answer brings nothing back", () => {
  const w = beginArriWork("release");
  clearArriWork();
  assert.equal(readArriWork().current, null);
  w.done();
  assert.deepEqual(readArriWork(), { current: null, finished: null });
});
