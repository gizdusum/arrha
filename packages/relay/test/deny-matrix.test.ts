/**
 * One test per deny reason. `CASES` is typed `Record<DenyReason, Case>`, so adding a
 * reason to the catalogue without a test here fails the type check.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";
import { z } from "zod";
import { checkRelayCall, decodeRelayBody } from "../src/allowlist.ts";
import { DENY_REASONS, type DenyReason } from "../src/errors.ts";
import { dripUsdc, type FaucetDeps } from "../src/faucet.ts";
import {
  createFaucetHandler,
  createRelayHandler,
  handleRelay,
  MAX_BODY_BYTES,
} from "../src/handlers.ts";
import { MemoryWalletRegistry } from "../src/registry.ts";
import { MemoryRateLimitStore } from "../src/rate-limit.ts";
import { SponsorLane, matchesCheckedCall, sponsorCall, type SponsorDeps } from "../src/sponsor.ts";
import {
  BrokenRateLimitStore,
  FakeNetwork,
  LATEST,
  addHoldRule,
  addr,
  capture,
  contract,
  contractFn,
  createWallet,
  delegated,
  entry,
  entryFor,
  executeTransfer,
  external,
  gAddress,
  guardParams,
  holdParams,
  invoke,
  invokeArgs,
  map,
  markCreated,
  release,
  kitCreateWallet,
  removeRule,
  sourceAccountEntry,
  str,
  sym,
  testConfig,
  toBody,
  u32,
  vec,
  type Call,
} from "./fixtures.ts";

const cfg = testConfig();
const sponsor = Keypair.random();
const ctx = { latestLedger: LATEST, sponsor: sponsor.publicKey() };
const IP = "203.0.113.9";

/** Each case returns the reason it produced, or "ALLOWED". */
type Case = () => Promise<DenyReason | "ALLOWED"> | DenyReason | "ALLOWED";

const reasonOf = (r: { ok: true } | { ok: false; reason: DenyReason }): DenyReason | "ALLOWED" =>
  r.ok ? "ALLOWED" : r.reason;

/** Pure allowlist decision for a call. */
const check = (c: Call): DenyReason | "ALLOWED" => reasonOf(checkRelayCall(c, cfg, ctx));

/** Body decode. */
const decode = (body: unknown): DenyReason | "ALLOWED" => reasonOf(decodeRelayBody(body));

function env(...ops: xdr.Operation[]): string {
  const b = new TransactionBuilder(new Account(gAddress(), "1"), {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  });
  for (const op of ops) b.addOperation(op);
  return b.setTimeout(30).build().toXdr();
}

function world(): { net: FakeNetwork; deps: SponsorDeps & FaucetDeps } {
  const net = new FakeNetwork(cfg);
  return {
    net,
    deps: {
      config: cfg,
      sponsor,
      network: net,
      limits: new MemoryRateLimitStore(),
      registry: new MemoryWalletRegistry(),
      queue: new SponsorLane(),
      now: () => 1,
      sleep: () => Promise.resolve(),
    },
  };
}

/** Run the full sponsor pipeline on a call against a fake network set up by `setup`. */
async function pipeline(
  make: (net: FakeNetwork) => Call,
  setup: (net: FakeNetwork) => void = () => undefined,
) {
  const { net, deps } = world();
  setup(net);
  const call = decodeRelayBody(toBody(make(net)));
  if (!call.ok) return call.reason;
  return reasonOf(await sponsorCall(call, { ip: IP }, deps));
}

const ErrorBody = z.object({
  success: z.literal(false),
  error: z.string(),
  code: z.string(),
  reason: z.string(),
});

async function reasonFrom(res: Response): Promise<DenyReason | "ALLOWED"> {
  if (res.status === 200) return "ALLOWED";
  const body = ErrorBody.parse(await res.json());
  assert.ok(isReason(body.reason), `unknown reason ${body.reason}`);
  return body.reason;
}

const isReason = (s: string): s is DenyReason => Object.hasOwn(DENY_REASONS, s);

const post = (body: string, headers: Record<string, string> = {}): Request =>
  new Request("http://localhost/api", { method: "POST", body, headers });

/** A verified Arrha wallet the relay deployed (the only kind the faucet serves). */
const sponsoredWallet = (net: FakeNetwork, deps: FaucetDeps): Promise<string> =>
  markCreated(deps.registry, net.wallet());

async function drip(setup: (net: FakeNetwork, deps: FaucetDeps) => Promise<void> | void, ip = IP) {
  const { net, deps } = world();
  net.usdcBalance = "1000";
  const w = await sponsoredWallet(net, deps);
  await setup(net, deps);
  return reasonOf(await dripUsdc(w, { ip }, deps));
}

const merchant = gAddress();

const CASES = {
  // request shape
  METHOD_NOT_ALLOWED: async () =>
    reasonFrom(await createRelayHandler(world().deps)(new Request("http://x"))),
  BODY_TOO_LARGE: async () =>
    reasonFrom(await createRelayHandler(world().deps)(post("x".repeat(MAX_BODY_BYTES + 1)))),
  BODY_NOT_JSON: async () => reasonFrom(await createRelayHandler(world().deps)(post("{nope"))),
  BODY_INVALID: () => decode({ func: "AAAA" }),
  FAUCET_BODY_INVALID: async () =>
    reasonFrom(
      await createFaucetHandler(world().deps)(post(JSON.stringify({ address: gAddress() }))),
    ),
  ORIGIN_NOT_ALLOWED: async () =>
    reasonFrom(
      await createRelayHandler(world().deps, { allowedOrigins: ["https://arrha.app"] })(
        post("{}", { origin: "https://evil.example" }),
      ),
    ),
  // XDR
  XDR_INVALID: () => decode({ func: "AAAA", auth: [] }),
  ENVELOPE_UNSUPPORTED: () => {
    const v0 = xdr.TransactionEnvelope.fromXdr(
      env(Operation.bumpSequence({ bumpTo: "2" })),
      "base64",
    );
    assert.ok(v0.type === "envelopeTypeTx");
    const tx = v0.v1.tx;
    assert.ok(tx.sourceAccount.type === "keyTypeEd25519");
    const legacy = xdr.TransactionEnvelope.envelopeTypeTxV0(
      new xdr.TransactionV0Envelope({
        tx: new xdr.TransactionV0({
          sourceAccountEd25519: tx.sourceAccount.ed25519,
          fee: tx.fee,
          seqNum: tx.seqNum,
          timeBounds: null,
          memo: tx.memo,
          operations: tx.operations,
          ext: xdr.TransactionV0Ext.fromXdrObject({ v: 0 }),
        }),
        signatures: [],
      }),
    );
    return decode({ xdr: legacy.toXdr("base64") });
  },
  OPERATION_COUNT: () => {
    const c = removeRule(contract());
    const op = Operation.invokeHostFunction({ func: c.func, auth: [...c.auth] });
    return decode({ xdr: env(op, op) });
  },
  OPERATION_NOT_INVOKE: () =>
    decode({
      xdr: env(Operation.payment({ destination: gAddress(), asset: Asset.native(), amount: "1" })),
    }),
  // auth entries
  AUTH_TOO_MANY: () => {
    const c = removeRule(contract());
    return check({ func: c.func, auth: [...c.auth, ...c.auth, ...c.auth, ...c.auth, ...c.auth] });
  },
  AUTH_SOURCE_ACCOUNT: () => {
    const c = removeRule(contract());
    const [first] = c.auth;
    assert.ok(first);
    return check({ func: c.func, auth: [sourceAccountEntry(first.rootInvocation.function)] });
  },
  AUTH_ADDRESS_UNSUPPORTED: () => {
    const c = removeRule(contract());
    const [first] = c.auth;
    assert.ok(first);
    const pool = xdr.ScAddress.scAddressTypeLiquidityPool(new xdr.PoolId(new Uint8Array(32)));
    return check({ func: c.func, auth: [entryFor(pool, first.rootInvocation.function)] });
  },
  AUTH_FOR_SPONSOR: () => check(release(cfg, contract(), sponsor.publicKey())),
  AUTH_EXPIRED: () =>
    check(invoke(contract(), "remove_context_rule", [u32(1)], contract(), { exp: LATEST })),
  AUTH_EXPIRES_TOO_SOON: () => {
    const a = contract();
    return check(invoke(a, "remove_context_rule", [u32(1)], a, { exp: LATEST + 5 }));
  },
  AUTH_TOO_LONG: () => {
    const a = contract();
    return check(
      invoke(a, "remove_context_rule", [u32(1)], a, { exp: LATEST + cfg.maxAuthLedgers + 1 }),
    );
  },
  CONTRACT_SIGNER_NOT_SPONSORED: () => check(capture(cfg, contract(), contract())),
  AUTH_NOT_FOR_CALL: () => {
    const c = removeRule(contract());
    const stray = entry(gAddress(), contractFn(invokeArgs(contract(), "transfer", [])));
    return check({ func: c.func, auth: [...c.auth, stray] });
  },
  AUTH_ACCOUNT_MISSING: () =>
    check(invoke(contract(), "remove_context_rule", [u32(1)], gAddress())),
  // what is being called
  HOST_FUNCTION_NOT_SPONSORED: () =>
    reasonOf(
      checkRelayCall(
        {
          func: xdr.HostFunction.hostFunctionTypeUploadContractWasm(
            new Uint8Array([0, 97, 115, 109]),
          ),
          auth: [],
        },
        cfg,
        ctx,
      ),
    ),
  CONTRACT_UNKNOWN: () => {
    const a = contract();
    return check(invoke(contract(), "upgrade", [], a));
  },
  FUNCTION_NOT_SPONSORED: () => {
    const a = contract();
    return check(invoke(cfg.usdcSacId, "approve", [addr(a)], a));
  },
  ARGS_INVALID: () => {
    const a = contract();
    return check(invoke(a, "remove_context_rule", [str("1")], a));
  },
  RULE_PROTECTED: () => check(removeRule(contract(), 0)),
  AMOUNT_NOT_POSITIVE: () => check(executeTransfer(cfg, contract(), gAddress(), { amount: 0n })),
  // wallet creation
  // The kit's shared-deployer path the relay used to sponsor.
  WALLET_NOT_FROM_FACTORY: () => check(kitCreateWallet(cfg)),
  WALLET_SALT: () => check(createWallet(cfg, { salt: xdr.ScVal.scvBytes(Buffer.alloc(16)) })),
  WALLET_SIGNER: () => check(createWallet(cfg, { signers: [delegated(gAddress())] })),
  WALLET_AUTH_UNEXPECTED: () => check(createWallet(cfg, { auth: removeRule(contract()).auth })),
  // policies
  POLICY_COUNT: () => {
    const m = gAddress();
    return check(
      addHoldRule(cfg, contract(), {
        merchant: m,
        policies: map([
          [addr(cfg.policyId), holdParams(1n, m, cfg.usdcSacId)],
          [addr(contract()), holdParams(1n, m, cfg.usdcSacId)],
        ]),
      }),
    );
  },
  POLICY_NOT_ARRHA: () => {
    const m = gAddress();
    return check(
      addHoldRule(cfg, contract(), {
        merchant: m,
        policies: map([[addr(contract()), holdParams(1n, m, cfg.usdcSacId)]]),
      }),
    );
  },
  POLICY_PARAMS: () =>
    check(
      addHoldRule(cfg, contract(), {
        policies: map([[addr(cfg.policyId), guardParams(cfg.usdcSacId)]]),
      }),
    ),
  // hold rule
  RULE_CONTEXT: () => check(addHoldRule(cfg, contract(), { ctxType: vec([sym("Default")]) })),
  RULE_NAME: () => check(addHoldRule(cfg, contract(), { name: str("x".repeat(65)) })),
  RULE_EXPIRY_MISSING: () =>
    check(addHoldRule(cfg, contract(), { validUntil: xdr.ScVal.scvVoid() })),
  RULE_EXPIRY_RANGE: () =>
    check(addHoldRule(cfg, contract(), { validUntil: u32(LATEST + cfg.maxHoldLedgers + 1) })),
  RULE_SIGNER: () =>
    check(
      addHoldRule(cfg, contract(), { signers: [delegated(gAddress()), delegated(gAddress())] }),
    ),
  HOLD_MERCHANT_MISMATCH: () =>
    check(
      addHoldRule(cfg, contract(), {
        merchant,
        policies: map([[addr(cfg.policyId), holdParams(5n, gAddress(), cfg.usdcSacId)]]),
      }),
    ),
  HOLD_TOKEN: () =>
    check(
      addHoldRule(cfg, contract(), {
        merchant,
        policies: map([[addr(cfg.policyId), holdParams(5n, merchant, contract())]]),
      }),
    ),
  // spend / capture / release
  EXECUTE_TARGET: () => check(executeTransfer(cfg, contract(), gAddress(), { token: contract() })),
  TRANSFER_FROM: () => check(executeTransfer(cfg, contract(), gAddress(), { from: contract() })),
  TRANSFER_RECIPIENT: () => {
    const a = contract();
    return check(executeTransfer(cfg, a, a));
  },
  CAPTURE_SIGNATURE: () => check(capture(cfg, contract(), gAddress(), { ruleIds: [3, 4] })),
  CAPTURE_SIGNER_NOT_RECIPIENT: () =>
    check(capture(cfg, contract(), gAddress(), { signer: gAddress() })),
  RELEASE_AUTH_MISSING: () => {
    const account = contract();
    const c = release(cfg, account, merchant);
    const onlyCheckAuth = entry(merchant, contractFn(invokeArgs(account, "__check_auth", [])));
    return check({ func: c.func, auth: [onlyCheckAuth] });
  },
  // chain state
  NOT_ARRHA_WALLET: () => pipeline(() => removeRule(contract())),
  HOLD_NOT_FOUND: () => pipeline((net) => capture(cfg, net.wallet(), merchant)),
  HOLD_WRONG_MERCHANT: () =>
    pipeline((net) => {
      const a = net.wallet();
      net.hold(a, 3, gAddress());
      return capture(cfg, a, merchant);
    }),
  REMOVAL_IN_FLIGHT: async () => {
    const { net, deps } = world();
    net.pollStatus = "NOT_FOUND"; // the first removal is still pending
    const a = net.wallet();
    for (const ip of ["10.2.0.1", "10.2.0.2"]) {
      const call = decodeRelayBody(toBody(net.removal(a)));
      assert.ok(call.ok);
      const r = await sponsorCall(call, { ip }, deps);
      if (!r.ok) return r.reason;
    }
    return "ALLOWED";
  },
  HOLD_ACTIVE: () =>
    pipeline((net) => {
      const a = net.wallet();
      net.hold(a, 3, gAddress());
      return removeRule(a);
    }),
  CHAIN_STATE_UNAVAILABLE: () =>
    pipeline(
      (net) => net.removal(),
      (net) => {
        net.readFails = true;
      },
    ),
  // pipeline
  RATE_LIMIT_IP: async () => {
    const { net, deps } = world();
    let last: DenyReason | "ALLOWED" = "ALLOWED";
    for (let i = 0; i <= cfg.relayLimits.perIpPerHour; i++) {
      const call = decodeRelayBody(toBody(net.removal()));
      assert.ok(call.ok);
      last = reasonOf(await sponsorCall(call, { ip: IP }, deps));
    }
    return last;
  },
  RATE_LIMIT_WALLET: async () => {
    const { net, deps } = world();
    const a = net.wallet();
    let last: DenyReason | "ALLOWED" = "ALLOWED";
    for (let i = 0; i <= cfg.relayLimits.perWalletPerHour; i++) {
      const call = decodeRelayBody(toBody(net.removal(a, i + 1)));
      assert.ok(call.ok);
      last = reasonOf(await sponsorCall(call, { ip: `10.0.0.${String(i)}` }, deps));
    }
    return last;
  },
  RATE_LIMIT_FAILURES: async () => {
    const { deps } = world();
    let last: DenyReason | "ALLOWED" = "ALLOWED";
    for (let i = 0; i <= cfg.relayLimits.failuresPerMinute; i++) {
      const call = decodeRelayBody(toBody(removeRule(contract()))); // not an Arrha wallet
      assert.ok(call.ok);
      last = reasonOf(await sponsorCall(call, { ip: IP }, deps));
    }
    return last;
  },
  RATE_LIMIT_GLOBAL: async () => {
    const { net, deps } = world();
    let last: DenyReason | "ALLOWED" = "ALLOWED";
    for (let i = 0; i <= cfg.relayLimits.globalPerHour; i++) {
      const call = decodeRelayBody(toBody(net.removal()));
      assert.ok(call.ok);
      last = reasonOf(await sponsorCall(call, { ip: `10.1.${String(i)}.1` }, deps));
    }
    return last;
  },
  RATE_LIMIT_WALLET_CREATION: async () => {
    const { deps } = world();
    let last: DenyReason | "ALLOWED" = "ALLOWED";
    for (let i = 0; i <= cfg.relayLimits.walletCreationsPerHour; i++) {
      const call = decodeRelayBody(toBody(createWallet(cfg)));
      assert.ok(call.ok);
      last = reasonOf(await sponsorCall(call, { ip: `10.2.${String(i)}.1` }, deps));
    }
    return last;
  },
  FEE_BUDGET_EXHAUSTED: async () => {
    // Each call is under the per-transaction ceiling; together they pass the daily budget.
    const { net, deps } = world();
    // The budget must cover one call at the largest ceiling (5 XLM here); 900,100-stroop
    // calls fit five times, the sixth passes the budget.
    const budget = { ...cfg.relayLimits, feeBudgetStroopsPerDay: 5_000_000 };
    const tight = { ...deps, config: testConfig({ ...cfg, relayLimits: budget }) };
    net.minResourceFee = "900000";
    let last: DenyReason | "ALLOWED" = "ALLOWED";
    for (let i = 0; i < 6; i++) {
      const call = decodeRelayBody(toBody(net.removal()));
      assert.ok(call.ok);
      last = reasonOf(await sponsorCall(call, { ip: IP }, tight));
    }
    return last;
  },
  FEE_OVER_CEILING: () =>
    pipeline(
      () => createWallet(cfg),
      (net) => {
        net.minResourceFee = String(cfg.feeCeilings.createWallet + 1);
      },
    ),
  ASSEMBLY_MISMATCH: () => {
    // Simulation cannot alter attached auth with stellar-sdk 17.5, so the guard is checked directly.
    const checked = removeRule(contract());
    const other = removeRule(contract());
    const tx: Transaction = new TransactionBuilder(new Account(sponsor.publicKey(), "1"), {
      fee: "100",
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(Operation.invokeHostFunction({ func: checked.func, auth: [...other.auth] }))
      .setTimeout(30)
      .build();
    assert.equal(matchesCheckedCall(tx, checked), false);
    return "ASSEMBLY_MISMATCH";
  },
  SIMULATION_ERROR: () =>
    pipeline(
      () => createWallet(cfg),
      (net) => {
        net.simError = "HostError: Error(Auth, InvalidAction)";
      },
    ),
  SIMULATION_NEEDS_RESTORE: () =>
    pipeline(
      () => createWallet(cfg),
      (net) => {
        net.simRestore = true;
      },
    ),
  SUBMIT_REJECTED: () =>
    pipeline(
      () => createWallet(cfg),
      (net) => {
        net.sendStatus = "ERROR";
      },
    ),
  TX_FAILED: () =>
    pipeline(
      () => createWallet(cfg),
      (net) => {
        net.pollStatus = "FAILED";
      },
    ),
  NOT_LANDED: () =>
    pipeline(
      () => createWallet(cfg),
      (net) => {
        net.pollStatus = "NOT_FOUND";
        net.gone = true;
      },
    ),
  NETWORK_UNAVAILABLE: () =>
    pipeline(
      () => createWallet(cfg),
      (net) => {
        net.latestFails = true;
      },
    ),
  NETWORK_BUSY: () =>
    pipeline(
      () => createWallet(cfg),
      (net) => {
        net.sendStatus = "TRY_AGAIN_LATER";
      },
    ),
  FACTORY_UNTRUSTED: async () => {
    // A factory id whose contract runs other code (a look-alike could vouch for anything).
    const { net, deps } = world();
    const fake = { ...deps, config: testConfig({ ...cfg, factoryId: contract() }) };
    net.wasm.set(fake.config.factoryId, "cd".repeat(32));
    const call = decodeRelayBody(toBody(createWallet(fake.config)));
    assert.ok(call.ok);
    return reasonOf(await sponsorCall(call, { ip: IP }, { ...fake, network: net }));
  },
  NOT_CONFIGURED: async () => {
    const saved = process.env.ARRHA_POLICY_ID;
    process.env.ARRHA_POLICY_ID = "not-a-contract";
    try {
      return await reasonFrom(await handleRelay(post("{}")));
    } finally {
      if (saved === undefined) delete process.env.ARRHA_POLICY_ID;
      else process.env.ARRHA_POLICY_ID = saved;
    }
  },
  INTERNAL: async () => {
    const { net, deps } = world();
    const h = createRelayHandler(
      { ...deps, limits: new BrokenRateLimitStore() },
      { log: () => undefined },
    );
    return reasonFrom(await h(post(JSON.stringify(toBody(net.removal())))));
  },
  // faucet
  FAUCET_ALREADY_GIVEN: async () => {
    const { net, deps } = world();
    net.usdcBalance = "1000";
    const w = await sponsoredWallet(net, deps);
    assert.equal(reasonOf(await dripUsdc(w, { ip: "1.1.1.1" }, deps)), "ALLOWED");
    return reasonOf(await dripUsdc(w, { ip: "2.2.2.2" }, deps));
  },
  FAUCET_TOPUP_TOO_SOON: async () => {
    const { net, deps } = world();
    net.usdcBalance = "1000";
    const w = await sponsoredWallet(net, deps);
    assert.equal(reasonOf(await dripUsdc(w, { ip: "1.1.1.1" }, deps)), "ALLOWED");
    net.walletUsdc.set(w, 100_000_000n); // 10 USDC, under the drip amount
    assert.equal(reasonOf(await dripUsdc(w, { ip: "2.2.2.2" }, deps)), "ALLOWED");
    return reasonOf(await dripUsdc(w, { ip: "3.3.3.3" }, deps));
  },
  FAUCET_LIMIT_IP: () =>
    drip(async (net, deps) => {
      for (let i = 0; i < cfg.faucet.perIpPerDay; i++)
        await dripUsdc(await sponsoredWallet(net, deps), { ip: IP }, deps);
    }),
  FAUCET_LIMIT_TOTAL: () =>
    drip(async (net, deps) => {
      for (let i = 0; i < cfg.faucet.totalPerDay; i++)
        await dripUsdc(await sponsoredWallet(net, deps), { ip: `9.9.9.${String(i)}` }, deps);
    }, "8.8.8.8"),
  FAUCET_REFILL_FAILED: () =>
    drip((net) => {
      net.usdcBalance = null;
      net.dexPrice = null; // empty order book
    }),
  FAUCET_WALLET_NOT_SPONSORED: async () => {
    const { net, deps } = world();
    net.usdcBalance = "1000";
    // A real, guarded Arrha wallet, but deployed by someone else (not through this relay).
    return reasonOf(await dripUsdc(net.wallet(), { ip: IP }, deps));
  },
  FAUCET_PRICE_TOO_HIGH: () =>
    drip((net) => {
      net.usdcBalance = "0";
      net.dexPrice = "2.5"; // over the 2 XLM per USDC cap
    }),
  FAUCET_XLM_BUDGET: async () => {
    const { net, deps } = world();
    // 150 XLM covers one 50 USDC drip at the 2 XLM cap; a refill at 1.9 spends 95.95,
    // so the 54.05 left cannot cover another drip at the cap.
    const tight = {
      ...deps,
      config: testConfig({ ...cfg, faucet: { ...cfg.faucet, xlmBudgetPerDay: "150" } }),
    };
    net.dexPrice = "1.9";
    net.usdcBalance = "0";
    assert.ok((await dripUsdc(await sponsoredWallet(net, deps), { ip: IP }, tight)).ok);
    net.usdcBalance = "0";
    return reasonOf(await dripUsdc(await sponsoredWallet(net, deps), { ip: "2.2.2.2" }, tight));
  },
} satisfies Record<DenyReason, Case>;

describe("every deny reason has a test that produces it", () => {
  for (const [reason, run] of Object.entries(CASES)) {
    it(reason, async () => {
      assert.equal(await run(), reason);
    });
  }
  it("covers the whole catalogue", () => {
    assert.deepEqual(Object.keys(CASES).sort(), Object.keys(DENY_REASONS).sort());
  });
  it("every reason has a user message distinct from its code", () => {
    for (const [reason, spec] of Object.entries(DENY_REASONS)) {
      const message: string = spec.message;
      const code: string = spec.code;
      assert.ok(message.length > 0 && message !== reason && message !== code, reason);
    }
  });
  it("an envelope wrapping an allowed call is still allowed", () => {
    const c = removeRule(contract());
    const call = decodeRelayBody({
      xdr: env(Operation.invokeHostFunction({ func: c.func, auth: [...c.auth] })),
    });
    assert.ok(call.ok);
    assert.equal(reasonOf(checkRelayCall(call, cfg, ctx)), "ALLOWED");
  });
  it("V2 credentials and passkey External signers are accepted", () => {
    assert.equal(check(capture(cfg, contract(), merchant)), "ALLOWED");
    assert.equal(
      check(createWallet(cfg, { signers: [external(cfg.webauthnVerifier)] })),
      "ALLOWED",
    );
  });
});
