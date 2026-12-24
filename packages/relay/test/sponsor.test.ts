/** Pipeline behaviour beyond "which reason": what gets signed, sent, counted and skipped. */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  Keypair,
  Networks,
  TransactionBuilder,
  type FeeBumpTransaction,
  type Transaction,
} from "@stellar/stellar-sdk";
import {
  checkRelayCall,
  decodeRelayBody,
  type Action,
  type DecodedCall,
} from "../src/allowlist.ts";
import {
  DEFAULT_ADD_HOLD_FEE_CEILING_STROOPS,
  DEFAULT_CREATE_WALLET_FEE_CEILING_STROOPS,
  DEFAULT_FEE_CEILING_STROOPS,
  feeCeilings,
} from "../src/config.ts";
import { dripUsdc } from "../src/faucet.ts";
import { MemoryRateLimitStore } from "../src/rate-limit.ts";
import { MemoryWalletRegistry } from "../src/registry.ts";
import {
  FEE_BUDGET_KEY,
  LEDGER_CACHE_MS,
  SUBMIT_WAIT_MS,
  SponsorLane,
  TX_TIMEOUT_S,
  sponsorCall,
  type SponsorDeps,
  type SponsorResult,
} from "../src/sponsor.ts";
import {
  FakeNetwork,
  LATEST,
  addHoldRule,
  capture,
  contract,
  createWallet,
  executeTransfer,
  gAddress,
  invoke,
  release,
  removeRule,
  testConfig,
  toBody,
  u32,
  type Call,
} from "./fixtures.ts";

const cfg = testConfig();
const sponsor = Keypair.random();
const meta = { ip: "203.0.113.7" };
let net: FakeNetwork;
let deps: SponsorDeps;

function dec(c: Call): DecodedCall {
  const d = decodeRelayBody(toBody(c));
  assert.ok(d.ok);
  return d;
}

function isTx(t: Transaction | FeeBumpTransaction | undefined): t is Transaction {
  return t !== undefined && "operations" in t;
}

beforeEach(() => {
  net = new FakeNetwork(cfg);
  deps = {
    config: cfg,
    sponsor,
    network: net,
    limits: new MemoryRateLimitStore(),
    registry: new MemoryWalletRegistry(),
    queue: new SponsorLane(),
    now: () => 1,
  };
});

describe("sponsorCall", () => {
  it("wallet creation: sponsor is source and only signer, fee within ceiling, auth byte-identical", async () => {
    const call = createWallet(cfg);
    const r = await sponsorCall(dec(call), meta, deps);
    assert.ok(r.ok, r.ok ? "" : r.reason);
    assert.equal(r.status, "SUCCESS");
    assert.match(r.hash, /^[0-9a-f]{64}$/);
    const [tx] = net.sent;
    assert.ok(isTx(tx));
    assert.equal(tx.source, sponsor.publicKey());
    assert.ok(BigInt(tx.fee) <= BigInt(cfg.feeCeilings.createWallet));
    assert.equal(tx.signatures.length, 1);
    const [sig] = tx.signatures;
    assert.ok(sig && sponsor.verify(Buffer.from(tx.hash()), Buffer.from(sig.signature.toBytes())));
    const [op] = tx.operations;
    assert.ok(op?.type === "invokeHostFunction");
    assert.equal(op.auth?.[0]?.toXdr("base64"), call.auth[0]?.toXdr("base64"));
    assert.deepEqual(net.simModes, ["enforce"], "the relay never lets simulation record new auth");
  });

  it("payer calls on a verified Arrha wallet", async () => {
    const account = net.wallet();
    for (const c of [
      addHoldRule(cfg, account),
      executeTransfer(cfg, account, gAddress()),
      net.removal(account),
    ]) {
      const r = await sponsorCall(dec(c), meta, deps);
      assert.ok(r.ok, r.ok ? "" : r.reason);
    }
  });

  it("capture and release when the hold belongs to the merchant", async () => {
    const account = net.wallet();
    const merchant = gAddress();
    net.hold(account, 3, merchant);
    assert.ok((await sponsorCall(dec(capture(cfg, account, merchant)), meta, deps)).ok);
    assert.ok((await sponsorCall(dec(release(cfg, account, merchant)), meta, deps)).ok);
  });

  describe("capture and release only for Arrha wallets (audit F2)", () => {
    // The policy lets any self-authorizing contract record holds, so a hold record proves nothing
    // about the account: a contract the factory did not deploy is refused before any hold is read.
    it("a non-Arrha contract that recorded its own hold is refused for capture and release", async () => {
      const impostor = contract();
      const merchant = gAddress();
      net.hold(impostor, 3, merchant);
      for (const c of [capture(cfg, impostor, merchant), release(cfg, impostor, merchant)]) {
        const r = await sponsorCall(dec(c), meta, deps);
        assert.equal(r.ok ? "ALLOWED" : r.reason, "NOT_ARRHA_WALLET");
      }
      assert.ok(!net.reads.includes("get_hold"), net.reads.join(","));
      assert.equal(net.simulated.length, 0);
      assert.equal(net.sent.length, 0);
    });

    it("a contract with the kit wasm but not vouched for by the factory is refused", async () => {
      const account = net.wallet();
      net.arrha.delete(account);
      const merchant = gAddress();
      net.hold(account, 3, merchant);
      for (const c of [capture(cfg, account, merchant), release(cfg, account, merchant)]) {
        const r = await sponsorCall(dec(c), meta, deps);
        assert.equal(r.ok ? "ALLOWED" : r.reason, "NOT_ARRHA_WALLET");
      }
      assert.equal(net.sent.length, 0);
    });

    it("a failed factory read refuses capture and release (fail-closed)", async () => {
      const account = net.wallet();
      const merchant = gAddress();
      net.hold(account, 3, merchant);
      net.readFails = true;
      for (const c of [capture(cfg, account, merchant), release(cfg, account, merchant)]) {
        const r = await sponsorCall(dec(c), meta, deps);
        assert.equal(r.ok ? "ALLOWED" : r.reason, "CHAIN_STATE_UNAVAILABLE");
      }
      assert.equal(net.sent.length, 0);
    });
  });

  describe("rule removal: only the rule of a closed hold", () => {
    for (const state of ["captured", "released", "expired"] as const) {
      it(`allowed for a ${state} hold`, async () => {
        const account = net.wallet();
        net.closedHold(account, 5, state);
        const r = await sponsorCall(dec(removeRule(account, 5)), meta, deps);
        assert.ok(r.ok, r.ok ? "" : r.reason);
      });
    }

    const refused: [string, (account: string) => Call, string][] = [
      [
        "an active hold",
        (a) => {
          net.hold(a, 5, gAddress());
          return removeRule(a, 5);
        },
        "HOLD_ACTIVE",
      ],
      [
        "a hold in another token",
        (a) => {
          net.closedHold(a, 5, "released", contract());
          return removeRule(a, 5);
        },
        "HOLD_TOKEN",
      ],
      [
        "a hold whose valid_until is the latest ledger",
        (a) => {
          net.closedHold(a, 5, "lastLedger");
          return removeRule(a, 5);
        },
        "HOLD_ACTIVE",
      ],
      [
        "a partly captured, unexpired, unreleased hold",
        (a) => {
          net.closedHold(a, 5, "partial");
          return removeRule(a, 5);
        },
        "HOLD_ACTIVE",
      ],
      [
        "a closed hold that exists only on another account",
        (a) => {
          net.closedHold(net.wallet(), 5);
          return removeRule(a, 5);
        },
        "HOLD_NOT_FOUND",
      ],
      ["a rule with no hold", (a) => removeRule(a, 6), "HOLD_NOT_FOUND"],
      ["the guard's rule 0", (a) => removeRule(a, 0), "RULE_PROTECTED"],
    ];
    for (const [name, make, reason] of refused) {
      it(`refused for ${name}, before anything is simulated or sent`, async () => {
        const r = await sponsorCall(dec(make(net.wallet())), meta, deps);
        assert.equal(r.ok ? "ALLOWED" : r.reason, reason);
        assert.equal(net.simulated.length, 0);
        assert.equal(net.sent.length, 0);
      });
    }

    it("a wallet the factory did not make is refused before any hold is read", async () => {
      const account = contract();
      net.closedHold(account, 5);
      const r = await sponsorCall(dec(removeRule(account, 5)), meta, deps);
      assert.equal(r.ok ? "ALLOWED" : r.reason, "NOT_ARRHA_WALLET");
      assert.ok(!net.reads.includes("get_hold"), net.reads.join(","));
    });

    it("a second removal of the same rule is refused while the first may still land", async () => {
      let t = 1_000;
      const d = { ...deps, now: () => t };
      const account = net.wallet();
      net.closedHold(account, 5);
      net.pollStatus = "NOT_FOUND"; // sent, not confirmed yet
      const first = await sponsorCall(dec(removeRule(account, 5)), meta, d);
      assert.ok(first.ok && first.status === "PENDING");
      const again = await sponsorCall(dec(removeRule(account, 5)), { ip: "198.51.100.9" }, d);
      assert.equal(again.ok ? "ALLOWED" : again.reason, "REMOVAL_IN_FLIGHT");
      assert.equal(net.sent.length, 1, "nothing more was sent or paid for");
      // Another rule of the same wallet is not held up.
      net.closedHold(account, 6);
      assert.ok((await sponsorCall(dec(removeRule(account, 6)), meta, d)).ok);
      // Past the longest wait and the time bound the first one has landed or never will.
      t += SUBMIT_WAIT_MS + TX_TIMEOUT_S * 1000;
      net.settleInFlight(false);
      assert.ok((await sponsorCall(dec(removeRule(account, 5)), meta, d)).ok);
    });

    it("a removal that failed on chain can be sent again at once", async () => {
      const account = net.wallet();
      net.closedHold(account, 5);
      net.pollStatus = "FAILED";
      const failed = await sponsorCall(dec(removeRule(account, 5)), meta, deps);
      assert.equal(failed.ok ? "ALLOWED" : failed.reason, "TX_FAILED");
      net.pollStatus = "SUCCESS";
      assert.ok((await sponsorCall(dec(removeRule(account, 5)), meta, deps)).ok);
    });

    it("a hold becomes removable once it has expired", async () => {
      const account = net.wallet();
      net.hold(account, 5, gAddress()); // valid until latest + 100
      assert.equal(
        await sponsorCall(dec(removeRule(account, 5)), meta, deps).then((r) =>
          r.ok ? "ALLOWED" : r.reason,
        ),
        "HOLD_ACTIVE",
      );
      net.closedHold(account, 5, "expired");
      assert.ok((await sponsorCall(dec(removeRule(account, 5)), meta, deps)).ok);
    });
  });

  it("reports PENDING when the network has not confirmed yet", async () => {
    net.pollStatus = "NOT_FOUND";
    const r = await sponsorCall(dec(createWallet(cfg)), meta, deps);
    assert.ok(r.ok && r.status === "PENDING");
  });

  it("a wallet without the kit wasm is refused even if the factory vouches for it", async () => {
    const account = net.wallet();
    net.wasm.set(account, "00".repeat(32));
    const r = await sponsorCall(dec(net.removal(account)), meta, deps);
    assert.equal(r.ok ? "ALLOWED" : r.reason, "NOT_ARRHA_WALLET");
    assert.equal(net.sent.length, 0);
  });

  it("a kit wallet the factory did not deploy is refused (e.g. guard added late)", async () => {
    const account = net.wallet();
    net.arrha.delete(account);
    const r = await sponsorCall(dec(executeTransfer(cfg, account, gAddress())), meta, deps);
    assert.equal(r.ok ? "ALLOWED" : r.reason, "NOT_ARRHA_WALLET");
  });

  it("a hold in another token is refused", async () => {
    const account = net.wallet();
    const merchant = gAddress();
    net.hold(account, 3, merchant, contract());
    const r = await sponsorCall(dec(release(cfg, account, merchant)), meta, deps);
    assert.equal(r.ok ? "ALLOWED" : r.reason, "HOLD_TOKEN");
  });

  it("an unexpected contract return shape is a refusal, not a pass", async () => {
    const account = net.wallet();
    net.readOverride = u32(7);
    const r = await sponsorCall(dec(net.removal(account)), meta, deps);
    assert.equal(r.ok ? "ALLOWED" : r.reason, "CHAIN_STATE_UNAVAILABLE");
  });

  it("resource + inclusion fee over the ceiling is refused", async () => {
    net.minResourceFee = String(cfg.feeCeilings.createWallet - 50);
    const r = await sponsorCall(dec(createWallet(cfg)), meta, deps);
    assert.equal(r.ok ? "ALLOWED" : r.reason, "FEE_OVER_CEILING");
    assert.equal(net.sent.length, 0);
  });

  it("a configured lower ceiling is honoured", async () => {
    const low = testConfig({ ...cfg, feeCeilings: { ...cfg.feeCeilings, createWallet: 10_000 } });
    const r = await sponsorCall(dec(createWallet(low)), meta, { ...deps, config: low });
    assert.equal(r.ok ? "ALLOWED" : r.reason, "FEE_OVER_CEILING");
  });

  describe("each action has its own fee ceiling (the fee offered may equal it, not pass it)", () => {
    const merchant = gAddress();
    const calls: Record<Action, (account: string) => Call> = {
      createWallet: () => createWallet(cfg),
      addHold: (a) => addHoldRule(cfg, a),
      capture: (a) => capture(cfg, a, merchant),
      execute: (a) => executeTransfer(cfg, a, gAddress()),
      release: (a) => release(cfg, a, merchant),
      removeRule: (a) => removeRule(a, 4),
    };
    const actions: readonly Action[] = [
      "createWallet",
      "addHold",
      "capture",
      "execute",
      "release",
      "removeRule",
    ];
    for (const action of actions) {
      const make = calls[action];
      it(action, async () => {
        const cap = cfg.feeCeilings[action];
        const run = async (fee: number): Promise<string> => {
          const n = new FakeNetwork(cfg);
          const a = n.wallet();
          n.hold(a, 3, merchant);
          n.closedHold(a, 4);
          n.minResourceFee = String(fee - 100); // + the 100-stroop inclusion fee
          const d = { ...deps, network: n, queue: new SponsorLane() };
          const r = await sponsorCall(dec(make(a)), meta, d);
          return r.ok ? "ALLOWED" : r.reason;
        };
        assert.equal(await run(cap), "ALLOWED");
        assert.equal(await run(cap + 1), "FEE_OVER_CEILING");
      });
    }
  });

  /** The default ceilings, with a budget that covers them (the shared fixture's is 0.1 XLM). */
  const withDefaults = () =>
    testConfig({
      ...cfg,
      feeCeilings: feeCeilings({}),
      relayLimits: { ...cfg.relayLimits, feeBudgetStroopsPerDay: 500_000_000 },
    });

  it("default ceilings: hold approval at 22 Dec's 0.645 XLM passes, at 1.51 XLM is refused", async () => {
    const defaults = withDefaults();
    const run = async (fee: number): Promise<string> => {
      const n = new FakeNetwork(defaults);
      n.minResourceFee = String(fee - 100);
      const d = { ...deps, config: defaults, network: n, queue: new SponsorLane() };
      const r = await sponsorCall(dec(addHoldRule(defaults, n.wallet())), meta, d);
      return r.ok ? "ALLOWED" : r.reason;
    };
    assert.equal(await run(6_449_341), "ALLOWED");
    assert.equal(await run(15_100_000), "FEE_OVER_CEILING");
  });

  it("default ceilings: wallet creation passes at 22 Dec's 0.614 XLM and with the factory's daily TTL catch-up (1.21 XLM); above 2 XLM it is refused with a plain message", async () => {
    const defaults = withDefaults();
    const run = async (fee: number) => {
      const n = new FakeNetwork(defaults);
      n.minResourceFee = String(fee - 100);
      const d = { ...deps, config: defaults, network: n, queue: new SponsorLane() };
      return sponsorCall(dec(createWallet(defaults)), meta, d);
    };
    assert.ok((await run(6_136_372)).ok);
    assert.ok((await run(12_056_055)).ok);
    const over = await run(20_100_000);
    assert.ok(!over.ok);
    assert.equal(over.reason, "FEE_OVER_CEILING");
    assert.match(
      over.detail ?? "",
      /createWallet: fee 20099900 \(resource\) over ceiling 20000000/,
    );
    assert.equal(
      over.message,
      "This step costs more than the demo covers right now. Nothing was sent. Please try again in a minute; if it keeps happening, let us know.",
    );
  });

  it("default ceilings: wallet creation fits its measured cost, ordinary calls get 0.6 XLM", () => {
    const c = feeCeilings({});
    assert.equal(c.createWallet, DEFAULT_CREATE_WALLET_FEE_CEILING_STROOPS);
    assert.ok(c.createWallet >= 12_056_055 * 1.5, "50 % over 22 Dec's 12,056,055 (TTL catch-up)");
    assert.ok(c.addHold >= 6_449_341 * 2, "twice 22 Dec's 6,449,341 stroops");
    assert.equal(c.addHold, DEFAULT_ADD_HOLD_FEE_CEILING_STROOPS);
    for (const k of ["capture", "execute", "release", "removeRule", "faucetTransfer"] as const) {
      assert.equal(c[k], DEFAULT_FEE_CEILING_STROOPS);
    }
    assert.ok(c.execute >= 2_811_260 * 2, "twice 22 Dec's passkey send (2,811,260 stroops)");
    const tight = feeCeilings({ ARRHA_FEE_CEILING_STROOPS: 400_000 });
    assert.equal(tight.capture, 400_000);
    assert.equal(
      tight.addHold,
      DEFAULT_ADD_HOLD_FEE_CEILING_STROOPS,
      "the override is for ordinary calls",
    );
  });

  it("simulation errors are reported with the first line as detail", async () => {
    net.simError = "HostError: Error(Auth, InvalidAction)\nbacktrace…";
    const r = await sponsorCall(dec(createWallet(cfg)), meta, deps);
    assert.ok(!r.ok);
    assert.equal(r.detail, "HostError: Error(Auth, InvalidAction)");
  });

  it("non-allowlisted calls never reach simulation or the rate limiter", async () => {
    const account = net.wallet();
    for (let i = 0; i < 20; i++) {
      const r = await sponsorCall(dec(invoke(account, "upgrade", [], account)), meta, deps);
      assert.equal(r.ok ? "ALLOWED" : r.reason, "CONTRACT_UNKNOWN");
    }
    assert.equal(net.simulated.length, 0);
    assert.ok(
      (await sponsorCall(dec(net.removal(account)), meta, deps)).ok,
      "budget untouched by denied calls",
    );
  });

  it("auth expiry is judged against the live ledger", async () => {
    const account = net.wallet();
    net.latest = LATEST + 800; // entry signed for LATEST + 720 is now expired
    let r = await sponsorCall(dec(net.removal(account)), meta, deps);
    assert.equal(r.ok ? "ALLOWED" : r.reason, "AUTH_EXPIRED");
    deps = { ...deps, now: () => 1 + LEDGER_CACHE_MS };
    net.latest = LATEST - 500; // the same entry is now valid for 1220 ledgers
    r = await sponsorCall(dec(net.removal(account)), meta, deps);
    assert.equal(r.ok ? "ALLOWED" : r.reason, "AUTH_TOO_LONG");
  });

  it("wallet limit is per wallet; IP limit is per IP", async () => {
    const a = net.wallet();
    for (let i = 0; i < cfg.relayLimits.perWalletPerHour; i++) {
      assert.ok(
        (await sponsorCall(dec(net.removal(a, i + 1)), { ip: `10.0.0.${String(i)}` }, deps)).ok,
      );
    }
    assert.ok(
      (await sponsorCall(dec(net.removal()), { ip: "10.0.0.99" }, deps)).ok,
      "other wallet fine",
    );
    assert.ok(
      (await sponsorCall(dec(net.removal()), { ip: "198.51.100.1" }, deps)).ok,
      "other IP fine",
    );
  });

  it("a refused rate limit does not consume the other limit", async () => {
    const a = net.wallet();
    for (let i = 0; i < cfg.relayLimits.perWalletPerHour; i++) {
      await sponsorCall(dec(net.removal(a, i + 1)), { ip: `10.1.0.${String(i)}` }, deps);
    }
    for (let i = 0; i < cfg.relayLimits.perIpPerHour + 3; i++) {
      const r = await sponsorCall(dec(net.removal(a)), { ip: "10.9.9.9" }, deps);
      assert.equal(r.ok ? "ALLOWED" : r.reason, "RATE_LIMIT_WALLET");
    }
    assert.ok((await sponsorCall(dec(net.removal()), { ip: "10.9.9.9" }, deps)).ok);
  });

  it("back-to-back submissions chain sequence numbers while earlier ones are still in flight", async () => {
    // Nothing is included until the gate opens, so RPC keeps reporting the old sequence:
    // building on getAccount alone would reuse it and the fake (like stellar-core) rejects that.
    let open = (): void => undefined;
    net.pollGate = new Promise((resolve) => {
      open = resolve;
    });
    const pending = Array.from({ length: 5 }, (_, i) =>
      sponsorCall(dec(net.removal()), { ip: `ip${String(i)}` }, deps),
    );
    while (net.sent.length < 5) await new Promise((r) => setImmediate(r));
    open();
    const results = await Promise.all(pending);
    assert.deepEqual(
      results.map((r) => (r.ok ? "ok" : r.reason)),
      ["ok", "ok", "ok", "ok", "ok"],
    );
    const seqs = net.sent.filter(isTx).map((t) => t.sequence);
    assert.deepEqual(seqs, ["101", "102", "103", "104", "105"]);
  });

  it("after a rejected submission the lane trusts the network again", async () => {
    const lane = new SponsorLane();
    const d = { ...deps, queue: lane };
    net.pollGate = new Promise(() => undefined); // first tx never lands
    void sponsorCall(dec(net.removal()), meta, d);
    while (net.sent.length < 1) await new Promise((r) => setImmediate(r));
    net.sendStatus = "ERROR";
    const r = await sponsorCall(dec(net.removal()), { ip: "other" }, d);
    assert.equal(r.ok ? "ALLOWED" : r.reason, "SUBMIT_REJECTED");
    const acc = await lane.account(net, sponsor.publicKey(), 1);
    assert.equal(acc.sequenceNumber(), "100", "tracked sequence dropped after the rejection");
  });

  it("a flood of fresh wallets is stopped by the global limit before it creates keys", async () => {
    const limits = new MemoryRateLimitStore();
    const d = { ...deps, limits };
    const reasons = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const r = await sponsorCall(dec(net.removal()), { ip: `x${String(i)}` }, d);
      reasons.add(r.ok ? "ok" : r.reason);
    }
    assert.deepEqual([...reasons].sort(), ["RATE_LIMIT_GLOBAL", "ok"]);
    // global + fee budget + (ip, wallet, the removal's in-flight claim) per accepted call;
    // refused calls add nothing.
    assert.ok(limits.size <= 2 + 3 * cfg.relayLimits.globalPerHour, `size ${String(limits.size)}`);
  });

  it("a refused lookup gives back every quota and counts only as a failure", async () => {
    const limits = new MemoryRateLimitStore();
    const d = { ...deps, limits };
    const r = await sponsorCall(dec(removeRule(contract())), meta, d);
    assert.equal(r.ok ? "ALLOWED" : r.reason, "NOT_ARRHA_WALLET");
    assert.equal(await limits.count("relay:global", 1), 0);
    assert.equal(await limits.count(`relay:ip:${meta.ip}`, 1), 0);
    assert.equal(await limits.count(`relay:fail:${meta.ip}`, 1), 1);
    assert.equal(limits.size, 1, "only the failure counter remains");
  });

  it("junk cannot lock real users out: a flood of random contracts leaves quotas intact", async () => {
    // Default config: no trusted proxy, so the attacker and the user share one IP bucket.
    const shared = testConfig({ ...cfg, trustedProxyHops: 0 });
    const limits = new MemoryRateLimitStore();
    let t = 1;
    const d = { ...deps, config: shared, limits, now: () => t };
    for (let i = 0; i < 60; i++) {
      const r = await sponsorCall(dec(removeRule(contract())), { ip: "shared" }, d);
      assert.ok(!r.ok && ["NOT_ARRHA_WALLET", "RATE_LIMIT_FAILURES"].includes(r.reason));
    }
    assert.equal(await limits.count("relay:global", t), 0, "no hourly quota spent");
    assert.equal(await limits.count("relay:ip:shared", t), 0);
    t += 60_001; // the failure window is one minute
    const legit = await sponsorCall(dec(net.removal()), { ip: "shared" }, d);
    assert.ok(legit.ok, legit.ok ? "" : legit.reason);
  });

  it("failures after the lookups give every slot back (simulation, fee, rejected submit)", async () => {
    for (const setup of [
      (n: FakeNetwork) => {
        n.simError = "Error(Auth, InvalidSignature)";
      },
      (n: FakeNetwork) => {
        n.minResourceFee = String(cfg.feeCeilings.createWallet + 1);
      },
      (n: FakeNetwork) => {
        n.sendStatus = "ERROR";
      },
    ]) {
      const n = new FakeNetwork(cfg);
      setup(n);
      const limits = new MemoryRateLimitStore();
      const d = { ...deps, network: n, limits, queue: new SponsorLane() };
      for (let i = 0; i < cfg.relayLimits.walletCreationsPerHour + 2; i++) {
        const r = await sponsorCall(dec(createWallet(cfg)), { ip: `198.51.100.${String(i)}` }, d);
        assert.ok(!r.ok);
      }
      assert.equal(await limits.count("relay:creations", 1), 0, "creation slots given back");
      assert.equal(await limits.count("relay:global", 1), 0);
      assert.equal(await limits.count(FEE_BUDGET_KEY, 1), 0, "no fee charged");
    }
    // …so a real user can still create a wallet right after.
    const ok = await sponsorCall(dec(createWallet(cfg)), meta, deps);
    assert.ok(ok.ok);
  });

  it("charges the sponsor's daily fee budget with each submitted fee", async () => {
    const limits = new MemoryRateLimitStore();
    const r = await sponsorCall(dec(net.removal()), meta, { ...deps, limits });
    assert.ok(r.ok && "feeStroops" in r);
    assert.equal(await limits.count(FEE_BUDGET_KEY, 1), Number(r.feeStroops));
  });

  it("a wallet that already exists at the derived address is a success, not a resubmission", async () => {
    const call = dec(createWallet(cfg));
    const first = await sponsorCall(call, meta, deps);
    assert.ok(first.ok && first.status === "SUCCESS" && first.registered === true);
    net.arrha.add(first.account); // the factory now vouches for it
    const again = await sponsorCall(call, meta, deps);
    assert.deepEqual(again, {
      ok: true,
      action: "createWallet",
      account: first.account,
      status: "EXISTS",
      registered: true,
    });
    assert.equal(net.sent.length, 1, "nothing submitted the second time");
    assert.equal(await deps.limits.count("relay:creations", 1), 1, "its slots were given back");
  });

  it("an existing factory wallet the relay did not deploy is reported, not registered", async () => {
    const d = dec(createWallet(cfg));
    const checked = checkRelayCall(d, cfg, { latestLedger: LATEST, sponsor: sponsor.publicKey() });
    assert.ok(checked.ok);
    net.wallet(checked.account); // deployed straight through the factory, not via the relay
    const r = await sponsorCall(d, meta, deps);
    assert.ok(r.ok && r.status === "EXISTS");
    assert.equal(r.account, checked.account);
    assert.equal(r.registered, false);
    assert.equal(net.sent.length, 0);
  });

  it("refuses to deploy or vouch through a factory that runs other code", async () => {
    const fake = testConfig({ ...cfg, factoryId: contract() });
    const n = new FakeNetwork(fake);
    n.wasm.set(fake.factoryId, "ab".repeat(32));
    const d = { ...deps, config: fake, network: n, queue: new SponsorLane() };
    const create = await sponsorCall(dec(createWallet(fake)), meta, d);
    assert.equal(create.ok ? "ALLOWED" : create.reason, "FACTORY_UNTRUSTED");
    const spend = await sponsorCall(dec(n.removal()), meta, d);
    assert.equal(spend.ok ? "ALLOWED" : spend.reason, "FACTORY_UNTRUSTED");
    assert.equal(n.sent.length, 0);
    assert.equal(await d.limits.count("relay:fail:" + meta.ip, 1), 0, "not the client's fault");
  });

  it("records wallets it deploys only once the deployment is confirmed", async () => {
    const registry = new MemoryWalletRegistry();
    const r = await sponsorCall(dec(createWallet(cfg)), meta, { ...deps, registry });
    assert.ok(r.ok && r.status === "SUCCESS" && r.registered === true);
    assert.ok(await registry.has(r.account));

    net.pollStatus = "NOT_FOUND"; // poll timed out: the deployment may or may not land
    const pending = await sponsorCall(dec(createWallet(cfg)), meta, { ...deps, registry });
    assert.ok(pending.ok && pending.status === "PENDING" && pending.registered === false);
    assert.equal(await registry.has(pending.account), false);
  });

  it("reports a wallet the registry could not record instead of dropping it silently", async () => {
    class NoRoom extends MemoryWalletRegistry {
      override add(): Promise<boolean> {
        return Promise.resolve(false);
      }
    }
    const r = await sponsorCall(dec(createWallet(cfg)), meta, { ...deps, registry: new NoRoom() });
    assert.ok(r.ok && r.status === "SUCCESS" && r.registered === false);
  });

  it("refuses to deploy when it has no room to remember the deployment", async () => {
    const registry = new MemoryWalletRegistry(0);
    const r = await sponsorCall(dec(createWallet(cfg)), meta, { ...deps, registry });
    assert.equal(r.ok ? "ALLOWED" : r.reason, "INTERNAL");
    assert.equal(net.sent.length, 0);
  });

  it("the signed envelope round-trips through XDR", async () => {
    await sponsorCall(dec(createWallet(cfg)), meta, deps);
    const [tx] = net.sent;
    assert.ok(isTx(tx));
    const back = TransactionBuilder.fromXdr(tx.toXdr(), Networks.TESTNET);
    assert.ok(isTx(back));
    assert.equal(back.source, sponsor.publicKey());
  });
});

describe("SponsorLane", () => {
  it("runs tasks in order and keeps going after a failure", async () => {
    const q = new SponsorLane();
    const order: number[] = [];
    const slow = q.run(async () => {
      await new Promise((r) => setTimeout(r, 20));
      order.push(1);
    });
    const failing = q.run(() => Promise.reject(new Error("boom")));
    const fast = q.run(() => {
      order.push(3);
      return Promise.resolve();
    });
    await slow;
    await assert.rejects(failing);
    await fast;
    assert.deepEqual(order, [1, 3]);
  });
});

describe("wallet deployments the relay already knows about", () => {
  it("a flood of EXISTS answers is stopped by the per-IP limit", async () => {
    const call = dec(createWallet(cfg));
    const first = await sponsorCall(call, meta, deps);
    assert.ok(first.ok);
    net.arrha.add(first.account);
    const reasons = new Set<string>();
    for (let i = 0; i < cfg.relayLimits.perIpPerHour + 5; i++) {
      const r = await sponsorCall(call, meta, deps);
      reasons.add(r.ok ? r.status : r.reason);
    }
    assert.deepEqual([...reasons].sort(), ["EXISTS", "RATE_LIMIT_IP"]);
    assert.equal(net.sent.length, 1, "no transaction for the repeats");
    assert.equal(await deps.limits.count("relay:global", 1), 1, "shared slots given back");
    assert.equal(await deps.limits.count("relay:creations", 1), 1);
  });

  it("PENDING → EXISTS → the faucet serves the wallet", async () => {
    net.pollStatus = "NOT_FOUND";
    const call = dec(createWallet(cfg));
    const pending = await sponsorCall(call, meta, deps);
    assert.ok(pending.ok && pending.status === "PENDING" && pending.registered === false);
    // It lands after the poll window; the user retries once the time bound has passed.
    net.pollStatus = "SUCCESS";
    net.settleInFlight(true);
    net.arrha.add(pending.account);
    net.wasm.set(pending.account, cfg.accountWasmHash);
    const later = { ...deps, now: () => 1 + 61_000 };
    const exists = await sponsorCall(call, meta, later);
    assert.ok(exists.ok && exists.status === "EXISTS" && exists.registered);
    assert.ok(await deps.registry.has(pending.account));
    net.usdcBalance = "1000";
    const drip = await dripUsdc(pending.account, meta, later);
    assert.ok(drip.ok, drip.ok ? "" : drip.reason);
  });

  it("the faucet also serves a PENDING deployment once the chain shows it, without a retry", async () => {
    net.pollStatus = "NOT_FOUND";
    const pending = await sponsorCall(dec(createWallet(cfg)), meta, deps);
    assert.ok(pending.ok && pending.status === "PENDING");
    net.pollStatus = "SUCCESS";
    net.wallet(pending.account);
    net.usdcBalance = "1000";
    const drip = await dripUsdc(pending.account, meta, deps);
    assert.ok(drip.ok, drip.ok ? "" : drip.reason);
    assert.ok(await deps.registry.has(pending.account));
  });

  it("a deployment the relay never sent stays unserved by the faucet", async () => {
    const outsider = net.wallet();
    const r = await dripUsdc(outsider, meta, deps);
    assert.equal(r.ok ? "ALLOWED" : r.reason, "FAUCET_WALLET_NOT_SPONSORED");
  });

  it("a second identical deployment in flight is answered IN_FLIGHT, not sent", async () => {
    let open = (): void => undefined;
    net.pollGate = new Promise((r) => (open = r));
    const call = dec(createWallet(cfg));
    const first = sponsorCall(call, meta, deps);
    await new Promise((r) => setTimeout(r, 10));
    const second = await sponsorCall(call, { ip: "198.51.100.9" }, deps);
    assert.ok(second.ok && second.status === "IN_FLIGHT");
    assert.equal(net.sent.length, 1);
    const [tx] = net.sent;
    assert.equal(second.hash, Buffer.from(tx?.hash() ?? []).toString("hex"));
    open();
    const r = await first;
    assert.ok(r.ok && r.status === "SUCCESS");
  });

  it("after a timed-out deployment's time bound passes, a retry of a missing wallet is sent again", async () => {
    net.pollStatus = "NOT_FOUND";
    const call = dec(createWallet(cfg));
    assert.ok((await sponsorCall(call, meta, deps)).ok);
    const soon = await sponsorCall(call, meta, deps);
    assert.ok(soon.ok && soon.status === "IN_FLIGHT");
    net.pollStatus = "SUCCESS";
    net.settleInFlight(false); // it never landed
    const later = await sponsorCall(call, meta, {
      ...deps,
      now: () => 1 + SUBMIT_WAIT_MS + 61_000,
    });
    assert.ok(later.ok && later.status === "SUCCESS", JSON.stringify(later));
    assert.equal(net.sent.length, 2);
  });

  it("a rejected deployment is forgotten, so a retry is sent", async () => {
    net.sendStatus = "ERROR";
    const call = dec(createWallet(cfg));
    assert.ok(!(await sponsorCall(call, meta, deps)).ok);
    net.sendStatus = "PENDING";
    const r = await sponsorCall(call, meta, deps);
    assert.ok(r.ok && r.status === "SUCCESS");
  });

  it("a factory whose config() pins another policy is not trusted", async () => {
    const c = testConfig({ ...cfg, factoryId: contract() });
    const n = new FakeNetwork(c);
    n.factoryPins = { ...n.factoryPins, policy: contract() };
    const d = { ...deps, config: c, network: n, queue: new SponsorLane() };
    const r = await sponsorCall(dec(createWallet(c)), meta, d);
    assert.equal(r.ok ? "ALLOWED" : r.reason, "FACTORY_UNTRUSTED");
    assert.equal(n.sent.length, 0);
  });
});

/** What a caller is told: the reason, or the status. */
const said = (r: SponsorResult) => (r.ok ? r.status : r.reason);

describe("sealed: contract merchants (S1)", () => {
  it("are refused before anything is looked up on the hold, unless the operator allows them", async () => {
    const account = net.wallet();
    const merchant = net.wallet(); // any C… address with code of its own
    net.hold(account, 3, merchant);
    const call = dec(capture(cfg, account, merchant));
    assert.equal(said(await sponsorCall(call, meta, deps)), "CONTRACT_SIGNER_NOT_SPONSORED");
    assert.deepEqual([net.reads.length, net.sent.length], [0, 0]);
    const on = { ...deps, config: { ...cfg, contractSigners: true } };
    assert.equal(said(await sponsorCall(call, meta, on)), "SUCCESS");
    const g = gAddress();
    net.hold(account, 3, g);
    assert.equal(said(await sponsorCall(dec(capture(cfg, account, g)), meta, deps)), "SUCCESS");
  });
});

describe("sealed: junk does not become RPC calls (S2)", () => {
  let t: number;
  let reads: number;
  let wallet: string;
  beforeEach(() => {
    t = 1_000;
    reads = 0;
    wallet = contract();
    deps = { ...deps, now: () => t };
    const latestLedger = net.latestLedger.bind(net);
    net.latestLedger = () => {
      reads += 1;
      return latestLedger();
    };
  });
  /** Refused by the allowlist itself. */
  const junk = () => sponsorCall(dec(removeRule(wallet, 0)), meta, deps);

  it("a client over its failure limit causes no lookup", async () => {
    const stranger = dec(removeRule(wallet, 1));
    for (let i = 0; i < cfg.relayLimits.failuresPerMinute; i++)
      assert.equal(said(await sponsorCall(stranger, meta, deps)), "NOT_ARRHA_WALLET");
    t += LEDGER_CACHE_MS;
    const before = reads;
    assert.equal(said(await sponsorCall(stranger, meta, deps)), "RATE_LIMIT_FAILURES");
    assert.equal(reads, before);
  });

  it("calls in the same second share one ledger read, and nothing is counted for them", async () => {
    const all = await Promise.all(Array.from({ length: 20 }, junk));
    assert.ok(all.every((r) => said(r) === "RULE_PROTECTED"));
    t += LEDGER_CACHE_MS - 1;
    await junk();
    assert.equal(reads, 1);
    t += 1;
    await junk();
    assert.equal(reads, 2, "read again after a second");
    for (const key of ["relay:global", `relay:ip:${meta.ip}`, `relay:fail:${meta.ip}`])
      assert.equal(await deps.limits.count(key, t), 0, key);
  });

  it("a failed read is not kept", async () => {
    net.latestFails = true;
    assert.equal(said(await junk()), "NETWORK_UNAVAILABLE");
    net.latestFails = false;
    assert.equal(said(await junk()), "RULE_PROTECTED");
  });
});
