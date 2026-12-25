import assert from "node:assert/strict";
import { test } from "node:test";
import { ChainCallError } from "@arrha/sdk";
import {
  type ExpectedCall,
  type HoldRecord,
  type HoldRuleParams,
  type MerchantSigner,
  type PayerSigner,
  HoldError,
} from "../types.ts";
import {
  chargeHash,
  chargeWasDone,
  LOST_ANSWER,
  mayHaveBeenSent,
  RELEASE_WITHIN_MS,
  SETTLE_MS,
} from "../sent.ts";
import { closedAt } from "../closed-at.ts";
import { outcomeLine } from "../../merchant/desk.ts";
import { deskView, newStory } from "../../story/story.ts";
import { ChainError } from "./errors.ts";
import { LocalStore, STORAGE_KEY, type StoredRequest } from "./local-store.ts";
import type { SharedRequest } from "./requests.ts";
import type { ChainHold, HoldStepEvent, OutgoingTransferEvent } from "./reader.ts";
import {
  type BackendDeps,
  type KeyValueStore,
  SmartAccountHoldBackend,
} from "./smart-account-backend.ts";
import { type VerifyHoldInput, type VerifyHoldResult, verifyMessage } from "./verify.ts";

const TOKEN = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const POLICY = "CDO56TTNYVURFM4VZB2ASQHKHXYGGVUC7LNPSCNRNFPZMLH54XTHST3V";
const PAYER = "CAN236N4ZPHU4P34QZJ3S7UKEXTJJRQM4Z4V25OMV66U2FSLP322UMYU";
const MERCHANT = "GD4BVKSEUKL2AINU6ENPUJZ3Q5DCMPABUF2WTSBZVC33CBWJZBWYCA2L";
const OTHER = "GCBSONFTNYL32FU5OZBU4SAAPWKRD2IUV7ZPTPZWK3BUE3DXKIS3ZCWN";
const USDC = 10_000_000n;
const NOW = new Date("2026-12-20T10:00:00Z");

/** A small fake chain: one account, holds keyed by rule id, a balance and a ledger. */
class FakeChain {
  ledger = 1000;
  balance = 50n * USDC;
  holds = new Map<number, ChainHold>();
  nextRule = 1;
  ruleNames = new Map<number, string>();
  submitted: { func: string; auth: string[] }[] = [];
  /** Failures to throw from the next relay submissions, in order. */
  failNext: Error[] = [];
  verifyResult: VerifyHoldResult | null = null;
  verifyCalls: VerifyHoldInput[] = [];
  /** Measured seconds per ledger. */
  pace = 5;
  /** The next relay submission is only sent (PENDING) and then fails on chain. */
  pendingThenFail = false;
  removals = 0;
  /** Hashes that failed on chain. */
  failedTxs = new Set<string>();
  /** The ledger clock read fails once a hold is on chain (a transient RPC error). */
  clockDownAfterHold = false;
  /** The next approval lands on chain but its answer is lost (throws). */
  loseNextAnswer = false;
  /** The next submission's answer is lost as the sender reports it; it lands on `land()` only. */
  lostInFlight = false;
  land: () => Promise<unknown> = () => Promise.resolve();
  /** The next submission gets no answer at all: the page is reloaded while it waits. */
  hang = false;
  /** The lost submission lands just before this many more chain reads, as testnet did. */
  landsInReads: number | null = null;
  spends = 0;
  /** Sees every submission before the relay does; it may throw. */
  beforeRelay: (func: string) => void = () => undefined;

  async landUnlessItDid(): Promise<void> {
    if (this.landsInReads === null) return;
    this.landsInReads = null;
    await this.land();
  }

  /** Every read of holds passes here, so what is on chain can change between two of them. */
  private async read<T>(value: () => T): Promise<T> {
    if (this.landsInReads !== null && this.landsInReads-- === 0) {
      this.landsInReads = null;
      await this.land();
    }
    return value();
  }
  /** Release submissions fail. */
  refuseReleases = false;
  /** Hashes whose fate the network does not know yet. */
  unconfirmed = new Set<string>();
  /** The next removal is only sent (PENDING); `removalLands` says if it lands. */
  pendingRemoval: { lands: boolean } | null = null;
  /** `get_hold` answers None for these rule ids, like a lagging RPC node. */
  hideHolds = new Set<number>();
  /** Token transfers from the account, and the transactions that were captures. */
  transferEvents: OutgoingTransferEvent[] = [];
  captureTxs: string[] = [];
  /** The policy's hold events. */
  steps: (HoldStepEvent & { ledger: number })[] = [];
  /** The device's clock. */
  time = NOW;
  /** `outgoingTransfers` fails, like an RPC that does not answer. */
  transfersDown = false;
  /** Ledgers a read of the sends stops short of the latest one. */
  readsBehind = 0;
  transferReads: number[] = [];
  /** Runs once the next hold is on chain, before the approval's answer comes back. */
  onHoldLanded: (() => Promise<unknown>) | null = null;

  held(): bigint {
    let t = 0n;
    for (const h of this.holds.values()) {
      if (!h.released && h.captured < h.authorized && h.valid_until >= this.ledger)
        t += h.authorized - h.captured;
    }
    return t;
  }

  deps(store: KeyValueStore | null = memoryStore()): BackendDeps {
    return {
      reads: {
        cfg: { policyId: POLICY, token: TOKEN },
        ledgerClock: () =>
          this.clockDownAfterHold && this.holds.size > 0
            ? Promise.reject(new Error("rpc down"))
            : Promise.resolve({ latest: this.ledger, secondsPerLedger: this.pace }),
        confirmTransaction: (hash) =>
          this.failedTxs.has(hash)
            ? Promise.reject(new ChainError("TX_FAILED", `Transaction ${hash} failed`))
            : this.unconfirmed.has(hash)
              ? Promise.reject(new ChainError("NOT_CONFIRMED", `Transaction ${hash} not found yet`))
              : Promise.resolve(),
        balance: () => Promise.resolve(this.balance),
        heldTotal: () => Promise.resolve(this.held()),
        getHolds: () => this.read(() => [...this.holds.values()].map((h) => ({ ...h }))),
        getHold: (_a, id) =>
          this.read(() => {
            const h = this.hideHolds.has(id) ? undefined : this.holds.get(id);
            return h ? { ...h } : null;
          }),
        contextRule: (_a, id) => Promise.resolve({ name: this.ruleNames.get(id) ?? "unknown" }),
        holdCreatedEvents: () =>
          Promise.resolve({ events: [], steps: [], latestLedger: this.ledger }),
        outgoingTransfers: (_a, start) => {
          this.transferReads.push(start);
          if (this.transfersDown) return Promise.reject(new Error("fetch failed"));
          return Promise.resolve({
            transfers: this.transferEvents.filter((t) => t.ledger >= start),
            captureTxs: [...this.captureTxs],
            steps: this.steps.filter((x) => x.ledger >= start),
            latestLedger: this.ledger - this.readsBehind,
          });
        },
      },
      verifier: {
        verifyHold: (i) => {
          this.verifyCalls.push(i);
          return this.read(() => {
            const h = this.holds.get(i.ruleId);
            return (
              this.verifyResult ??
              (h
                ? {
                    ok: true,
                    hold: {
                      amount: h.authorized,
                      captured: h.captured,
                      validUntilLedger: h.valid_until,
                    },
                  }
                : { ok: false, reason: "HOLD_NOT_FOUND", detail: "none" })
            );
          });
        },
      },
      merchantCalls: {
        capture: (_s, _a, ruleId, amount) =>
          Promise.resolve({ func: `capture:${ruleId}:${amount}`, auth: [] }),
        release: (_s, _a, ruleId) => Promise.resolve({ func: `release:${ruleId}`, auth: [] }),
      },
      // The SDK's same-ledger rule, as the real sender applies it: after a rejection marked
      // "SameLedger" it waits for a later ledger, signs again and sends once more.
      sender: {
        send: async (sign) => {
          for (let attempt = 0; ; attempt++) {
            const call = await sign();
            if (this.hang) {
              this.hang = false;
              this.land = () => this.relay(call.func);
              return new Promise(() => undefined);
            }
            if (this.lostInFlight) {
              this.lostInFlight = false;
              this.land = () => this.relay(call.func);
              throw new HoldError("PENDING", LOST_ANSWER);
            }
            try {
              this.beforeRelay(call.func);
              return await this.relay(call.func);
            } catch (e) {
              if (attempt > 0 || !String(e).includes("SameLedger")) throw e;
              this.ledger++;
            }
          }
        },
      },
      store,
      now: () => this.time,
    };
  }

  /** The relay plus the chain: applies a call the fake signers made. */
  private relay(func: string): Promise<{ hash: string; status: "SUCCESS" | "PENDING" }> {
    const fail = this.failNext.shift();
    if (fail) return Promise.reject(fail);
    const [kind = "", ...rest] = func.split(":");
    if (kind === "hold") {
      const p = JSON.parse(rest.join(":")) as Omit<HoldRuleParams, "amount"> & { amount: string };
      const id = this.nextRule++;
      this.ruleNames.set(id, p.name);
      this.holds.set(id, {
        rule_id: id,
        token: p.token,
        merchant: p.merchant,
        authorized: BigInt(p.amount),
        captured: 0n,
        valid_until: p.validUntilLedger,
        released: false,
      });
      if (this.loseNextAnswer) {
        this.loseNextAnswer = false;
        return Promise.reject(new Error("fetch failed: connection reset"));
      }
      const landed = this.onHoldLanded;
      this.onHoldLanded = null;
      const answer = { hash: `approve-${id}`, status: "SUCCESS" as const };
      return landed ? landed().then(() => answer) : Promise.resolve(answer);
    }
    if (kind === "remove") {
      const id = Number(rest[0]);
      const pending = this.pendingRemoval;
      this.pendingRemoval = null;
      const hash = `remove-${id}-${String(++this.removals)}`;
      if (pending) {
        this.unconfirmed.add(hash);
        if (!pending.lands) {
          this.failedTxs.add(hash);
          this.unconfirmed.delete(hash);
          return Promise.resolve({ hash, status: "PENDING" });
        }
      }
      // As the guard: only a closed hold's rule may go, and the hold record goes with it.
      const h = this.holds.get(id);
      if (!h || (!h.released && h.captured < h.authorized && h.valid_until >= this.ledger)) {
        return Promise.reject(new Error("BlockedWhileHeld"));
      }
      this.holds.delete(id);
      this.ruleNames.delete(id);
      return Promise.resolve({ hash, status: pending ? "PENDING" : "SUCCESS" });
    }
    if (kind === "spend") {
      const amount = BigInt(rest[0] ?? "0");
      this.balance -= amount;
      const hash = `spend-${String(++this.spends)}`;
      const at = this.time.toISOString();
      this.transferEvents.push({
        to: rest[1] ?? "",
        amount,
        at,
        ledger: this.ledger,
        txHash: hash,
      });
      return Promise.resolve({ hash, status: "SUCCESS" });
    }
    this.submitted.push({ func, auth: [] });
    const hash = `tx-${this.submitted.length}`;
    if (this.pendingThenFail) {
      this.pendingThenFail = false;
      this.failedTxs.add(hash);
      return Promise.resolve({ hash, status: "PENDING" });
    }
    const [rule, amount] = rest;
    if (kind === "release" && this.refuseReleases) {
      return Promise.reject(new Error("relay unavailable"));
    }
    const h = this.holds.get(Number(rule));
    if (!h) return Promise.reject(new Error("no hold"));
    if (kind === "capture") {
      const a = BigInt(amount ?? "0");
      if (h.captured + a > h.authorized) return Promise.reject(new Error("SIMULATION_ERROR"));
      h.captured += a;
      this.balance -= a;
    } else h.released = true;
    return Promise.resolve({ hash, status: "SUCCESS" });
  }

  /** The payer's passkey: signs exactly what it is given and records it. */
  payer(log: HoldRuleParams[] = [], calls: ExpectedCall[] = []): PayerSigner {
    return {
      address: PAYER,
      signHoldRule: (p, expected) => {
        log.push(p);
        calls.push(expected);
        return Promise.resolve({
          func: `hold:${JSON.stringify({ ...p, amount: p.amount.toString() })}`,
          auth: [],
        });
      },
      signSpend: (_t, to, amount, expected) => {
        calls.push(expected);
        return Promise.resolve({ func: `spend:${amount}:${to}`, auth: [] });
      },
      signRemoveRule: (ruleId, expected) => {
        calls.push(expected);
        return Promise.resolve({ func: `remove:${ruleId}`, auth: [] });
      },
    };
  }
}

function memoryStore(): KeyValueStore {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => {
      m.set(k, v);
    },
  };
}

function merchantSigner(address: string): MerchantSigner {
  return {
    address,
    authorizeCapture: (i) => Promise.resolve(i.entries),
    signAuthEntry: (b) => Promise.resolve(b),
  };
}
const merchant = merchantSigner(MERCHANT);

async function requested(b: SmartAccountHoldBackend, amount = 20n * USDC) {
  return b.createHoldRequest({
    merchant: MERCHANT,
    merchantName: "Hotel",
    reference: "Room 1",
    token: TOKEN,
    amount,
    expiresAt: new Date(NOW.getTime() + 3600_000),
  });
}

test("approve installs exactly the requested hold rule", async () => {
  const chain = new FakeChain();
  const b = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(b);
  const log: HoldRuleParams[] = [];
  const calls: ExpectedCall[] = [];
  const h = await b.approveHold(req.id, chain.payer(log, calls));
  // The passkey is asked to sign exactly the SDK's add_context_rule on the payer's account.
  const [call] = calls;
  assert.equal(call?.contractId, PAYER);
  assert.equal(call.functionName, "add_context_rule");
  assert.deepEqual(log, [
    {
      token: TOKEN,
      merchant: MERCHANT,
      amount: 20n * USDC,
      validUntilLedger: 1000 + 576, // one hour at the planned 6.25 s a ledger
      name: `arrha ${req.id}`,
    },
  ]);
  assert.equal(h.status, "active");
  assert.equal(h.ruleId, 1);
  assert.equal(h.payer, PAYER);
  assert.equal(h.id, req.id);
  assert.deepEqual(await b.getBalances(PAYER, TOKEN), {
    total: 50n * USDC,
    held: 20n * USDC,
    available: 30n * USDC,
  });
});

test("Android QA round 2: a failed read after the hold landed still returns the approval", async () => {
  // Once the hold is on chain the approval is done; a ledger read that fails afterwards must
  // not turn it into an error the guest never sees (the request leaves the screen at once).
  const chain = new FakeChain();
  chain.clockDownAfterHold = true;
  const b = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(b);
  const h = await b.approveHold(req.id, chain.payer());
  assert.equal(h.id, req.id);
  assert.equal(h.status, "active");
  assert.equal(h.ruleId, 1);
  assert.equal(h.authorized, 20n * USDC);
  assert.ok(h.events.some((e) => e.kind === "approved"));
});

test("approve beyond the free balance is refused before the passkey is asked", async () => {
  const chain = new FakeChain();
  const b = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(b, 60n * USDC);
  const log: HoldRuleParams[] = [];
  await assert.rejects(b.approveHold(req.id, chain.payer(log)), { code: "INSUFFICIENT_FUNDS" });
  assert.equal(log.length, 0);
  assert.equal((await b.getHold(req.id))?.status, "requested");
});

test("a same-ledger rejection on approve is retried once in the next ledger", async () => {
  const chain = new FakeChain();
  const b = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(b);
  chain.failNext = [new Error("SameLedger: InsufficientFunds")];
  const log: HoldRuleParams[] = [];
  const h = await b.approveHold(req.id, chain.payer(log));
  assert.equal(log.length, 2);
  assert.equal(chain.ledger, 1001);
  assert.equal(h.status, "active");
});

test("capture verifies the hold first and never submits an unverified one", async () => {
  const chain = new FakeChain();
  const b = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(b);
  await b.approveHold(req.id, chain.payer());
  chain.verifyResult = { ok: false, reason: "NOT_FACTORY_ACCOUNT", detail: "not vouched" };
  await assert.rejects(
    b.capture({ holdId: req.id, amount: 5n * USDC, final: false, capturedSeen: 0n }, merchant),
    /not created by the Arrha wallet factory/,
  );
  assert.equal(chain.submitted.length, 0);
  assert.deepEqual(chain.verifyCalls[0], {
    account: PAYER,
    ruleId: 1,
    merchant: MERCHANT,
    amount: 20n * USDC,
  });
});

test("partial capture keeps the rest held; final capture releases it", async () => {
  const chain = new FakeChain();
  const b = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(b);
  await b.approveHold(req.id, chain.payer());

  let h = await b.capture(
    { holdId: req.id, amount: 5n * USDC, final: false, capturedSeen: 0n },
    merchant,
  );
  assert.equal(h.status, "active");
  assert.equal(h.captured, 5n * USDC);
  assert.deepEqual(
    chain.submitted.map((s) => s.func),
    [`capture:1:${5n * USDC}`],
  );

  h = await b.capture(
    { holdId: req.id, amount: 3n * USDC, final: true, capturedSeen: 5n * USDC },
    merchant,
  );
  assert.equal(h.status, "released");
  assert.equal(h.captured, 8n * USDC);
  assert.deepEqual(chain.submitted.map((s) => s.func).slice(1), [
    `capture:1:${3n * USDC}`,
    "release:1",
  ]);
  assert.deepEqual(await b.getBalances(PAYER, TOKEN), {
    total: 42n * USDC,
    held: 0n,
    available: 42n * USDC,
  });
  const kinds = h.events.map((e) => e.kind);
  assert.deepEqual(kinds, ["requested", "approved", "captured", "captured", "released"]);
  assert.equal(h.events.at(-1)?.amount, 12n * USDC);
});

test("an over-capture refused by the network says how much is left", async () => {
  const chain = new FakeChain();
  const b = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(b);
  await b.approveHold(req.id, chain.payer());
  await b.capture({ holdId: req.id, amount: 5n * USDC, final: false, capturedSeen: 0n }, merchant);
  await assert.rejects(
    b.capture(
      { holdId: req.id, amount: 16n * USDC, final: false, capturedSeen: 5n * USDC },
      merchant,
    ),
    (e: unknown) =>
      e instanceof Error &&
      "code" in e &&
      e.code === "OVER_CAPTURE" &&
      e.message.includes("15.00 USDC"),
  );
  assert.equal(chain.holds.get(1)?.captured, 5n * USDC);
});

test("only the hold's merchant can release", async () => {
  const chain = new FakeChain();
  const b = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(b);
  await b.approveHold(req.id, chain.payer());
  await assert.rejects(b.release(req.id, merchantSigner(OTHER), 0n), {
    code: "WRONG_SIGNER",
  });
  const h = await b.release(req.id, merchant, 0n);
  assert.equal(h.status, "released");
});

test("payer spends are the SDK's execute call and never dip into held funds", async () => {
  const chain = new FakeChain();
  const b = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(b);
  await b.approveHold(req.id, chain.payer());
  await assert.rejects(b.payerTransfer(chain.payer(), TOKEN, MERCHANT, 31n * USDC), {
    code: "INSUFFICIENT_FUNDS",
  });
  chain.failNext = [new Error("SameLedger: Error(Auth, InvalidAction)")];
  const calls: ExpectedCall[] = [];
  await b.payerTransfer(chain.payer([], calls), TOKEN, MERCHANT, 30n * USDC);
  assert.deepEqual(
    calls.map((c) => [c.contractId, c.functionName]),
    [
      [PAYER, "execute"],
      [PAYER, "execute"],
    ],
  );
  assert.equal(chain.balance, 20n * USDC);
});

test("a request travels in the link and opens on another device", async () => {
  const chain = new FakeChain();
  const merchantSide = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(merchantSide);
  const query = new URLSearchParams(merchantSide.shareQuery(req));
  assert.ok(query.get("req"));

  const guestSide = new SmartAccountHoldBackend(chain.deps());
  const opened = await guestSide.openSharedRequest(query);
  assert.ok(opened);
  assert.equal(opened.id, req.id);
  assert.equal(opened.authorized, 20n * USDC);
  assert.equal(opened.status, "requested");
  assert.equal((await guestSide.listHolds({ status: ["requested"] })).length, 1);
  assert.equal(await guestSide.openSharedRequest(new URLSearchParams("req=garbage")), null);
});

test("a newly opened request link tells subscribers at once; a known one does not", async () => {
  // Live, 22 Dec: the wallet's first read ran before the link's request was stored, and nothing
  // read again until the 15 s poll, so the last result stayed on screen as the current state.
  const chain = new FakeChain();
  const merchantSide = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(merchantSide);
  const query = new URLSearchParams(merchantSide.shareQuery(req));
  const guestSide = new SmartAccountHoldBackend(chain.deps());
  let told = 0;
  const off = guestSide.subscribe(() => {
    told++;
  });
  await guestSide.openSharedRequest(query);
  assert.equal(told, 1, "a new request notifies");
  await guestSide.openSharedRequest(query);
  assert.equal(told, 1, "re-opening a known link causes no extra reads");
  await guestSide.openSharedRequest(new URLSearchParams("req=garbage"));
  assert.equal(told, 1, "a bad link notifies nobody");
  off();
});

test("the merchant lists holds found by events, verified on chain", async () => {
  const chain = new FakeChain();
  const guest = new SmartAccountHoldBackend(chain.deps());
  const merchantStore = memoryStore();
  const deps = chain.deps(merchantStore);
  const merchantSide = new SmartAccountHoldBackend({
    ...deps,
    reads: {
      ...deps.reads,
      holdCreatedEvents: () =>
        Promise.resolve({
          events: [{ account: PAYER, ruleId: 1 }],
          steps: [],
          latestLedger: chain.ledger,
        }),
    },
  });
  const req = await requested(merchantSide);
  await guest.openSharedRequest(new URLSearchParams(merchantSide.shareQuery(req)));
  await guest.approveHold(req.id, chain.payer());

  const list = await merchantSide.listHolds({ merchant: MERCHANT });
  const [first, ...rest] = list;
  assert.ok(first);
  assert.equal(rest.length, 0);
  assert.equal(first.status, "active");
  assert.equal(first.verification.state, "verified");
  assert.equal(first.payer, PAYER);
  // Matched to the request through the rule name, so the merchant sees its own reference.
  assert.equal(first.id, req.id);
  assert.equal(first.reference, "Room 1");

  chain.verifyResult = { ok: false, reason: "RULE_SIGNERS_MISMATCH", detail: "bad rule" };
  const fresh = new SmartAccountHoldBackend({
    ...deps,
    reads: {
      ...deps.reads,
      holdCreatedEvents: () =>
        Promise.resolve({ events: [], steps: [], latestLedger: chain.ledger }),
    },
  });
  const again = await fresh.listHolds({ merchant: MERCHANT });
  assert.deepEqual(again[0]?.verification, {
    state: "failed",
    reason: verifyMessage("RULE_SIGNERS_MISMATCH"),
  });
});

test("review, 22 Dec: a hold search that keeps failing is told, and the known holds stay listed", async () => {
  const chain = new FakeChain();
  const deps = chain.deps(memoryStore());
  let down = true;
  const desk = new SmartAccountHoldBackend({
    ...deps,
    reads: {
      ...deps.reads,
      holdCreatedEvents: () =>
        down
          ? Promise.reject(new Error("fetch failed"))
          : Promise.resolve({ events: [], steps: [], latestLedger: chain.ledger }),
    },
  });
  await requested(desk);
  const filter = { merchant: MERCHANT };
  for (const told of [false, false, true, true]) {
    assert.equal((await desk.listHolds(filter)).length, 1);
    assert.equal(desk.listWarning(filter) !== null, told);
  }
  down = false;
  await desk.listHolds(filter);
  assert.equal(desk.listWarning(filter), null);
});

test("a passed check is reused while the hold is unchanged; a failed one is checked again", async () => {
  const chain = new FakeChain();
  const guest = new SmartAccountHoldBackend(chain.deps());
  const deps = chain.deps(memoryStore());
  const merchantSide = new SmartAccountHoldBackend({
    ...deps,
    reads: {
      ...deps.reads,
      holdCreatedEvents: () =>
        Promise.resolve({
          events: [{ account: PAYER, ruleId: 1 }],
          steps: [],
          latestLedger: chain.ledger,
        }),
    },
  });
  const req = await requested(merchantSide);
  await guest.openSharedRequest(new URLSearchParams(merchantSide.shareQuery(req)));
  await guest.approveHold(req.id, chain.payer());
  const listed = async () => {
    const [h] = await merchantSide.listHolds({ merchant: MERCHANT });
    assert.ok(h);
    return h;
  };

  // Hit: polls and the row's own read reuse the passed check.
  assert.equal((await listed()).verification.state, "verified");
  const afterFirst = chain.verifyCalls.length;
  assert.equal((await listed()).verification.state, "verified");
  assert.equal((await merchantSide.getHold(req.id))?.verification.state, "verified");
  assert.equal(chain.verifyCalls.length, afterFirst);

  // A capture runs its own check first, and changes the hold, so the state after it is
  // checked once more (by the capture's own read back); later polls reuse that.
  await merchantSide.capture(
    { holdId: req.id, amount: 5n * USDC, final: false, capturedSeen: 0n },
    merchantSigner(MERCHANT),
  );
  assert.equal(chain.verifyCalls.length, afterFirst + 2);
  const afterCapture = chain.verifyCalls.length;
  assert.equal((await listed()).verification.state, "verified");
  assert.equal(chain.verifyCalls.length, afterCapture);

  // A change on chain that did not go through this desk also counts.
  const h = chain.holds.get(1);
  assert.ok(h);
  h.captured += 1n * USDC;
  await listed();
  assert.equal(chain.verifyCalls.length, afterCapture + 1);

  // A failed check is never kept, and never turns back into "verified" from the cache.
  chain.verifyResult = { ok: false, reason: "RULE_SIGNERS_MISMATCH", detail: "guard off" };
  h.captured += 1n * USDC;
  const failed = { state: "failed", reason: verifyMessage("RULE_SIGNERS_MISMATCH") };
  assert.deepEqual((await listed()).verification, failed);
  assert.deepEqual((await listed()).verification, failed);
  assert.equal(chain.verifyCalls.length, afterCapture + 3);

  // Once the chain passes it again, so does the desk.
  chain.verifyResult = null;
  assert.equal((await listed()).verification.state, "verified");
});

test("capture checks the chain again even when the desk shows a reused pass", async () => {
  const chain = new FakeChain();
  const b = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(b);
  await b.approveHold(req.id, chain.payer());
  assert.equal((await b.getHold(req.id))?.verification.state, "verified");
  assert.equal((await b.getHold(req.id))?.verification.state, "verified");
  const calls = chain.verifyCalls.length;
  const submitted = chain.submitted.length;
  chain.verifyResult = { ok: false, reason: "NOT_FACTORY_ACCOUNT", detail: "not vouched" };
  await assert.rejects(
    b.capture({ holdId: req.id, amount: 5n * USDC, final: false, capturedSeen: 0n }, merchant),
    /not created by the Arrha wallet factory/,
  );
  assert.equal(chain.verifyCalls.length, calls + 1);
  assert.equal(chain.submitted.length, submitted);
});

test("a hold near its end is checked on every read", async () => {
  const chain = new FakeChain();
  // The ledger clock is read again after 30 s; let that pass between reads.
  let t = NOW.getTime();
  const tick = () => {
    t += 31_000;
  };
  const b = new SmartAccountHoldBackend({ ...chain.deps(), now: () => new Date(t) });
  const req = await requested(b);
  await b.approveHold(req.id, chain.payer());
  await b.getHold(req.id);
  const calls = chain.verifyCalls.length;
  tick();
  await b.getHold(req.id);
  assert.equal(chain.verifyCalls.length, calls);
  const h = chain.holds.get(1);
  assert.ok(h);
  // 140 ledgers left: still a pass for the SDK, but too close to its 120-ledger margin to reuse.
  chain.ledger = h.valid_until - 140;
  tick();
  await b.getHold(req.id);
  tick();
  await b.getHold(req.id);
  assert.equal(chain.verifyCalls.length, calls + 2);
  // Inside the margin the SDK refuses it, and the desk says so at once.
  chain.ledger = h.valid_until - 100;
  tick();
  chain.verifyResult = { ok: false, reason: "HOLD_EXPIRES_TOO_SOON", detail: "100 left" };
  assert.deepEqual((await b.getHold(req.id))?.verification, {
    state: "failed",
    reason: verifyMessage("HOLD_EXPIRES_TOO_SOON"),
  });
});

test("a charge looks again when the network could not be read, and sends once", async () => {
  const charge = async (answers: VerifyHoldResult["ok"][] | "never" | "refused") => {
    const chain = new FakeChain();
    const waits: number[] = [];
    const deps = chain.deps();
    let looks = 0;
    const b = new SmartAccountHoldBackend({
      ...deps,
      sleep: (ms) => {
        waits.push(ms);
        return Promise.resolve();
      },
      verifier: {
        verifyHold: (i) => {
          looks += 1;
          if (answers === "refused") {
            const reason = "RULE_SIGNERS_MISMATCH" as const;
            return Promise.resolve({ ok: false as const, reason, detail: "no" });
          }
          if (answers !== "never" && (answers[looks - 1] ?? true)) {
            return deps.verifier.verifyHold(i);
          }
          const reason = looks % 2 ? ("INCONSISTENT_READS" as const) : ("READ_FAILED" as const);
          return Promise.resolve({ ok: false as const, reason, detail: "ledgers 1..9" });
        },
      },
    });
    const req = await requested(b);
    await b.approveHold(req.id, chain.payer());
    looks = 0;
    const sent = chain.submitted.length;
    const input = { holdId: req.id, amount: 5n * USDC, final: false, capturedSeen: 0n };
    const error = await b.capture(input, merchantSigner(MERCHANT)).then(
      () => null,
      (e: unknown) => (e as Error).message,
    );
    return {
      looks: error === null ? null : looks,
      waits,
      sent: chain.submitted.length - sent,
      error,
    };
  };
  const twice = await charge([false, false]);
  assert.equal(twice.error, null);
  assert.deepEqual(twice.waits, [1_000, 2_000]);
  assert.equal(twice.sent, 1);
  // It gives up after some seconds, with nothing signed or sent.
  const never = await charge("never");
  assert.match(never.error ?? "", /could not be read reliably/);
  assert.equal(never.looks, 4);
  assert.equal(never.sent, 0);
  // A real refusal is final at the first look.
  const refused = await charge("refused");
  assert.match(refused.error ?? "", /^Not captured/);
  assert.equal(refused.looks, 1);
  assert.deepEqual([refused.waits, refused.sent], [[], 0]);
});

test("a slow pass that lands after a newer failure is not kept", async () => {
  const chain = new FakeChain();
  const deps = chain.deps();
  let releaseSlow: (() => void) | null = null;
  let call = 0;
  const b = new SmartAccountHoldBackend({
    ...deps,
    verifier: {
      verifyHold: async (i) => {
        call++;
        if (call === 1) {
          // The poll's check: started first, answers last, and passes.
          await new Promise<void>((resolve) => (releaseSlow = resolve));
          return deps.verifier.verifyHold(i);
        }
        if (call === 2) return { ok: false, reason: "RULE_SIGNERS_MISMATCH", detail: "changed" };
        return deps.verifier.verifyHold(i);
      },
    },
  });
  const req = await requested(b);
  await b.approveHold(req.id, chain.payer());
  call = 0;
  const slow = b.getHold(req.id);
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(releaseSlow);
  const newer = await b.getHold(req.id);
  assert.equal(newer?.verification.state, "failed");
  (releaseSlow as () => void)();
  assert.equal((await slow)?.verification.state, "verified");
  // The next read checks the chain again instead of reusing the stale pass.
  await b.getHold(req.id);
  assert.equal(call, 3);
});

test("two tabs of one browser do not overwrite each other", async () => {
  const chain = new FakeChain();
  const store = memoryStore();
  const merchantTab = new SmartAccountHoldBackend(chain.deps(store));
  const guestTab = new SmartAccountHoldBackend(chain.deps(store));
  const req = await requested(merchantTab);
  guestTab.reload();
  await guestTab.approveHold(req.id, chain.payer());
  // The merchant tab has not reloaded; its next write must keep the approval.
  await requested(merchantTab);
  const third = new SmartAccountHoldBackend(chain.deps(store));
  const h = await third.getHold(req.id);
  assert.ok(h);
  assert.equal(h.status, "active");
  assert.equal(h.ruleId, 1);
});

/** The request's "approved" events, as a fresh tab of the browser reads them. */
function approvedEvents(store: KeyValueStore, id: string) {
  const state = JSON.parse(store.getItem(STORAGE_KEY) ?? "{}") as {
    requests?: Record<string, StoredRequest>;
  };
  return (state.requests?.[id]?.events ?? []).filter((e) => e.kind === "approved");
}

test("live, 22 Dec: another tab adopts the hold before the approval answers; the hash still lands", async () => {
  const chain = new FakeChain();
  const store = memoryStore();
  const merchantTab = new SmartAccountHoldBackend(chain.deps(store));
  const walletTab = new SmartAccountHoldBackend(chain.deps(store));
  const otherTab = new SmartAccountHoldBackend(chain.deps(store));
  const req = await requested(merchantTab);
  walletTab.reload();
  otherTab.reload();
  // The hold is on chain; another tab's read adopts it (no hash), and its storage event reaches
  // the wallet tab before the wallet's own approval answers.
  chain.onHoldLanded = async () => {
    await otherTab.listHolds({ payer: PAYER });
    walletTab.reload();
  };
  const done = await walletTab.approveHold(req.id, chain.payer());
  const approved = done.events.filter((e) => e.kind === "approved");
  assert.equal(approved.length, 1, "one approval");
  assert.equal(approved[0]?.txHash, "approve-1", "the result carries the hash");
  assert.deepEqual(
    approvedEvents(store, req.id).map((e) => e.txHash),
    ["approve-1"],
    "storage keeps one approval, with its hash",
  );
  // The tab that adopted first writes again without reloading: it must not drop the hash.
  await requested(otherTab);
  const fresh = new SmartAccountHoldBackend(chain.deps(store));
  const h = await fresh.getHold(req.id);
  assert.deepEqual(
    h?.events.filter((e) => e.kind === "approved").map((e) => e.txHash),
    ["approve-1"],
  );
});

test("live, 22 Dec: the wallet tab's own read adopts the hold first; one approval, with its hash", async () => {
  const chain = new FakeChain();
  const store = memoryStore();
  const merchantTab = new SmartAccountHoldBackend(chain.deps(store));
  const walletTab = new SmartAccountHoldBackend(chain.deps(store));
  const req = await requested(merchantTab);
  walletTab.reload();
  chain.onHoldLanded = () => walletTab.listHolds({ payer: PAYER });
  const done = await walletTab.approveHold(req.id, chain.payer());
  assert.deepEqual(
    done.events.filter((e) => e.kind === "approved").map((e) => e.txHash),
    ["approve-1"],
  );
  assert.deepEqual(
    approvedEvents(store, req.id).map((e) => e.txHash),
    ["approve-1"],
  );
});

test("two tabs that each logged the approval keep its hash, whichever writes last", () => {
  const ours = memoryStore();
  const req = {
    id: "r1",
    amount: "20",
  } as unknown as SharedRequest;
  const a = new LocalStore(ours, () => NOW);
  const sa = a.addRequest(req);
  const b = new LocalStore(ours, () => NOW);
  const sb = b.request("r1");
  assert.ok(sb);
  // Both tabs saw the request at rev 0; each logs the approval once, one with the hash.
  a.update(sa, { status: "approved" }, { kind: "approved", amount: "20", txHash: "tx-a" });
  b.update(sb, { status: "approved" }, { kind: "approved", amount: "20" });
  for (const tab of [new LocalStore(ours, () => NOW), a, b]) {
    tab.reload();
    assert.deepEqual(
      tab
        .request("r1")
        ?.events.filter((e) => e.kind === "approved")
        .map((e) => e.txHash),
      ["tx-a"],
    );
  }
  // A hash is never invented: an approval nobody saw the hash of stays without one.
  const c = new LocalStore(memoryStore(), () => NOW);
  const sc = c.addRequest({ ...req, id: "r2" });
  c.update(sc, { status: "approved" }, { kind: "approved", amount: "20" });
  assert.equal(c.request("r2")?.events.find((e) => e.kind === "approved")?.txHash, undefined);
});

test("a capture the relay only sent is not logged, and nothing is released, until confirmed", async () => {
  const chain = new FakeChain();
  const b = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(b);
  await b.approveHold(req.id, chain.payer());
  chain.pendingThenFail = true;
  await assert.rejects(
    b.capture({ holdId: req.id, amount: 5n * USDC, final: true, capturedSeen: 0n }, merchant),
    (e: unknown) => e instanceof ChainError && e.code === "TX_FAILED",
  );
  // No release was sent after the failed capture, and the history shows no capture.
  assert.deepEqual(
    chain.submitted.map((s) => s.func),
    [`capture:1:${5n * USDC}`],
  );
  const h = await b.getHold(req.id);
  assert.ok(h);
  assert.equal(h.status, "active");
  assert.equal(h.captured, 0n);
  assert.deepEqual(
    h.events.map((e) => e.kind),
    ["requested", "approved"],
  );
});

test("a capture confirmed on chain but not visible in the hold is reported as pending", async () => {
  const chain = new FakeChain();
  const deps = chain.deps();
  const b = new SmartAccountHoldBackend({
    ...deps,
    // The relay says SUCCESS for a capture but the hold does not move (a stale read).
    sender: {
      send: async (sign, who) => {
        const call = await sign();
        return call.func.startsWith("capture")
          ? { hash: "tx-stale", status: "SUCCESS" }
          : deps.sender.send(() => Promise.resolve(call), who);
      },
    },
  });
  const req = await requested(b);
  await b.approveHold(req.id, chain.payer());
  await assert.rejects(
    b.capture({ holdId: req.id, amount: 5n * USDC, final: true, capturedSeen: 0n }, merchant),
    {
      code: "PENDING",
    },
  );
  const h = await b.getHold(req.id);
  assert.equal(
    h?.events.some((e) => e.kind === "captured" || e.kind === "released"),
    false,
  );
});

test("an approval whose answer was lost is adopted, never installed twice", async () => {
  const chain = new FakeChain();
  const b = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(b);
  chain.loseNextAnswer = true;
  const log: HoldRuleParams[] = [];
  const h = await b.approveHold(req.id, chain.payer(log));
  assert.equal(log.length, 1);
  assert.equal(chain.holds.size, 1);
  assert.equal(h.status, "active");
  assert.equal(h.ruleId, 1);
});

test("approving a request again from another device adopts the existing hold", async () => {
  const chain = new FakeChain();
  const merchantSide = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(merchantSide);
  const query = new URLSearchParams(merchantSide.shareQuery(req));
  const first = new SmartAccountHoldBackend(chain.deps());
  await first.openSharedRequest(query);
  await first.approveHold(req.id, chain.payer());
  // A second browser (no local record of the approval) opens the same link and approves.
  const second = new SmartAccountHoldBackend(chain.deps());
  await second.openSharedRequest(query);
  const log: HoldRuleParams[] = [];
  const h = await second.approveHold(req.id, chain.payer(log));
  assert.equal(log.length, 0);
  assert.equal(chain.holds.size, 1);
  assert.equal(h.ruleId, 1);
});

test("slow ledgers make the hold shorter in ledgers, so it still ends by the shown time", async () => {
  const chain = new FakeChain();
  chain.pace = 5.8;
  const b = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(b);
  const log: HoldRuleParams[] = [];
  const h = await b.approveHold(req.id, chain.payer(log));
  const ledgers = (log[0]?.validUntilLedger ?? 0) - 1000;
  assert.equal(ledgers, Math.floor(3600 / 7.25));
  // Even at 7 s a ledger the last capturable ledger closes within the hour.
  assert.ok(ledgers * 7 <= 3600);
  // The shown expiry comes from valid_until and is never later than the requested time.
  assert.ok(new Date(h.expiresAt).getTime() <= NOW.getTime() + 3600_000);
  assert.equal(h.validUntilLedger, 1000 + ledgers);
});

test("requests over 31 days are refused, and captures stop at the shown time", async () => {
  const chain = new FakeChain();
  let now = NOW;
  const b = new SmartAccountHoldBackend({ ...chain.deps(), now: () => now });
  await assert.rejects(
    b.createHoldRequest({
      merchant: MERCHANT,
      merchantName: "Hotel",
      reference: "",
      token: TOKEN,
      amount: USDC,
      expiresAt: new Date(NOW.getTime() + 32 * 86_400_000),
    }),
    { code: "BAD_STATE" },
  );
  const req = await requested(b);
  await b.approveHold(req.id, chain.payer());
  now = new Date(NOW.getTime() + 3600_000);
  await assert.rejects(
    b.capture({ holdId: req.id, amount: USDC, final: false, capturedSeen: 0n }, merchant),
    {
      code: "EXPIRED",
    },
  );
  assert.equal(chain.submitted.length, 0);
});

test("control and bidi characters are removed from a shared request", async () => {
  const chain = new FakeChain();
  const b = new SmartAccountHoldBackend(chain.deps());
  const req = await b.createHoldRequest({
    merchant: MERCHANT,
    merchantName: "Hotel‮latag‬\nFront",
    reference: "Room\u0000 1‏",
    token: TOKEN,
    amount: USDC,
    expiresAt: new Date(NOW.getTime() + 3600_000),
  });
  assert.equal(req.merchantName, "Hotellatag Front");
  assert.equal(req.reference, "Room 1");
});

test("a capture stays in the history when the final release after it fails", async () => {
  const chain = new FakeChain();
  const b = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(b);
  await b.approveHold(req.id, chain.payer());
  chain.refuseReleases = true;
  await assert.rejects(
    b.capture({ holdId: req.id, amount: 5n * USDC, final: true, capturedSeen: 0n }, merchant),
    /relay unavailable/,
  );
  const h = await b.getHold(req.id);
  assert.ok(h);
  assert.equal(h.status, "active");
  assert.equal(h.captured, 5n * USDC);
  assert.deepEqual(
    h.events.map((e) => [e.kind, e.txHash]),
    [
      ["requested", undefined],
      ["approved", "approve-1"],
      ["captured", "tx-1"],
    ],
  );
});

test("an over-capture the policy itself raised is named, with what is left", async () => {
  const chain = new FakeChain();
  const b = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(b);
  await b.approveHold(req.id, chain.payer());
  // As our own simulation of the refused call reports it: the policy raised #8 (OverCapture).
  chain.failNext = [
    new ChainCallError(`HostError: contract:${POLICY}, topics:[error, Error(Contract, #8)]`, []),
  ];
  await assert.rejects(
    b.capture({ holdId: req.id, amount: 5n * USDC, final: false, capturedSeen: 0n }, merchant),
    (e: unknown) =>
      e instanceof Error &&
      "code" in e &&
      e.code === "OVER_CAPTURE" &&
      e.message.includes("(20.00 USDC)"),
  );
  assert.equal(chain.holds.get(1)?.captured, 0n);
});

/** Merchant and guest on two devices: separate local stores, one chain. */
function twoDevices(chain: FakeChain, merchantStore: KeyValueStore = memoryStore()) {
  const deps = chain.deps(merchantStore);
  const merchantSide = new SmartAccountHoldBackend({
    ...deps,
    reads: {
      ...deps.reads,
      holdCreatedEvents: () =>
        Promise.resolve({
          events: [...chain.holds.keys()].map((ruleId) => ({ account: PAYER, ruleId })),
          steps: [],
          latestLedger: chain.ledger,
        }),
    },
  });
  const guest = new SmartAccountHoldBackend(chain.deps(memoryStore()));
  return { merchantSide, guest };
}

test("a hold approved on another device can be captured and released by the merchant", async () => {
  const chain = new FakeChain();
  const { merchantSide, guest } = twoDevices(chain);
  const req = await requested(merchantSide);
  await guest.openSharedRequest(new URLSearchParams(merchantSide.shareQuery(req)));
  await guest.approveHold(req.id, chain.payer());

  const [listed] = await merchantSide.listHolds({ merchant: MERCHANT });
  assert.equal(listed?.id, req.id);
  assert.equal(listed.status, "active");
  assert.equal((await merchantSide.getHold(req.id))?.status, "active");

  const captured = await merchantSide.capture(
    { holdId: req.id, amount: 5n * USDC, final: false, capturedSeen: 0n },
    merchant,
  );
  assert.equal(captured.captured, 5n * USDC);
  assert.equal(captured.status, "active");
  assert.equal(captured.reference, "Room 1");
  assert.deepEqual(
    captured.events.map((e) => e.kind),
    ["requested", "approved", "captured"],
  );

  const released = await merchantSide.release(req.id, merchant, 5n * USDC);
  assert.equal(released.status, "released");
  assert.deepEqual(
    chain.submitted.map((s) => s.func),
    [`capture:1:${5n * USDC}`, "release:1"],
  );
});

test("a merchant can capture a hold approved elsewhere before listing it", async () => {
  const chain = new FakeChain();
  const { merchantSide, guest } = twoDevices(chain);
  const req = await requested(merchantSide);
  await guest.openSharedRequest(new URLSearchParams(merchantSide.shareQuery(req)));
  await guest.approveHold(req.id, chain.payer());

  // The detail view before any scan still shows the request; the capture finds the hold itself.
  const h = await merchantSide.capture(
    { holdId: req.id, amount: 20n * USDC, capturedSeen: 0n },
    merchant,
  );
  assert.equal(h.status, "captured");
  assert.equal(h.payer, PAYER);
});

test("a hold that does not match the request is never taken as its approval", async () => {
  for (const change of [
    { authorized: 19n * USDC },
    { merchant: OTHER },
    { token: POLICY },
  ] satisfies Partial<ChainHold>[]) {
    const chain = new FakeChain();
    const { merchantSide } = twoDevices(chain);
    const req = await requested(merchantSide);
    // A rule named after the request, but for other terms.
    chain.ruleNames.set(1, `arrha ${req.id}`);
    chain.holds.set(1, {
      rule_id: 1,
      token: TOKEN,
      merchant: MERCHANT,
      authorized: 20n * USDC,
      captured: 0n,
      valid_until: chain.ledger + 500,
      released: false,
      ...change,
    });
    await merchantSide.listHolds({ merchant: MERCHANT });
    assert.equal((await merchantSide.getHold(req.id))?.status, "requested");
    await assert.rejects(
      merchantSide.capture(
        { holdId: req.id, amount: 5n * USDC, final: false, capturedSeen: 0n },
        merchant,
      ),
      { code: "BAD_STATE" },
    );
    assert.equal(chain.submitted.length, 0);
  }
});

test("a guest on a second device sees a hold approved on the first as approved", async () => {
  const chain = new FakeChain();
  const { merchantSide, guest } = twoDevices(chain);
  const req = await requested(merchantSide);
  const query = new URLSearchParams(merchantSide.shareQuery(req));
  await guest.openSharedRequest(query);
  await guest.approveHold(req.id, chain.payer());

  const second = new SmartAccountHoldBackend(chain.deps(memoryStore()));
  await second.openSharedRequest(query);
  const [mine] = await second.listHolds({ payer: PAYER });
  assert.equal(mine?.id, req.id);
  assert.equal(mine.reference, "Room 1");
  assert.deepEqual(await second.listHolds({ status: ["requested"] }), []);
  assert.equal((await second.getHold(req.id))?.status, "active");
});

test("a request approved elsewhere cannot be cancelled; one cancelled first can still be released", async () => {
  const chain = new FakeChain();
  const { merchantSide, guest } = twoDevices(chain);
  const req = await requested(merchantSide);
  const query = new URLSearchParams(merchantSide.shareQuery(req));
  await guest.openSharedRequest(query);
  await guest.approveHold(req.id, chain.payer());
  await assert.rejects(merchantSide.cancelRequest(req.id), { code: "BAD_STATE" });
  assert.equal((await merchantSide.getHold(req.id))?.status, "active");

  // The merchant cancels before the guest's approval reaches the chain.
  const late = await requested(merchantSide);
  await merchantSide.cancelRequest(late.id);
  await guest.openSharedRequest(new URLSearchParams(merchantSide.shareQuery(late)));
  await guest.approveHold(late.id, chain.payer());
  await merchantSide.listHolds({ merchant: MERCHANT });
  await assert.rejects(
    merchantSide.capture({ holdId: late.id, amount: 5n * USDC, capturedSeen: 0n }, merchant),
    {
      code: "BAD_STATE",
    },
  );
  await merchantSide.release(late.id, merchant, 0n);
  assert.equal(chain.holds.get(2)?.released, true);
  assert.equal(chain.holds.get(2)?.captured, 0n);
});

test("the payer removes a closed hold's rule with exactly the SDK's call", async () => {
  const chain = new FakeChain();
  const { merchantSide, guest } = twoDevices(chain);
  const req = await requested(merchantSide);
  await guest.openSharedRequest(new URLSearchParams(merchantSide.shareQuery(req)));
  await guest.approveHold(req.id, chain.payer());
  await merchantSide.capture({ holdId: req.id, amount: 5n * USDC, capturedSeen: 0n }, merchant);

  const calls: ExpectedCall[] = [];
  const res = await guest.removeClosedHold(req.id, chain.payer([], calls));
  assert.equal(res.txHash, "remove-1-1");
  const [call] = calls;
  assert.equal(call?.contractId, PAYER);
  assert.equal(call.functionName, "remove_context_rule");
  assert.equal(chain.holds.size, 0);
  assert.deepEqual(await guest.listHolds({ payer: PAYER }), []);

  // The merchant keeps its own record of the hold, from its log.
  const [kept] = await merchantSide.listHolds({ merchant: MERCHANT });
  assert.equal(kept?.id, req.id);
  assert.equal(kept.status, "released");
  assert.equal(kept.captured, 5n * USDC);
  assert.equal((await merchantSide.getHold(req.id))?.status, "released");
});

test("an active hold is never offered to the passkey for removal", async () => {
  const chain = new FakeChain();
  const b = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(b);
  await b.approveHold(req.id, chain.payer());
  const calls: ExpectedCall[] = [];
  await assert.rejects(b.removeClosedHold(req.id, chain.payer([], calls)), { code: "BAD_STATE" });
  assert.equal(calls.length, 0);
  assert.equal(chain.holds.size, 1);
  // Someone else's wallet cannot remove it either.
  const other = {
    ...chain.payer(),
    address: "CB64D3G7SM2RTH6JSGG34DDTFTQ5CFDKVDZJZSODMCX4NJ2HV2KN7OHT",
  };
  await assert.rejects(b.removeClosedHold(req.id, other), { code: "WRONG_SIGNER" });
});

test("expired and fully captured holds can be removed", async () => {
  const chain = new FakeChain();
  const b = new SmartAccountHoldBackend(chain.deps());
  const a = await requested(b);
  const c = await requested(b);
  await b.approveHold(a.id, chain.payer());
  await b.approveHold(c.id, chain.payer());
  await b.capture({ holdId: c.id, amount: 20n * USDC, final: false, capturedSeen: 0n }, merchant);
  await b.removeClosedHold(c.id, chain.payer()); // captured in full, still within its time
  await assert.rejects(b.removeClosedHold(a.id, chain.payer()), { code: "BAD_STATE" });
  chain.ledger += 10_000; // past valid_until
  await b.removeClosedHold(a.id, chain.payer());
  assert.equal(chain.holds.size, 0);
});

test("a hold the RPC does not return right after approval is never shown as removed", async () => {
  const chain = new FakeChain();
  const merchantStore = memoryStore();
  const { merchantSide, guest } = twoDevices(chain, merchantStore);
  const req = await requested(merchantSide);
  await guest.openSharedRequest(new URLSearchParams(merchantSide.shareQuery(req)));
  await guest.approveHold(req.id, chain.payer());
  await merchantSide.listHolds({ merchant: MERCHANT });

  chain.hideHolds.add(1); // a lagging node: get_hold says None, the hold is active
  for (const h of [
    (await merchantSide.listHolds({ merchant: MERCHANT }))[0],
    await merchantSide.getHold(req.id),
  ]) {
    assert.equal(h?.id, req.id);
    assert.equal(h.status, "active");
    assert.equal(h.verification.state, "failed"); // so the console offers no capture
  }
  // Even past the request's time, a hold the account still lists is not taken as removed.
  const later = new SmartAccountHoldBackend({
    ...chain.deps(merchantStore),
    now: () => new Date(NOW.getTime() + 2 * 3600_000),
  });
  const stillListed = await later.getHold(req.id);
  assert.equal(stillListed?.status, "active");
  assert.equal(stillListed.verification.state, "failed");

  chain.hideHolds.clear();
  assert.equal((await merchantSide.getHold(req.id))?.verification.state, "verified");
});

test("a removed hold whose time has not passed stays unverified until it has", async () => {
  const chain = new FakeChain();
  const { merchantSide, guest } = twoDevices(chain);
  const req = await requested(merchantSide);
  await guest.openSharedRequest(new URLSearchParams(merchantSide.shareQuery(req)));
  await guest.approveHold(req.id, chain.payer());
  await merchantSide.listHolds({ merchant: MERCHANT });
  chain.ledger += 10_000; // the hold's ledgers ran out before the request's time
  await guest.removeClosedHold(req.id, chain.payer());
  const h = await merchantSide.getHold(req.id);
  assert.equal(h?.status, "active");
  assert.equal(h.verification.state, "failed");
});

test("a removal of unknown fate is polled, never sent twice", async () => {
  const chain = new FakeChain();
  const b = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(b);
  await b.approveHold(req.id, chain.payer());
  await b.release(req.id, merchant, 0n);

  const calls: ExpectedCall[] = [];
  chain.pendingRemoval = { lands: true };
  await assert.rejects(b.removeClosedHold(req.id, chain.payer([], calls)), { code: "PENDING" });
  await assert.rejects(b.removeClosedHold(req.id, chain.payer([], calls)), { code: "PENDING" });
  assert.equal(calls.length, 1, "no second signature while the first may land");
  chain.unconfirmed.clear(); // it landed
  const res = await b.removeClosedHold(req.id, chain.payer([], calls));
  assert.equal(res.txHash, "remove-1-1");
  assert.equal(calls.length, 1);
});

test("a removal that failed on chain is sent again", async () => {
  const chain = new FakeChain();
  const b = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(b);
  await b.approveHold(req.id, chain.payer());
  await b.release(req.id, merchant, 0n);

  const calls: ExpectedCall[] = [];
  chain.pendingRemoval = { lands: false };
  await assert.rejects(b.removeClosedHold(req.id, chain.payer([], calls)), { code: "TX_FAILED" });
  const res = await b.removeClosedHold(req.id, chain.payer([], calls));
  assert.equal(res.txHash, "remove-1-2");
  assert.equal(calls.length, 2);
  assert.equal(chain.holds.size, 0);
});

test("listTransfers shows the payer's own sends, not captures, and reads on from the last ledger", async () => {
  const chain = new FakeChain();
  const backend = new SmartAccountHoldBackend(chain.deps());
  const ev = (txHash: string, to: string, amount: bigint, ledger: number) => ({
    txHash,
    to,
    amount,
    ledger,
    at: new Date(NOW.getTime() + ledger * 1000).toISOString(),
  });
  chain.transferEvents = [ev("aa", OTHER, 3n * USDC, 990), ev("cc", MERCHANT, 5n * USDC, 995)];
  chain.captureTxs = ["cc"];
  const first = await backend.listTransfers(PAYER, TOKEN);
  assert.deepEqual(
    first.map((t) => [t.txHash, t.to, t.amount]),
    [["aa", OTHER, 3n * USDC]],
  );
  assert.equal(chain.transferReads[0], Math.max(1, 1000 - 120_960));

  chain.ledger = 1010;
  chain.transferEvents.push(ev("bb", OTHER, 1n * USDC, 1005));
  const second = await backend.listTransfers(PAYER, TOKEN);
  assert.deepEqual(
    second.map((t) => t.txHash),
    ["bb", "aa"],
  );
  assert.equal(chain.transferReads[1], 1000);
});

test("listTransfers rejects when the chain cannot be read, then reads the same range again", async () => {
  const chain = new FakeChain();
  const backend = new SmartAccountHoldBackend(chain.deps());
  chain.transfersDown = true;
  await assert.rejects(backend.listTransfers(PAYER, TOKEN), /fetch failed/);
  chain.transfersDown = false;
  assert.deepEqual(await backend.listTransfers(PAYER, TOKEN), []);
  assert.equal(chain.transferReads[0], chain.transferReads[1]);
});

/** The chain moves on by `hours`; ledgers close every 5 s. */
function later(chain: FakeChain, hours: number): string {
  chain.time = new Date(chain.time.getTime() + hours * 3_600_000);
  chain.ledger += hours * 720;
  return chain.time.toISOString();
}
function step(chain: FakeChain, kind: HoldStepEvent["kind"], usdc: bigint, txHash: string) {
  const at = chain.time.toISOString();
  const amount = usdc * USDC;
  chain.steps.push({ kind, account: PAYER, ruleId: 1, amount, at, txHash, ledger: chain.ledger });
}

/** $20 approved on this phone for two nights, $14 charged and $6 released at the desk after 26 h. */
async function twoNights(b: SmartAccountHoldBackend, chain: FakeChain) {
  const req = await b.createHoldRequest({
    merchant: MERCHANT,
    merchantName: "Hotel",
    reference: "Room 1",
    token: TOKEN,
    amount: 20n * USDC,
    expiresAt: new Date(NOW.getTime() + 60 * 3_600_000),
  });
  await b.approveHold(req.id, chain.payer());
  step(chain, "approved", 20n, "approve-1");
  const charged = later(chain, 26);
  const hold = chain.holds.get(1);
  assert.ok(hold);
  hold.captured = 14n * USDC;
  hold.released = true;
  step(chain, "captured", 14n, "tx-charge");
  step(chain, "released", 6n, "tx-release");
  return charged;
}
const story = (h: HoldRecord | undefined) =>
  h?.events
    .filter((e) => e.kind !== "requested")
    .map((e) => [e.kind, e.at, e.txHash ?? null] as const);

test("Android test, 24 Dec: a charge at the desk has its own time and hash on the phone, not the approval's", async () => {
  const chain = new FakeChain();
  const b = new SmartAccountHoldBackend(chain.deps());
  const charged = await twoNights(b, chain);
  let told = 0;
  b.subscribe(() => told++);
  // The holds are read before the events answer: no time yet, and none borrowed.
  const [first] = await b.listHolds({ payer: PAYER });
  assert.deepEqual(story(first), [
    ["approved", NOW.toISOString(), "approve-1"],
    ["captured", null, null],
    ["released", null, null],
  ]);
  assert.ok(first && closedAt(first) === null);
  // The read of the sends that runs anyway tells the times, and the page is told once.
  await b.listTransfers(PAYER, TOKEN);
  await b.listTransfers(PAYER, TOKEN);
  assert.equal(told, 1);
  const [h] = await b.listHolds({ payer: PAYER });
  assert.deepEqual(story(h), [
    ["approved", NOW.toISOString(), "approve-1"],
    ["captured", charged, "tx-charge"],
    ["released", charged, "tx-release"],
  ]);
  assert.ok(h && closedAt(h) === charged);
});

test("the times stay after the network forgot the events, and a hold recovered on a new phone gets them", async () => {
  const chain = new FakeChain();
  const store = memoryStore();
  const b = new SmartAccountHoldBackend(chain.deps(store));
  const charged = await twoNights(b, chain);
  const fresh = new SmartAccountHoldBackend(chain.deps());
  await b.listTransfers(PAYER, TOKEN);
  await fresh.listTransfers(PAYER, TOKEN);
  const [recovered] = await fresh.listHolds({ payer: PAYER });
  assert.deepEqual(story(recovered), [
    ["approved", NOW.toISOString(), "approve-1"],
    ["captured", charged, "tx-charge"],
    ["released", charged, "tx-release"],
  ]);
  chain.steps = [];
  later(chain, 24 * 9);
  const again = new SmartAccountHoldBackend(chain.deps(store));
  const [h] = await again.listHolds({ payer: PAYER });
  assert.ok(h && closedAt(h) === charged);
});

test("charges in parts: each has its time; what nobody dated is one row without a time", async () => {
  const chain = new FakeChain();
  const b = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(b);
  await b.approveHold(req.id, chain.payer());
  const hold = chain.holds.get(1);
  assert.ok(hold);
  hold.captured = 9n * USDC;
  step(chain, "captured", 4n, "tx-b");
  await b.listTransfers(PAYER, TOKEN);
  const [h] = await b.listHolds({ payer: PAYER });
  assert.deepEqual(
    h?.events.filter((e) => e.kind === "captured").map((e) => [e.amount, e.txHash ?? null]),
    [
      [5n * USDC, null],
      [4n * USDC, "tx-b"],
    ],
  );
});

test("a hold that ran out ended at its last ledger, on the phone and at the desk", async () => {
  const chain = new FakeChain();
  const b = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(b); // one hour, sized in slow ledgers: 576 of them, 48 min at 5 s
  await b.approveHold(req.id, chain.payer());
  later(chain, 2);
  const ended = new Date(NOW.getTime() + 576 * 5_000).toISOString();
  const [phone] = await b.listHolds({ payer: PAYER });
  const [desk] = await b.listHolds({ merchant: MERCHANT });
  assert.ok(phone && desk);
  assert.equal(closedAt(phone), ended);
  assert.equal(closedAt(desk), ended);
  // Dated once: a later read does not move it.
  later(chain, 24 * 3);
  const [h] = await b.listHolds({ payer: PAYER });
  assert.ok(h && closedAt(h) === ended);
});

test("a hold that ran out long ago ends at the time shown, or has no time when no request is here", async () => {
  const chain = new FakeChain();
  const b = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(b);
  await b.approveHold(req.id, chain.payer());
  later(chain, 24 * 3);
  const [h] = await b.listHolds({ payer: PAYER });
  assert.ok(h && closedAt(h) === req.expiresAt);
  const [stranger] = await new SmartAccountHoldBackend(chain.deps()).listHolds({ payer: PAYER });
  assert.ok(stranger?.status === "expired" && closedAt(stranger) === null);
});

const pending = { code: "PENDING" };

test("Android test, 24 Dec: an approval lost on the way is found when it lands, and never asked twice meanwhile", async () => {
  const chain = new FakeChain();
  const store = memoryStore();
  const b = new SmartAccountHoldBackend(chain.deps(store));
  const req = await requested(b);
  const log: HoldRuleParams[] = [];
  chain.lostInFlight = true;
  await assert.rejects(b.approveHold(req.id, chain.payer(log)), pending);
  // Not on chain yet: a second try, also after a reload, opens no passkey.
  const reloaded = new SmartAccountHoldBackend(chain.deps(store));
  await assert.rejects(reloaded.approveHold(req.id, chain.payer(log)), pending);
  assert.equal(log.length, 1);
  await chain.land();
  step(chain, "approved", 20n, "tx-late");
  await reloaded.listTransfers(PAYER, TOKEN);
  const [h] = await reloaded.listHolds({ payer: PAYER });
  // The hold on chain is the answer, with the hash the chain's own event has.
  assert.equal(h?.id, req.id);
  assert.equal(h.events.find((e) => e.kind === "approved")?.txHash, "tx-late");
  assert.equal(chain.holds.size, 1);
});

test("an approval that never landed can be given again once its time has passed", async () => {
  const chain = new FakeChain();
  const b = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(b);
  chain.lostInFlight = true;
  await assert.rejects(b.approveHold(req.id, chain.payer()), pending);
  chain.time = new Date(NOW.getTime() + SETTLE_MS);
  assert.equal((await b.approveHold(req.id, chain.payer())).status, "active");
  assert.equal(chain.holds.size, 1);
});

test("a charge, a release and a send of unknown fate keep the next one waiting", async () => {
  const chain = new FakeChain();
  const b = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(b);
  await b.approveHold(req.id, chain.payer());
  const five = { holdId: req.id, amount: 5n * USDC, final: false, capturedSeen: 0n };

  chain.lostInFlight = true;
  await assert.rejects(b.capture(five, merchant), pending);
  await assert.rejects(b.capture(five, merchant), pending);
  await assert.rejects(b.release(req.id, merchant, 0n), pending);
  assert.deepEqual(chain.submitted, []);
  await chain.land();
  // It landed: the desk may go on at once, and the guest paid it once.
  assert.equal((await b.getHold(req.id))?.captured, 5n * USDC);
  chain.lostInFlight = true;
  // A release is safe to repeat, so it needs no second press.
  assert.equal((await b.release(req.id, merchant, 5n * USDC)).status, "released");

  chain.lostInFlight = true;
  const send = () => b.payerTransfer(chain.payer(), TOKEN, OTHER, USDC);
  await assert.rejects(send(), pending);
  await assert.rejects(send(), pending);
  assert.equal(chain.balance, 45n * USDC);
  await chain.land();
  await send();
  assert.equal(chain.balance, 43n * USDC);
});

// ---- Android retest, 24 Dec: another button, a reload, a stale screen. What is on chain changes
// between two reads, as it did on testnet.

const changed = { code: "CHANGED" };
const settled = new Date(NOW.getTime() + SETTLE_MS);
const kindsOf = (h: HoldRecord | undefined) => h?.events.map((e) => e.kind);

/** Lets a call that will never answer get as far as it can. */
const turns = () => new Promise((r) => setTimeout(r, 5));

/** An approval whose answer was lost (or never came), and the wallet page opened again. */
async function lostApproval(how: "lost" | "reloaded in the middle") {
  const chain = new FakeChain();
  const store = memoryStore();
  const b = new SmartAccountHoldBackend(chain.deps(store));
  const req = await requested(b);
  if (how === "lost") {
    chain.lostInFlight = true;
    await assert.rejects(b.approveHold(req.id, chain.payer()), pending);
  } else {
    chain.hang = true;
    void b.approveHold(req.id, chain.payer());
    await turns();
  }
  return { chain, id: req.id, after: new SmartAccountHoldBackend(chain.deps(store)) };
}

for (const how of ["lost", "reloaded in the middle"] as const) {
  test(`decline, approval ${how}, not landed yet: refused, and the hold is found when it lands`, async () => {
    const { chain, id, after } = await lostApproval(how);
    const [open] = await after.listHolds({ status: ["requested"] });
    assert.equal(open?.pending?.kind, "approve");
    await assert.rejects(after.declineHold(id, PAYER), pending);
    await assert.rejects(after.cancelRequest(id), pending);
    await chain.land();
    const [h] = await after.listHolds({ payer: PAYER });
    assert.equal(h?.id, id);
    assert.equal(h.status, "active");
    assert.equal(h.pending, undefined);
    assert.deepEqual(kindsOf(h), ["requested", "approved"]);
  });

  test(`decline, approval ${how}, landed before the page opened again: the hold is the answer`, async () => {
    const { chain, id, after } = await lostApproval(how);
    await chain.land();
    await assert.rejects(after.declineHold(id, PAYER), /already approved/);
    const [h] = await after.listHolds({ payer: PAYER });
    assert.deepEqual([h?.id, h?.status], [id, "active"]);
    assert.deepEqual(kindsOf(h), ["requested", "approved"]);
  });

  test(`decline, approval ${how}, never landed: accepted once the chain rules it out`, async () => {
    const { chain, id, after } = await lostApproval(how);
    chain.time = settled;
    assert.equal((await after.listHolds({ status: ["requested"] }))[0]?.pending, undefined);
    assert.equal((await after.declineHold(id, PAYER)).status, "declined");
    assert.equal(chain.holds.size, 0);
  });
}

test("decline: the approval lands between its two looks at the chain, whichever read that is", async () => {
  for (let reads = 0; reads < 4; reads++) {
    const { chain, id, after } = await lostApproval("lost");
    chain.landsInReads = reads;
    await assert.rejects(after.declineHold(id, PAYER));
    await after.listHolds({ payer: PAYER });
    await after.listHolds({ payer: PAYER });
    const [h] = await after.listHolds({ payer: PAYER });
    assert.deepEqual(kindsOf(h), ["requested", "approved"], String(reads));
  }
});

test("neither side closes a request while the chain cannot be read", async () => {
  const chain = new FakeChain();
  const deps = chain.deps();
  const down = () => Promise.reject(new Error("fetch failed"));
  const b = new SmartAccountHoldBackend({
    ...deps,
    reads: { ...deps.reads, getHolds: down, holdCreatedEvents: down },
  });
  const req = await requested(b);
  await assert.rejects(b.declineHold(req.id, PAYER), /fetch failed/);
  await assert.rejects(b.cancelRequest(req.id), /fetch failed/);
  assert.equal((await b.getHold(req.id))?.status, "requested");
});

test("a hold approved on another device wins over a decline here", async () => {
  const chain = new FakeChain();
  const phone = new SmartAccountHoldBackend(chain.deps());
  const tablet = new SmartAccountHoldBackend(chain.deps());
  const req = await requested(phone);
  const query = new URLSearchParams(phone.shareQuery(req));
  await tablet.openSharedRequest(query);
  assert.equal((await phone.declineHold(req.id, PAYER)).status, "declined");
  await tablet.approveHold(req.id, chain.payer());
  const holds = await phone.listHolds({ payer: PAYER });
  assert.deepEqual(holds.map(kindsOf), [["requested", "approved"]]);
});

/** A hold whose $5 charge lost its answer (or never got one), and the desk opened again. */
async function lostCharge(how: "lost" | "reloaded in the middle") {
  const chain = new FakeChain();
  const store = memoryStore();
  const b = new SmartAccountHoldBackend(chain.deps(store));
  const req = await requested(b);
  await b.approveHold(req.id, chain.payer());
  const five = { holdId: req.id, amount: 5n * USDC, final: false, capturedSeen: 0n };
  if (how === "lost") {
    chain.lostInFlight = true;
    await assert.rejects(b.capture(five, merchant), pending);
  } else {
    chain.hang = true;
    void b.capture(five, merchant);
    await turns();
  }
  return { chain, five, id: req.id, b, after: new SmartAccountHoldBackend(chain.deps(store)) };
}

for (const how of ["lost", "reloaded in the middle"] as const) {
  test(`charge ${how}, landed: a screen that still shows the old hold charges nothing more`, async () => {
    const { chain, five, id, b, after } = await lostCharge(how);
    for (const desk of [b, after]) await assert.rejects(desk.capture(five, merchant), pending);
    await chain.land();
    for (const desk of [b, after]) {
      await assert.rejects(desk.capture(five, merchant), changed);
      await assert.rejects(desk.release(id, merchant, 0n), changed);
    }
    assert.equal(chain.submitted.length, 1);
    assert.equal(chain.holds.get(1)?.captured, 5n * USDC);
    // The screen that shows the charge may go on.
    const seen = await after.getHold(id);
    assert.equal(seen?.pending, undefined);
    await after.capture({ ...five, capturedSeen: seen?.captured ?? 0n }, merchant);
    assert.equal(chain.holds.get(1)?.captured, 10n * USDC);
  });

  test(`charge ${how}, never landed: every screen waits, then it may be charged once`, async () => {
    const { chain, five, id, after } = await lostCharge(how);
    assert.equal((await after.getHold(id))?.pending?.kind, "capture");
    chain.time = settled;
    assert.equal((await after.getHold(id))?.pending, undefined);
    await after.capture(five, merchant);
    assert.equal(chain.holds.get(1)?.captured, 5n * USDC);
  });
}

test("a charge that lands between any two reads is never made twice from one screen", async () => {
  for (let reads = 0; reads < 8; reads++) {
    const { chain, five, after } = await lostCharge("lost");
    chain.landsInReads = reads;
    for (let tap = 0; tap < 4; tap++) await assert.rejects(after.capture(five, merchant));
    await chain.landUnlessItDid();
    assert.equal(chain.holds.get(1)?.captured, 5n * USDC, String(reads));
  }
});

/** A relay refusal, as the relay client throws it. */
const refusal = (reason: string) =>
  Object.assign(new Error(reason), { reason, code: "UNAVAILABLE" });

/** An active hold, a clock that moves with the pauses, and a final $5 charge of it. */
async function finalCharge() {
  const chain = new FakeChain();
  const sleep = (ms: number) => {
    chain.time = new Date(chain.time.getTime() + ms);
    return Promise.resolve();
  };
  const b = new SmartAccountHoldBackend({ ...chain.deps(), sleep });
  const req = await requested(b);
  await b.approveHold(req.id, chain.payer());
  const charge = () =>
    b.capture({ holdId: req.id, amount: 5n * USDC, final: true, capturedSeen: 0n }, merchant);
  return { chain, b, id: req.id, charge };
}

for (const reason of [
  "NOT_LANDED",
  "NETWORK_UNAVAILABLE",
  "NETWORK_BUSY",
  "CHAIN_STATE_UNAVAILABLE",
  "lost",
]) {
  test(`sealed (filming, 25 Dec): a final charge ends by itself when its release meets ${reason}`, async () => {
    const { chain, charge } = await finalCharge();
    const error = reason === "lost" ? new HoldError("PENDING", LOST_ANSWER) : refusal(reason);
    let releases = 0;
    chain.beforeRelay = (func) => {
      if (func.startsWith("release") && ++releases <= 2) throw error;
    };
    assert.equal((await charge()).status, "released");
    assert.equal(releases, 3);
    assert.deepEqual(
      chain.submitted.map((s) => s.func),
      [`capture:1:${5n * USDC}`, "release:1"],
    );
  });
}

test("sealed (filming, 25 Dec): a release that cannot be confirmed leaves the hold free to release", async () => {
  const { chain, b, id, charge } = await finalCharge();
  let down = true;
  chain.beforeRelay = (func) => {
    if (func.startsWith("release") && down) throw new HoldError("PENDING", LOST_ANSWER);
  };
  const from = chain.time.getTime();
  await assert.rejects(charge(), { code: "RELEASE_AGAIN" });
  assert.ok(chain.time.getTime() - from <= RELEASE_WITHIN_MS);
  const h = await b.getHold(id);
  assert.equal(h?.captured, 5n * USDC);
  assert.equal(h.pending, undefined, "no button waits for it");
  down = false;
  assert.equal((await b.release(id, merchant, 5n * USDC)).status, "released");
  assert.equal(chain.submitted.filter((s) => s.func.startsWith("capture")).length, 1);
});

test("sealed (filming, 25 Dec): a charge that was not sent is never repeated, and may be tried at once", async () => {
  for (const reason of ["NETWORK_UNAVAILABLE", "NOT_LANDED"]) {
    const { chain, b, id, charge } = await finalCharge();
    let charges = 0;
    chain.beforeRelay = (func) => {
      if (func.startsWith("capture") && ++charges === 1) throw refusal(reason);
    };
    await assert.rejects(charge(), { reason });
    assert.equal(charges, 1);
    assert.equal((await b.getHold(id))?.pending, undefined);
    assert.equal((await charge()).status, "released");
    assert.equal(charges, 2);
  }
});

test("sealed (review, 25 Dec, M2): a late release answer never clears the mark of a charge", async () => {
  const chain = new FakeChain();
  const store = memoryStore();
  const deps = chain.deps(store);
  let answer: ((e: Error) => void) | null = null;
  // The release leaves and is answered long after; the desk gave up on it by then.
  const slow = new SmartAccountHoldBackend({
    ...deps,
    sender: {
      send: async (sign) => {
        await sign();
        chain.time = new Date(chain.time.getTime() + SETTLE_MS);
        return new Promise((_, reject) => (answer = reject));
      },
    },
  });
  const other = new SmartAccountHoldBackend(chain.deps(store));
  const req = await requested(other);
  await other.approveHold(req.id, chain.payer());
  slow.reload();
  void slow.release(req.id, merchant, 0n).catch(() => undefined);
  await turns();
  assert.ok(answer);
  // Its time is over, so a charge may go; that charge's own answer is lost.
  chain.lostInFlight = true;
  const five = { holdId: req.id, amount: 5n * USDC, final: false, capturedSeen: 0n };
  await assert.rejects(other.capture(five, merchant), pending);
  (answer as (e: Error) => void)(refusal("NOT_LANDED"));
  await turns();
  await assert.rejects(other.capture(five, merchant), pending, "one charge is on its way");
  assert.equal((await other.getHold(req.id))?.pending?.kind, "capture");
});

test("sealed (review, 25 Dec, M2): a release that was given up signs and sends nothing later", async () => {
  const chain = new FakeChain();
  const deps = chain.deps();
  let sent = 0;
  chain.beforeRelay = (func) => {
    if (func.startsWith("release")) sent += 1;
  };
  let sign: (() => void) | null = null;
  let reads: number | null = null;
  const b = new SmartAccountHoldBackend({
    ...deps,
    reads: {
      ...deps.reads,
      getHold: (a, id) => {
        // Nearly all of its time is gone once it starts.
        if (reads !== null && ++reads === 2)
          chain.time = new Date(chain.time.getTime() + RELEASE_WITHIN_MS - 50);
        return deps.reads.getHold(a, id);
      },
    },
    merchantCalls: {
      ...deps.merchantCalls,
      release: async (s, a, id) => {
        await new Promise<void>((r) => (sign = r));
        return deps.merchantCalls.release(s, a, id);
      },
    },
  });
  const req = await requested(b);
  await b.approveHold(req.id, chain.payer());
  reads = 0;
  await assert.rejects(b.release(req.id, merchant, 0n), { code: "RELEASE_AGAIN" });
  assert.ok(sign);
  (sign as () => void)();
  await turns();
  assert.equal(sent, 0);
  assert.equal(chain.holds.get(1)?.released, false);
});

test("sealed (review, 25 Dec, L5): a repeated release refused because the hold is closed is a success", async () => {
  const { chain, charge } = await finalCharge();
  let releases = 0;
  chain.beforeRelay = (func) => {
    if (!func.startsWith("release")) return;
    releases += 1;
    const h = chain.holds.get(1);
    assert.ok(h);
    if (releases === 1) throw new HoldError("PENDING", LOST_ANSWER);
    // The first one lands between this one's read and its simulation.
    h.released = true;
    throw refusal("SIMULATION_ERROR");
  };
  assert.equal((await charge()).status, "released");
  assert.equal(releases, 2);
  // Refused for another reason, with the hold still open: a failure.
  const open = await finalCharge();
  open.chain.beforeRelay = (func) => {
    if (func.startsWith("release")) throw refusal("SIMULATION_ERROR");
  };
  const failure: unknown = await open.charge().then(
    () => null,
    (e: unknown) => e,
  );
  assert.ok(chargeWasDone(failure) && !mayHaveBeenSent(failure));
  // The error says which transaction the charge was, as the hold's own record does.
  const event = (await open.b.getHold(open.id))?.events.find((e) => e.kind === "captured");
  assert.ok(event?.txHash);
  assert.equal(chargeHash(failure), event.txHash);
});

test("sealed (review, 25 Dec, M1): a lost charge says its transaction when it is known", async () => {
  const chain = new FakeChain();
  const deps = chain.deps();
  const b = new SmartAccountHoldBackend({
    ...deps,
    sender: {
      send: async (sign, who) => {
        const call = await sign();
        if (!call.func.startsWith("capture"))
          return deps.sender.send(() => Promise.resolve(call), who);
        chain.unconfirmed.add("tx-ours");
        return { hash: "tx-ours", status: "PENDING" };
      },
    },
  });
  const req = await requested(b);
  await b.approveHold(req.id, chain.payer());
  const charge = { holdId: req.id, amount: 5n * USDC, final: true, capturedSeen: 0n };
  await assert.rejects(b.capture(charge, merchant), (e) => {
    assert.ok(e instanceof HoldError && e.txHash === "tx-ours");
    assert.equal(chargeWasDone(e), false);
    return true;
  });
  assert.equal(await b.landed("tx-ours"), false);
  chain.unconfirmed.delete("tx-ours");
  assert.equal(await b.landed("tx-ours"), true);
});

test("a release never goes over a charge that may still land", async () => {
  const { chain, id, after } = await lostCharge("lost");
  await assert.rejects(after.release(id, merchant, 0n), pending);
  assert.deepEqual(chain.submitted, []);
});

test("a final charge that landed without its release: the rest is released, not charged again", async () => {
  const { chain, five, id, after } = await lostCharge("lost");
  await chain.land();
  await assert.rejects(after.capture({ ...five, final: true }, merchant), changed);
  assert.equal((await after.release(id, merchant, 5n * USDC)).status, "released");
  assert.equal(chain.holds.get(1)?.captured, 5n * USDC);
});

test("a lost send is not settled by a charge or a top-up that moves the balance meanwhile", async () => {
  const chain = new FakeChain();
  const store = memoryStore();
  const b = new SmartAccountHoldBackend(chain.deps(store));
  const send = (from: SmartAccountHoldBackend) =>
    from.payerTransfer(chain.payer(), TOKEN, OTHER, USDC);
  await send(b);
  chain.lostInFlight = true;
  await assert.rejects(send(b), pending);
  chain.balance += 100n * USDC;
  const after = new SmartAccountHoldBackend(chain.deps(store));
  // Enough for the reloaded page to say "Sent" when it lands, and never for the first one.
  const waiting = after.pendingSend(PAYER);
  assert.deepEqual(waiting?.send, { to: OTHER, amount: USDC, known: ["spend-1"] });
  await assert.rejects(send(after), pending);
  await chain.land();
  await after.listTransfers(PAYER, TOKEN);
  assert.equal(after.pendingSend(PAYER), null);
  assert.equal(chain.spends, 2);
});

test("a send that never landed: said only after a full read that starts once it cannot land", async () => {
  const chain = new FakeChain();
  const store = memoryStore();
  const b = new SmartAccountHoldBackend(chain.deps(store));
  chain.lostInFlight = true;
  await assert.rejects(b.payerTransfer(chain.payer(), TOKEN, OTHER, USDC), pending);
  const after = new SmartAccountHoldBackend(chain.deps(store));
  const never = async () => {
    await after.listTransfers(PAYER, TOKEN).catch(() => null);
    return after.openSend(PAYER)?.neverLanded;
  };
  assert.equal(await never(), false, "it may still land");
  chain.time = new Date(chain.time.getTime() + SETTLE_MS - 1000);
  assert.equal(await never(), false, "a second too early");
  chain.time = new Date(chain.time.getTime() + 2000);
  chain.transfersDown = true;
  assert.equal(await never(), false, "the chain did not answer");
  chain.transfersDown = false;
  chain.readsBehind = 1;
  assert.equal(await never(), false, "the read stopped before the latest ledger");
  chain.readsBehind = 0;
  assert.equal(await never(), true);
  after.forgetSend(PAYER);
  assert.equal(after.openSend(PAYER), null);
});

test("a send that landed while the page was away is never called lost, and an old one is not judged", async () => {
  for (const away of [SETTLE_MS * 3, 2 * 86_400_000]) {
    const chain = new FakeChain();
    const store = memoryStore();
    const b = new SmartAccountHoldBackend(chain.deps(store));
    chain.lostInFlight = true;
    await assert.rejects(b.payerTransfer(chain.payer(), TOKEN, OTHER, USDC), pending);
    const lands = away < 86_400_000;
    if (lands) await chain.land();
    chain.time = new Date(chain.time.getTime() + away);
    const after = new SmartAccountHoldBackend(chain.deps(store));
    assert.equal(after.openSend(PAYER) !== null, lands, "the page can still say that it landed");
    await after.listTransfers(PAYER, TOKEN);
    assert.equal(after.openSend(PAYER), null);
  }
});

test("a cancelled passkey leaves nothing pending; a removal of unknown fate is not sent again after a reload", async () => {
  const chain = new FakeChain();
  const store = memoryStore();
  const b = new SmartAccountHoldBackend(chain.deps(store));
  const req = await requested(b);
  const cancelled = {
    ...chain.payer(),
    signHoldRule: () => Promise.reject(new Error("cancelled")),
  };
  await assert.rejects(b.approveHold(req.id, cancelled), /cancelled/);
  assert.equal((await b.getHold(req.id))?.pending, undefined);
  await b.approveHold(req.id, chain.payer());
  await b.release(req.id, merchant, 0n);
  chain.lostInFlight = true;
  await assert.rejects(b.removeClosedHold(req.id, chain.payer()), pending);
  const after = new SmartAccountHoldBackend(chain.deps(store));
  await assert.rejects(after.removeClosedHold(req.id, chain.payer()), pending);
  assert.equal(chain.removals, 0);
});

// ---- Final Android check, 24 Dec (F1): the demo's desk reads one hold only, and never searched
// the chain, so an approval from a second phone, or one whose answer was lost, never showed.

/** Desk browsers on one store, whose RPC keeps events by ledger, and counts the searches. */
function waitingDesk(chain: FakeChain) {
  const store = memoryStore();
  const writes = { n: 0 };
  const counted: KeyValueStore = {
    getItem: (k) => store.getItem(k),
    setItem: (k, v) => {
      writes.n++;
      store.setItem(k, v);
    },
  };
  const landedAt = new Map<number, number>();
  const rpc = { down: false, searches: 0 };
  const deps = chain.deps(counted);
  const open = () =>
    new SmartAccountHoldBackend({
      ...deps,
      reads: {
        ...deps.reads,
        holdCreatedEvents: (_f, start) => {
          rpc.searches++;
          if (rpc.down) return Promise.reject(new Error("fetch failed"));
          for (const id of chain.holds.keys()) {
            if (!landedAt.has(id)) landedAt.set(id, chain.ledger);
          }
          return Promise.resolve({
            events: [...landedAt]
              .filter(([, ledger]) => ledger >= start)
              .map(([ruleId, ledger]) => ({ account: PAYER, ruleId, ledger })),
            steps: [],
            latestLedger: chain.ledger,
          });
        },
      },
    });
  /** The desk's next poll. */
  const later = (ms = 3_000) => {
    chain.time = new Date(chain.time.getTime() + ms);
    chain.ledger += Math.max(1, Math.round(ms / 5_000));
  };
  return { open, rpc, later, writes };
}

async function onSecondPhone(chain: FakeChain, desk: SmartAccountHoldBackend, req: HoldRecord) {
  const phone = new SmartAccountHoldBackend(chain.deps(memoryStore()));
  await phone.openSharedRequest(new URLSearchParams(desk.shareQuery(req)));
  return phone;
}

const demoScreen = (id: string, h: HoldRecord | null, chain: FakeChain) =>
  deskView({ ...newStory(), holdId: id, query: "" }, h, chain.time.getTime()).screen;

test("F1: the demo's desk sees an approval made on a second phone", async () => {
  const chain = new FakeChain();
  const { open, rpc, later } = waitingDesk(chain);
  const desk = open();
  const req = await requested(desk);
  later();
  assert.equal(demoScreen(req.id, await desk.getHold(req.id), chain), "waiting");
  const phone = await onSecondPhone(chain, desk, req);
  await phone.approveHold(req.id, chain.payer());
  later();
  const seen = await desk.getHold(req.id);
  assert.equal(seen?.status, "active");
  assert.equal(seen.verification.state, "verified");
  assert.equal(demoScreen(req.id, seen, chain), "charge");
  // Known: no more searches.
  const { searches } = rpc;
  later();
  await desk.getHold(req.id);
  assert.equal(rpc.searches, searches);
});

test("F1: also after a reload, and after searches that failed", async () => {
  const chain = new FakeChain();
  const { open, rpc, later } = waitingDesk(chain);
  const req = await requested(open());
  const phone = await onSecondPhone(chain, open(), req);
  await phone.approveHold(req.id, chain.payer());
  later();
  rpc.down = true;
  const desk = open();
  for (let i = 0; i < 4; i++) {
    assert.equal((await desk.getHold(req.id))?.status, "requested", "a failed search never throws");
    later();
  }
  assert.equal(desk.listWarning({ merchant: MERCHANT }), null, "the list's own count is untouched");
  rpc.down = false;
  assert.equal((await desk.getHold(req.id))?.status, "active");
  assert.equal((await open().getHold(req.id))?.status, "active");
});

test("F1: one phone, the approval's answer lost: the desk finds the hold by itself", async () => {
  const chain = new FakeChain();
  const { open, later } = waitingDesk(chain);
  const b = open();
  const req = await requested(b);
  chain.lostInFlight = true;
  await assert.rejects(b.approveHold(req.id, chain.payer()), { code: "PENDING" });
  later();
  const waiting = await open().getHold(req.id);
  assert.equal(waiting?.pending?.kind, "approve");
  await chain.land();
  later();
  assert.equal((await open().getHold(req.id))?.status, "active");
});

test("F1: an approval that lands just after the request's end is still found, then the search ends", async () => {
  const hour = 3600_000;
  for (const lands of [true, false]) {
    const chain = new FakeChain();
    const { open, rpc, later } = waitingDesk(chain);
    const desk = open();
    const req = await requested(desk);
    const phone = await onSecondPhone(chain, desk, req);
    chain.lostInFlight = lands;
    if (lands) await assert.rejects(phone.approveHold(req.id, chain.payer()), { code: "PENDING" });
    chain.time = new Date(NOW.getTime() + hour + 20_000);
    assert.equal((await desk.getHold(req.id))?.status, "requested");
    await chain.land();
    later();
    const h = await desk.getHold(req.id);
    assert.equal(h?.status, lands ? "active" : "requested");
    if (lands) continue;
    later(SETTLE_MS);
    await desk.getHold(req.id);
    const { searches } = rpc;
    later();
    await desk.getHold(req.id);
    assert.equal(rpc.searches, searches, "nothing can land any more");
  }
});

test("the home's recent holds: approved on another phone, then charged", async () => {
  const chain = new FakeChain();
  const { open, later } = waitingDesk(chain);
  const desk = open();
  const older = await requested(desk);
  chain.time = new Date(chain.time.getTime() + 1_000);
  const req = await requested(desk);
  const phone = await onSecondPhone(chain, desk, req);
  await phone.approveHold(req.id, chain.payer());
  later();
  // The home reads nothing else: no desk page, no demo is open to find the approval for it.
  const home = open();
  const states = async (n: number) =>
    (await home.listHolds({ recent: n })).map((h) => [h.id, h.status]);
  assert.deepEqual(await states(5), [
    [req.id, "active"],
    [older.id, "requested"],
  ]);
  assert.deepEqual(await states(1), [[req.id, "active"]]);
  await desk.capture(
    { holdId: req.id, amount: 20n * USDC, final: true, capturedSeen: 0n },
    merchantSigner(MERCHANT),
  );
  assert.deepEqual(await states(1), [[req.id, "captured"]]);
});

test("the home's recent holds after a testnet reset: the old ones are gone", async () => {
  const chain = new FakeChain();
  chain.ledger = 3_000_000;
  const { open, later } = waitingDesk(chain);
  const desk = open();
  const req = await requested(desk);
  const phone = await onSecondPhone(chain, desk, req);
  await phone.approveHold(req.id, chain.payer());
  later();
  const states = async () => (await open().listHolds({ recent: 5 })).map((h) => [h.id, h.status]);
  assert.deepEqual(await states(), [[req.id, "active"]]);

  chain.holds.clear();
  chain.ledger = 0; // A node that has no ledger to tell yet: no reason to forget anything.
  assert.deepEqual(await states(), [[req.id, "active"]]);
  assert.equal(open().lostHolds(MERCHANT), false);

  chain.ledger = 5_000;
  assert.deepEqual(await states(), []);
  assert.equal(open().lostHolds(MERCHANT), true, "the desk is still told");
});

test("F1: a hold with other terms is never taken, and does not hide the real one", async () => {
  for (const change of [
    { authorized: 19n * USDC },
    { merchant: OTHER },
    { token: POLICY },
  ] satisfies Partial<ChainHold>[]) {
    const chain = new FakeChain();
    chain.balance = 100n * USDC;
    const { open, later } = waitingDesk(chain);
    const desk = open();
    const req = await requested(desk);
    const wrong = {
      rule_id: 1,
      token: TOKEN,
      merchant: MERCHANT,
      authorized: 20n * USDC,
      captured: 0n,
      valid_until: chain.ledger + 500,
      released: false,
      ...change,
    };
    chain.nextRule = 2;
    chain.holds.set(1, wrong);
    chain.ruleNames.set(1, `arrha ${req.id}`);
    // The right terms under another name are not this request's either.
    chain.holds.set(9, { ...wrong, rule_id: 9, ...{ authorized: 20n * USDC, merchant: MERCHANT } });
    chain.ruleNames.set(9, "arrha another1");
    later();
    assert.equal((await desk.getHold(req.id))?.status, "requested");
    const phone = await onSecondPhone(chain, desk, req);
    await phone.approveHold(req.id, chain.payer());
    later();
    const h = await desk.getHold(req.id);
    assert.equal(h?.status, "active");
    assert.equal(h.ruleId, 2);
  }
});

test("F1: the wait is cheap: one search per poll, few writes, and none on the guest's side", async () => {
  const chain = new FakeChain();
  const { open, rpc, later, writes } = waitingDesk(chain);
  const desk = open();
  const req = await requested(desk);
  await desk.getHold(req.id);
  assert.equal(rpc.searches, 0, "nobody approves within a moment");
  later();
  await Promise.all([desk.getHold(req.id), desk.getHold(req.id)]);
  assert.equal(rpc.searches, 1, "two reads share one search");
  const before = writes.n;
  for (let i = 0; i < 20; i++) {
    later();
    await desk.getHold(req.id);
  }
  assert.equal(rpc.searches, 21);
  assert.equal(writes.n, before, "each write wakes the other windows");

  const { searches } = rpc;
  const guest = open();
  await guest.openSharedRequest(new URLSearchParams(desk.shareQuery(req)));
  await guest.listHolds({ status: ["requested"] });
  await guest.listHolds({ payer: PAYER });
  assert.equal(rpc.searches, searches);
});

test("a cancelled request that was approved anyway and given back was a hold", async () => {
  const chain = new FakeChain();
  const { merchantSide, guest } = twoDevices(chain);
  const req = await requested(merchantSide);
  await guest.openSharedRequest(new URLSearchParams(merchantSide.shareQuery(req)));
  await merchantSide.cancelRequest(req.id);
  assert.equal((await merchantSide.getHold(req.id))?.status, "cancelled");
  await guest.approveHold(req.id, chain.payer());
  await merchantSide.listHolds({ merchant: MERCHANT });
  assert.equal((await merchantSide.release(req.id, merchant, 0n)).status, "released");
  // Also once the guest removed the closed hold's rule: only the desk's own log is left.
  await guest.removeClosedHold(req.id, chain.payer());
  for (const h of [
    ...(await merchantSide.listHolds()),
    ...(await merchantSide.listHolds({ merchant: MERCHANT })),
  ]) {
    assert.equal(outcomeLine(h), "Released $20 to the guest");
  }
});
