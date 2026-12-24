import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SETUP_KEY, clearSetupMark, deskSetup } from "./desk-setup.ts";

function store() {
  const m = new Map<string, string>();
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

/** A test network with one account, and pages that come and go over the same tab storage. */
function network(session: ReturnType<typeof store> | null) {
  const n = { ready: false, created: 0, done: 0, create: () => Promise.resolve() };
  const page = () =>
    deskSetup({
      address: "GDESK",
      session,
      isReady: () => Promise.resolve(n.ready),
      create: () => {
        n.created += 1;
        return n.create();
      },
      onDone: () => {
        n.done += 1;
      },
    });
  n.create = () => {
    n.ready = true;
    return Promise.resolve();
  };
  return { n, page };
}

test("a plain setup: one account, counted once, no mark left", async () => {
  const s = store();
  const { n, page } = network(s);
  const desk = page();
  assert.equal(desk.interrupted, false);
  assert.equal(await desk.check(), false);
  await desk.setup();
  assert.equal(await desk.check(), true);
  assert.deepEqual([n.created, n.done, s.m.size], [1, 1, 0]);
});

test("a desk that was ready all along is not counted again", async () => {
  const { n, page } = network(store());
  n.ready = true;
  assert.equal(await page().check(), true);
  assert.equal(n.done, 0);
});

test("a reload in the middle is remembered, and finishing makes no second account", async () => {
  const s = store();
  const { n, page } = network(s);
  const finishCreate = n.create;
  n.create = () => new Promise(() => undefined); // the page goes away while it waits
  void page().setup();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(s.m.get(SETUP_KEY), "GDESK", "the public address, never a key");

  const after = page();
  assert.equal(after.interrupted, true);
  assert.equal(await after.check(), false);
  n.create = finishCreate;
  await after.setup();
  assert.equal(n.done, 1);
  assert.equal(page().interrupted, false);
});

test("a first try that landed after the reload is used, not repeated", async () => {
  const s = store();
  const { n, page } = network(s);
  s.m.set(SETUP_KEY, "GDESK");
  const after = page();
  n.ready = true;
  await after.setup();
  assert.deepEqual([n.created, n.done], [0, 1]);
  assert.equal(await after.check(), true);
  assert.equal(n.done, 1, "counted once");
});

test("the second try fails because the first one lands during it: still ready", async () => {
  const s = store();
  const { n, page } = network(s);
  s.m.set(SETUP_KEY, "GDESK");
  n.create = () => {
    n.ready = true;
    return Promise.reject(new Error("txBAD_SEQ"));
  };
  await page().setup();
  assert.equal(n.done, 1);
});

test("a real failure is told, and a later page still knows the setup had begun", async () => {
  const s = store();
  const { n, page } = network(s);
  n.create = () => Promise.reject(new Error("friendbot answered 503"));
  await assert.rejects(page().setup(), /503/);
  assert.equal(n.done, 0);
  assert.equal(page().interrupted, true);
});

test("two taps, or two screens, share one setup", async () => {
  const { n, page } = network(store());
  const desk = page();
  const first = desk.setup();
  assert.equal(desk.running(), first);
  assert.equal(desk.setup(), first);
  await first;
  assert.equal(desk.running(), null);
  assert.equal(n.created, 1);
});

test("another desk's mark is not ours, and no storage still works", async () => {
  const s = store();
  s.m.set(SETUP_KEY, "GOTHER");
  assert.equal(network(s).page().interrupted, false);
  clearSetupMark(s);
  assert.equal(s.m.size, 0);
  const { n, page } = network(null);
  await page().setup();
  assert.deepEqual([n.created, n.done], [1, 1]);
});

test("the empty desk says, outside Details, that another tab's desk stays there", () => {
  // The set-up screen needs the test network, so the offline check reads its source; the testnet
  // run looks at the page (e2e/desk-reload.testnet.spec.ts).
  const page = readFileSync(
    new URL("../../app/(app)/merchant/merchant-console.tsx", import.meta.url),
    "utf8",
  );
  const firstRun = page.slice(page.indexOf("function FirstRun("));
  const hint = firstRun.indexOf("A front desk you opened in another tab stays in that tab.");
  assert.ok(hint > 0 && hint < firstRun.indexOf("<details"));
});
