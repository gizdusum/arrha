/**
 * Reads the holds from public testnet data: the RPC for the present state and the events it still
 * keeps (about 7 days), Horizon for the USDC issuer, and stellar.expert for the list of wallets
 * (Horizon if it does not answer). Nothing is signed or sent. Every wallet on a list must also be
 * in the factory's own record on the RPC, so a wrong list can hide a wallet but not invent one.
 */
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import {
  addr,
  dataKey,
  decode,
  encode,
  entryValue,
  fromStrkey,
  instanceKey,
  native,
  num,
  sym,
  toStrkey,
  vec,
} from "./xdr.mjs";

export const RPC = "https://soroban-testnet.stellar.org";
export const HORIZON = "https://horizon-testnet.stellar.org";
export const EXPERT = "https://api.stellar.expert/explorer/testnet";

const KEYS_PER_REQUEST = 200;
const EVENTS_PER_PAGE = 1_000;
/** The RPC looks through at most this many ledgers for one request. */
const LEDGERS_PER_REQUEST = 10_000;
const MAX_PAGES = 500;
const AT_ONCE = 4;

/** A service did not answer, also not when asked again. It says nothing about the holds. */
export class Unreachable extends Error {}

/** `fetch` that asks again when the service has a bad moment; other refusals are real errors. */
export async function ask(url, init, { fetch: f = fetch, waits = [2_000, 10_000, 30_000] } = {}) {
  const host = new URL(url).host;
  for (let i = 0; ; i++) {
    let why;
    try {
      const r = await f(url, { ...init, signal: AbortSignal.timeout(30_000) });
      if (r.ok) return await r.json();
      if (r.status !== 429 && r.status < 500) {
        const e = new Error(`${host} answered ${r.status}`);
        e.final = true;
        e.status = r.status;
        throw e;
      }
      why = `it answered ${r.status}`;
    } catch (e) {
      if (e.final) throw e;
      why = e.cause?.code ?? e.message;
    }
    if (i >= waits.length) throw new Unreachable(`${host} does not answer (${why})`);
    await sleep(waits[i]);
  }
}

/** Runs `task` over `items`, a few at a time, results in order. */
async function each(items, task) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await task(items[i]);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return out;
}

const chunks = (list, size) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) =>
    list.slice(i * size, (i + 1) * size),
  );
const range = (n) => Array.from({ length: n }, (_, i) => i);

export class Testnet {
  constructor(options = {}) {
    this.options = options;
  }

  async rpc(method, params) {
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
    const headers = { "content-type": "application/json" };
    const r = await ask(RPC, { method: "POST", headers, body }, this.options);
    if (r.result === undefined) throw new Error(`${method}: ${r.error?.message ?? "no result"}`);
    return r.result;
  }

  /** Entries of one request, all of the same ledger: a Map from key to value node. */
  async entries(keys) {
    const { entries, latestLedger } = await this.rpc("getLedgerEntries", { keys });
    const found = new Map((entries ?? []).map((e) => [e.key, entryValue(e.xdr)]));
    return { ledger: latestLedger, get: (key) => (found.has(key) ? found.get(key) : null) };
  }

  /** Which of `keys` exist, over any number of requests. */
  async existing(keys) {
    const parts = await each(chunks(keys, KEYS_PER_REQUEST), async (part) => {
      const got = await this.entries(part);
      return part.filter((k) => got.get(k) !== null);
    });
    return new Set(parts.flat());
  }

  /** Wasm hash of each contract, null when it is not there or is not a wasm contract. */
  async wasmOf(contracts) {
    const got = await this.entries(contracts.map(instanceKey));
    return contracts.map((c) => {
      const node = got.get(instanceKey(c));
      return node === null ? null : native(node).wasm;
    });
  }

  /**
   * All events of `contracts` with one of `topics` in [from, to]. `topics` are lists of nodes, null
   * for "anything".
   */
  async events(contracts, topics, from, to) {
    const filter = { type: "contract", contractIds: contracts };
    if (topics !== null)
      filter.topics = topics.map((t) => t.map((n) => (n === null ? "*" : encode(n))));
    const starts = [];
    for (let l = from; l <= to; l += LEDGERS_PER_REQUEST) starts.push(l);
    const parts = await each(starts, async (startLedger) => {
      const end = Math.min(startLedger + LEDGERS_PER_REQUEST - 1, to);
      const out = [];
      let where = { startLedger, endLedger: end + 1 };
      let cursor;
      for (let page = 0; ; page++) {
        if (page >= MAX_PAGES) throw new Error("too many events to read");
        const pagination = { limit: EVENTS_PER_PAGE, ...(cursor ? { cursor } : {}) };
        const r = await this.rpc("getEvents", { ...where, filters: [filter], pagination });
        out.push(...r.events.filter((e) => e.ledger <= end));
        if (r.events.length < EVENTS_PER_PAGE || r.events.at(-1).ledger > end) return out;
        cursor = r.cursor;
        where = {};
      }
    });
    const seen = new Set();
    return parts
      .flat()
      .filter((e) => !seen.has(e.id) && seen.add(e.id) && e.inSuccessfulContractCall !== false)
      .map((e) => ({
        ledger: e.ledger,
        tx: e.txHash,
        topic: e.topic.map((t) => native(decode(t))),
        body: native(decode(e.value)),
      }));
  }

  /** The ledgers whose events the RPC still has, with a margin at the old end, which moves. */
  async window() {
    const { latestLedger, oldestLedger } = await this.rpc("getHealth", {});
    return { from: Math.min(oldestLedger + 200, latestLedger), to: latestLedger };
  }

  /** Every wallet of the factory, from the explorer's list of the factory's own entries. */
  async walletsFromExplorer(factory) {
    const out = [];
    let cursor = "";
    for (let page = 0; page < MAX_PAGES; page++) {
      const url = `${EXPERT}/contract-data/${factory}?order=asc&limit=200${cursor}`;
      const records = (await ask(url, {}, this.options))._embedded.records;
      for (const r of records) {
        if (!r.key) continue;
        const key = native(decode(r.key));
        if (Array.isArray(key) && key[0] === "Account") out.push(key[1]);
      }
      if (records.length < 200) return out;
      cursor = `&cursor=${encodeURIComponent(records.at(-1).paging_token)}`;
    }
    throw new Error("the explorer's list of wallets does not end");
  }

  /** The wallets that `sponsor` paid for, worked out from its transactions on Horizon. */
  async walletsFromSponsor(factory, sponsor, passphrase) {
    const out = [];
    const want = encode(addr(factory));
    let url = `${HORIZON}/accounts/${sponsor}/operations?order=desc&limit=200`;
    for (let page = 0; page < MAX_PAGES; page++) {
      const body = await ask(url, {}, this.options);
      const records = body._embedded.records;
      for (const { parameters: p } of records) {
        if (p?.length !== 4 || p[0].value !== want || native(decode(p[1].value)) !== "deploy")
          continue;
        out.push(walletAddress(factory, p[2].value, p[3].value, passphrase));
      }
      if (records.length < 200) return out;
      url = body._links.next.href;
    }
    throw new Error("the sponsor's history is too long");
  }

  async issuerFlags(issuer) {
    return (await ask(`${HORIZON}/accounts/${issuer}`, {}, this.options)).flags;
  }

  /** The accounts among `candidates` that the factory has on record. */
  async onRecord(factory, candidates) {
    const key = (a) => dataKey(factory, vec(sym("Account"), addr(a)));
    const found = await this.existing(candidates.map(key));
    return candidates.filter((a) => found.has(key(a)));
  }

  /**
   * The present state of each wallet. Its balance, holds and guard come from one request and so
   * from one ledger: a charge between two requests must not look like missing money.
   */
  async wallets(accounts, policy, token) {
    let open = accounts.map((account) => ({ account, counters: null }));
    const out = new Map();
    for (const part of chunks(open, KEYS_PER_REQUEST)) {
      const got = await this.entries(part.map((w) => instanceKey(w.account)));
      for (const w of part) w.counters = counters(got.get(instanceKey(w.account)));
    }
    for (let round = 0; open.length > 0; round++) {
      if (round >= 5) throw new Error("a wallet changed on every try to read it");
      const again = [];
      await each(packed(open, policy, token), async (group) => {
        const { state, others } = group;
        const got = await this.entries(state);
        const more = await each(chunks(others, KEYS_PER_REQUEST), (k) => this.entries(k));
        const get = (key) => [got, ...more].map((g) => g.get(key)).find((v) => v !== null) ?? null;
        for (const w of group.wallets) {
          const now = counters(got.get(instanceKey(w.account)));
          if (now.nextId !== w.counters.nextId || now.nextPolicyId !== w.counters.nextPolicyId)
            again.push({ account: w.account, counters: now });
          else out.set(w.account, walletFrom(w, get, got.ledger, policy, token));
        }
      });
      open = again;
    }
    return out;
  }
}

/** Address of a wallet: `derived_salt` and `deploy` in contracts/arrha-factory/src/contract.rs. */
export function walletAddress(factory, saltXdr, signersXdr, passphrase) {
  const sha = (...parts) => {
    const h = createHash("sha256");
    for (const p of parts) h.update(p);
    return h.digest();
  };
  const salt = sha(Buffer.from(saltXdr, "base64"), Buffer.from(signersXdr, "base64"));
  const word = (n) => Buffer.from([0, 0, 0, n]);
  // HashIdPreimage: contract id (8), network, preimage from an address (0), a contract's (1).
  const id = sha(word(8), sha(passphrase), word(0), word(1), fromStrkey(factory), salt);
  return toStrkey("C", id);
}

const counters = (node) => {
  const s = node === null ? {} : native(node).storage;
  return {
    nextId: s.NextId ?? 0,
    nextPolicyId: s.NextPolicyId ?? 0,
    nextSignerId: s.NextSignerId ?? 0,
  };
};

const keysOf = ({ account }, policy, token) => ({
  instance: instanceKey(account),
  balance: dataKey(token, vec(sym("Balance"), addr(account))),
  holdIds: dataKey(policy, vec(sym("HoldIds"), addr(account))),
  guard: dataKey(policy, vec(sym("Guard"), addr(account))),
  hold: (id) => dataKey(policy, vec(sym("Hold"), addr(account), num(id))),
  rule: (id) => dataKey(account, vec(sym("ContextRuleData"), num(id))),
  policy: (id) => dataKey(account, vec(sym("PolicyData"), num(id))),
  signer: (id) => dataKey(account, vec(sym("SignerData"), num(id))),
});

/** Wallets together in requests, never splitting what must be read at one ledger. */
function packed(wallets, policy, token) {
  const groups = [];
  let last = null;
  for (const w of wallets) {
    const k = keysOf(w, policy, token);
    const { nextId, nextPolicyId, nextSignerId } = w.counters;
    const state = [k.instance, k.balance, k.holdIds, k.guard, ...range(nextId).map(k.hold)];
    const others = [
      ...range(nextId).map(k.rule),
      ...range(nextPolicyId).map(k.policy),
      ...range(nextSignerId).map(k.signer),
    ];
    if (state.length > KEYS_PER_REQUEST) throw new Error(`${w.account} has had too many rules`);
    const fits = state.length + others.length <= KEYS_PER_REQUEST;
    if (!fits) {
      groups.push({ wallets: [w], state, others });
      continue;
    }
    if (last === null || last.state.length + state.length + others.length > KEYS_PER_REQUEST) {
      last = { wallets: [], state: [], others: [] };
      groups.push(last);
    }
    last.wallets.push(w);
    last.state.push(...state, ...others);
  }
  return groups;
}

const named = (v) => (Array.isArray(v) ? v.map((x) => x.toString()).join(":") : String(v));

function walletFrom(w, get, ledger, policy, token) {
  const k = keysOf(w, policy, token);
  const read = (key) => {
    const node = get(key);
    return node === null ? null : native(node);
  };
  const { nextId } = w.counters;
  const some = (key) =>
    new Map(
      range(nextId)
        .map((id) => [id, read(key(id))])
        .filter(([, v]) => v !== null),
    );
  const rules = new Map(
    [...some(k.rule)].map(([id, r]) => [
      id,
      {
        context: named(r.context_type),
        validUntil: r.valid_until,
        policies: r.policy_ids.map((p) => read(k.policy(p))?.policy ?? `unknown policy ${p}`),
        signers: r.signer_ids.map((s) => named(read(k.signer(s))?.signer ?? `unknown signer ${s}`)),
      },
    ]),
  );
  return {
    account: w.account,
    ledger,
    wasm: read(k.instance)?.wasm ?? null,
    balance: read(k.balance),
    guard: read(k.guard),
    holdIds: read(k.holdIds) ?? [],
    holds: some(k.hold),
    rules,
  };
}
