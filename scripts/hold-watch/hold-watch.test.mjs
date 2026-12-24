// The faults are planted in recorded.json, real answers of testnet, and read back through the same
// code as a live run: the network is the only thing replaced.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { SECTIONS, deployment, look, report, watch } from "./hold-watch.mjs";
import { isOpen, money } from "./judge.mjs";
import { RPC, Testnet, Unreachable, ask, walletAddress } from "./read.mjs";
import {
  addr,
  dataKey,
  decode,
  encode,
  entryValue,
  instanceKey,
  native,
  num,
  sym,
  vec,
  withEntryValue,
} from "./xdr.mjs";

const recorded = JSON.parse(readFileSync(new URL("recorded.json", import.meta.url), "utf8"));
const d = deployment();
/** OPEN has an open hold of 200; CHARGED had 140 of 200 charged and the rest released. */
const [OPEN, CHARGED] = recorded.wallets;

const holdKey = (a, id = 1) => dataKey(d.policy, vec(sym("Hold"), addr(a), num(id)));
const guardKey = (a) => dataKey(d.policy, vec(sym("Guard"), addr(a)));
const balanceKey = (a) => dataKey(d.token, vec(sym("Balance"), addr(a)));
const ruleKey = (a, id) => dataKey(a, vec(sym("ContextRuleData"), num(id)));

/** Testnet as recorded; a test changes `entries`, `events` and the rest, then looks. */
class Chain {
  constructor() {
    Object.assign(this, structuredClone(recorded));
    this.listed = [...this.wallets];
    this.calls = [];
  }
  /** Changes fields of a struct in one entry. */
  set(key, fields) {
    const node = entryValue(this.entries[key]);
    for (const [name, value] of Object.entries(fields)) {
      const pair = node.value.find(([k]) => k.value === name);
      assert.ok(pair, `no field ${name}`);
      pair[1] = value;
    }
    this.entries[key] = withEntryValue(this.entries[key], node);
  }
  /** The last event with this name: CHARGED's, whose hold came after OPEN's. */
  event(name) {
    const e = this.events.findLast((x) => x.topic.some((t) => native(decode(t)) === name));
    assert.ok(e, `no event ${name}`);
    return e;
  }
  setEvent(name, fields) {
    const e = this.event(name);
    const node = decode(e.value);
    for (const [k, v] of Object.entries(fields)) node.value.find(([n]) => n.value === k)[1] = v;
    e.value = encode(node);
  }
  answer(url, init) {
    if (url === RPC) {
      const { method, params } = JSON.parse(init.body);
      this.calls.push(method);
      return { result: this.rpc(method, params) };
    }
    this.calls.push(new URL(url).host);
    if (url.includes("/contract-data/")) {
      const start = Number(new URL(url).searchParams.get("cursor") ?? 0);
      const all = this.listed.map((a, i) => ({
        key: encode(vec(sym("Account"), addr(a))),
        paging_token: String(i + 1),
      }));
      return { _embedded: { records: all.slice(start, start + 200) } };
    }
    if (url.includes("/operations"))
      return { _embedded: { records: this.operations ?? [] }, _links: {} };
    return { flags: this.issuerFlags };
  }
  rpc(method, p) {
    if (method === "getHealth") return this.health;
    if (method === "getLedgerEntries") {
      assert.ok(p.keys.length <= 200, "the RPC takes 200 keys");
      const entries = p.keys
        .filter((k) => k in this.entries)
        .map((key) => ({ key, xdr: this.entries[key] }));
      return { entries, latestLedger: this.health.latestLedger };
    }
    const { limit, cursor } = p.pagination;
    const q = cursor ? JSON.parse(cursor) : { from: p.startLedger, to: p.endLedger, skip: 0 };
    assert.ok(q.to - q.from <= 10_000, "the RPC looks through 10,000 ledgers");
    const [f] = p.filters;
    assert.ok((f.topics ?? []).length <= 5, "a filter takes five topic patterns");
    const match = (e) =>
      f.contractIds.includes(e.contractId) &&
      (!f.topics || f.topics.some((t) => t.every((x, i) => x === "*" || x === e.topic[i])));
    const all = this.events
      .filter((e) => e.ledger >= q.from && e.ledger < q.to && match(e))
      .sort((a, b) => a.ledger - b.ledger);
    const events = all.slice(q.skip, q.skip + limit);
    return { events, cursor: JSON.stringify({ ...q, skip: q.skip + events.length }) };
  }
  net() {
    const answer = async (url, init) => Response.json(this.answer(url, init));
    return new Testnet({ fetch: answer, waits: [] });
  }
  async look() {
    return look(this.net(), d);
  }
  async checks() {
    return [...new Set((await this.look()).findings.map((f) => f.check))].sort();
  }
}

const i128 = (value) => ({ type: "i128", value });

test("the recorded testnet is well, and what it holds is counted", async () => {
  const chain = new Chain();
  const r = await chain.look();
  assert.deepEqual(r.findings, []);
  assert.deepEqual(r.warnings, []);
  assert.ok(r.facts.includes("holds: 2 on record, 200.00 held now in 1 wallets"));
  assert.ok(r.facts.some((f) => f.includes("1 charges matched against payments")));
});

test("H1: a balance under the held amount, or none at all", async () => {
  const chain = new Chain();
  chain.set(balanceKey(OPEN), { amount: i128(1_999_999_999n) });
  const r = await chain.look();
  assert.deepEqual(
    r.findings.map((f) => f.check),
    ["H1"],
  );
  assert.match(r.findings[0].text, /has 199\.9999999 and holds 200\.00/);
  delete chain.entries[balanceKey(OPEN)];
  assert.deepEqual(await chain.checks(), ["H1"]);
});

test("H1: an expired or released hold holds nothing; its last ledger still counts", async () => {
  const chain = new Chain();
  const { valid_until: until } = native(entryValue(chain.entries[holdKey(OPEN)]));
  chain.set(balanceKey(OPEN), { amount: i128(0n) });
  chain.health.latestLedger = until;
  assert.deepEqual(await chain.checks(), ["H1"]);
  chain.health.latestLedger = until + 1;
  assert.deepEqual(await chain.checks(), []);
  chain.health.latestLedger = until;
  chain.set(holdKey(OPEN), { released: { type: "bool", value: true } });
  assert.deepEqual(await chain.checks(), []);
  assert.equal(isOpen({ released: false, captured: 5n, authorized: 5n, valid_until: 9 }, 1), false);
});

test("H1: what the issuer clawed back is a warning, more than that is not", async () => {
  const chain = new Chain();
  const { amount } = native(entryValue(chain.entries[balanceKey(OPEN)]));
  chain.set(balanceKey(OPEN), { amount: i128(0n), clawback: { type: "bool", value: true } });
  const clawback = {
    ...chain.event("transfer"),
    id: "clawback",
    ledger: chain.health.latestLedger,
    topic: [sym("clawback"), addr(OPEN), { type: "string", value: "USDC" }].map(encode),
    value: encode(i128(amount)),
  };
  chain.events.push(clawback);
  const r = await chain.look();
  assert.deepEqual(r.findings, []);
  assert.match(r.warnings[0], /issuer took .* back/);
  clawback.value = encode(i128(1n));
  assert.deepEqual(await chain.checks(), ["H1"]);
});

test("H2: a charge without its payment, or with another amount, payee or transaction", async () => {
  const plants = [
    (c) => c.events.splice(c.events.indexOf(c.event("transfer")), 1),
    (c) => (c.event("transfer").value = encode(i128(1n))),
    (c) => (c.event("transfer").topic[2] = encode(addr(OPEN))),
    (c) => (c.event("transfer").txHash = "00"),
  ];
  for (const plant of plants) {
    const chain = new Chain();
    plant(chain);
    assert.deepEqual(await chain.checks(), ["H2"]);
  }
});

test("H2: two equal charges in one transaction need two payments", async () => {
  const chain = new Chain();
  const half = 700_000_000n;
  chain.setEvent("hold_captured", { amount: i128(half), captured_total: i128(half) });
  const second = structuredClone(chain.event("hold_captured"));
  second.id = "second";
  chain.events.push(second);
  chain.event("transfer").value = encode(i128(half));
  assert.deepEqual(await chain.checks(), ["H2"]);
  chain.events.push({ ...chain.event("transfer"), id: "second transfer" });
  assert.deepEqual(await chain.checks(), []);
});

test("H3: more than approved, after the expiry, or by another merchant", async () => {
  const more = new Chain();
  more.setEvent("hold_created", { amount: i128(1_399_999_999n) });
  assert.deepEqual(await more.checks(), ["H3"]);

  const late = new Chain();
  const { ledger } = late.event("hold_captured");
  late.setEvent("hold_created", { valid_until: num(ledger) });
  assert.deepEqual(await late.checks(), []);
  late.setEvent("hold_created", { valid_until: num(ledger - 1) });
  assert.deepEqual(await late.checks(), ["H3"]);

  const other = new Chain();
  const merchant = other.event("hold_captured").topic[3];
  other.event("hold_captured").topic[3] = encode(addr(d.issuer));
  other.event("transfer").topic[2] = encode(addr(d.issuer));
  assert.notEqual(merchant, encode(addr(d.issuer)));
  assert.deepEqual(await other.checks(), ["H3"]);

  const stored = new Chain();
  stored.set(holdKey(CHARGED), { captured: i128(2_000_000_001n) });
  assert.deepEqual(await stored.checks(), ["H3"]);
});

test("H3: a hold older than the kept events is judged by its record", async () => {
  const chain = new Chain();
  chain.events = chain.events.filter(
    (e) => !e.topic.some((t) => native(decode(t)) === "hold_created"),
  );
  assert.deepEqual(await chain.checks(), []);
  chain.set(holdKey(CHARGED), { valid_until: num(chain.event("hold_captured").ledger - 1) });
  assert.ok((await chain.checks()).includes("H3"));
});

test("H4: no guard, a changed rule 0, a planted rule, a hold that lost its rule", async () => {
  const none = { type: "vec", value: [] };
  const plants = [
    (c) => delete c.entries[guardKey(OPEN)],
    (c) => c.set(guardKey(OPEN), { token: addr(d.policy) }),
    (c) => delete c.entries[ruleKey(OPEN, 0)],
    (c) => c.set(ruleKey(OPEN, 0), { policy_ids: none }),
    (c) => c.set(ruleKey(OPEN, 0), { valid_until: num(1) }),
    // The flaw of 24 Dec 2026 (docs/threat-model.md, M11b): a rule without the policy.
    (c) => c.set(ruleKey(OPEN, 1), { policy_ids: none }),
    (c) => c.set(ruleKey(OPEN, 1), { valid_until: { type: "void", value: null } }),
    (c) => delete c.entries[holdKey(OPEN)],
    (c) => delete c.entries[ruleKey(OPEN, 1)],
    (c) => delete c.entries[dataKey(d.policy, vec(sym("HoldIds"), addr(OPEN)))],
  ];
  for (const plant of plants) {
    const chain = new Chain();
    plant(chain);
    assert.deepEqual(await chain.checks(), ["H4"], plant.toString());
  }
});

test("H5: a guard was removed", async () => {
  const chain = new Chain();
  const e = structuredClone(chain.event("guard_installed"));
  e.id = "removed";
  e.topic[1] = encode(sym("guard_removed"));
  chain.events.push(e);
  assert.deepEqual(await chain.checks(), ["H5"]);
});

test("H6: other code in a shared contract or a wallet", async () => {
  for (const contract of [d.policy, d.factory, OPEN]) {
    const chain = new Chain();
    const node = entryValue(chain.entries[instanceKey(contract)]);
    node.value.wasm = "00".repeat(32);
    chain.entries[instanceKey(contract)] = withEntryValue(
      chain.entries[instanceKey(contract)],
      node,
    );
    assert.deepEqual(await chain.checks(), ["H6"]);
  }
});

test("H7: changed issuer settings, a frozen wallet with an open hold", async () => {
  const flags = new Chain();
  flags.issuerFlags.auth_clawback_enabled = true;
  assert.deepEqual(await flags.checks(), ["H7"]);
  const no = { type: "bool", value: false };
  const frozen = new Chain();
  frozen.set(balanceKey(OPEN), { authorized: no });
  assert.deepEqual(await frozen.checks(), ["H7"]);
});

test("many wallets: every page of the list is read, and a stranger on it is left out", async () => {
  const chain = new Chain();
  const strangers = Array.from({ length: 450 }, (_, i) =>
    walletAddress(d.factory, encode(num(i)), encode(vec()), d.passphrase),
  );
  chain.listed = [...strangers, ...chain.wallets];
  chain.events = chain.events.filter((e) => e.contractId !== d.factory);
  const r = await chain.look();
  assert.deepEqual(r.findings, []);
  assert.ok(r.facts.includes("wallets: 2, listed by stellar.expert"));
});

test("more events than one page holds", async () => {
  const chain = new Chain();
  const e = chain.event("hold_released");
  for (let i = 0; i < 2_500; i++) chain.events.push({ ...e, id: `more ${i}` });
  const r = await chain.look();
  assert.deepEqual(r.findings, []);
  assert.ok(r.facts.some((f) => f.startsWith("events: 2508 ")));
});

test("no list from the explorer: the sponsor's transactions, with a warning", async () => {
  const chain = new Chain();
  chain.listed = [];
  const r = await chain.look();
  assert.deepEqual(r.findings, []);
  assert.match(r.warnings[0], /cannot be used \(its list is empty\)/);
  assert.ok(r.facts.some((f) => f.startsWith("wallets: 2, listed by the live sponsor")));
});

test("no wallet at all is not a pass", async () => {
  const chain = new Chain();
  chain.listed = [];
  chain.events = [];
  const r = await watch(chain.net(), d, [], []);
  assert.deepEqual(
    r.findings.map((f) => f.check),
    ["unread"],
  );
});

test("a testnet reset is no breach", async () => {
  const chain = new Chain();
  chain.entries = {};
  chain.events = [];
  chain.health = { oldestLedger: 2, latestLedger: 5_000 };
  const r = await chain.look();
  assert.deepEqual(r.findings, []);
  assert.match(r.warnings[0], /reset/);
});

test("a silent RPC is a warning, an answer nobody can read is an alarm", async () => {
  const silent = async () => new Response("", { status: 503 });
  const r = await watch(new Testnet({ fetch: silent, waits: [1] }), d, [], [1]);
  assert.deepEqual(r.findings, []);
  assert.match(r.warnings[0], /not judged: .*503/);

  const chain = new Chain();
  chain.entries[balanceKey(OPEN)] = "AAAA";
  const bad = await watch(chain.net(), d, [], []);
  assert.equal(bad.findings[0].check, "unread");
});

test("a bad moment is asked again; a finding that is gone on the second look is dropped", async () => {
  let n = 0;
  const f = async () => (n++ === 0 ? new Response("", { status: 429 }) : Response.json({ a: 1 }));
  assert.deepEqual(await ask("https://x.test/", {}, { fetch: f, waits: [1] }), { a: 1 });
  await assert.rejects(
    ask("https://x.test/", {}, { fetch: () => Promise.reject(new Error("no")), waits: [1] }),
    Unreachable,
  );

  const chain = new Chain();
  const good = chain.entries[balanceKey(OPEN)];
  chain.set(balanceKey(OPEN), { amount: i128(0n) });
  let looks = 0;
  const net = chain.net();
  const window = net.window.bind(net);
  net.window = () => {
    if (++looks === 2) chain.entries[balanceKey(OPEN)] = good;
    return window();
  };
  assert.deepEqual((await watch(net, d, [], [1])).findings, []);
  assert.equal(looks, 2);
});

test("the wallet address comes out as the factory makes it", () => {
  // A `deploy` by the live sponsor, from Horizon.
  const { factory, saltXdr, signersXdr, wallet } = recorded.deploy;
  assert.equal(walletAddress(factory, saltXdr, signersXdr, d.passphrase), wallet);
});

test("every recorded value survives reading and writing", () => {
  for (const xdr of Object.values(recorded.entries))
    assert.equal(withEntryValue(xdr, entryValue(xdr)), xdr);
  for (const e of recorded.events)
    for (const v of [...e.topic, e.value]) assert.equal(encode(decode(v)), v);
  assert.equal(native(decode(encode(i128(-5n)))), -5n);
  assert.throws(() => decode("AAAA"), /too early/);
  assert.equal(money(12_345_678n), "1.2345678");
  assert.equal(money(-5n), "-0.0000005");
});

test("every alarm names a section that exists, and a long list is cut", () => {
  const doc = readFileSync(new URL("../../docs/OPERATIONS.md", import.meta.url), "utf8");
  const headings = doc.split("\n").filter((l) => /^#{2,4} /.test(l));
  for (const title of Object.values(SECTIONS))
    assert.ok(
      headings.some((h) => h.replace(/^#+ /, "") === title),
      title,
    );
  const [a] = report([1, 2, 3, 4, 5].map((n) => ({ check: "H1", text: `w${n}` })));
  assert.equal(a.reason, "H1: w1; w2; w3; and 2 more");
  assert.match(a.link, /#h1-a-wallet-has-less-than-it-holds$/);
});

test("the test switch fails on purpose", () => {
  const script = fileURLToPath(new URL("hold-watch.mjs", import.meta.url));
  const r = spawnSync(process.execPath, [script, "--test-alarm"], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /this is a test/);
});
