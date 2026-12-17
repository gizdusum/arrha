import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Account, Asset, Keypair, Networks, Operation, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { checkRelayCall, decodeRelayBody, type Decision } from "../src/allowlist.ts";
import {
  LATEST,
  addHoldRule,
  addr,
  capture,
  contract,
  contractFn,
  createWallet,
  delegated,
  entry,
  executeTransfer,
  external,
  gAddress,
  guardParams,
  holdParams,
  invoke,
  invokeArgs,
  map,
  release,
  removeRule,
  sourceAccountEntry,
  sym,
  testConfig,
  toBody,
  u32,
  vec,
  type Call,
} from "./fixtures.ts";

const cfg = testConfig();
const sponsor = Keypair.random().publicKey();
const ctx = { latestLedger: LATEST, sponsor };
const check = (c: Call) => checkRelayCall(c.func, c.auth, cfg, ctx);

function allowed(d: Decision, action: string) {
  assert.equal(d.ok, true, d.ok ? "" : `${d.code}: ${d.reason}`);
  if (d.ok) assert.equal(d.action, action);
  return d;
}
function denied(d: Decision, code = "UNAUTHORIZED", re?: RegExp) {
  assert.equal(d.ok, false, "expected deny");
  if (!d.ok) {
    assert.equal(d.code, code, d.reason);
    if (re) assert.match(d.reason, re);
  }
}

describe("allow paths", () => {
  it("(a) wallet creation with kit wasm, one passkey signer, Guard{usdc}", () => {
    const d = allowed(check(createWallet(cfg)), "createWallet");
    assert.ok(d.ok && /^C/.test(d.account));
    assert.deepEqual(d.ok && d.checks, []);
  });

  it("(b) add_context_rule installing only the Arrha Hold policy", () => {
    const account = contract();
    const d = allowed(check(addHoldRule(cfg, account)), "addHold");
    assert.deepEqual(d.ok && d.checks, [{ kind: "arrhaWallet", account }]);
  });

  it("(c) merchant capture through a hold rule (V2 credentials)", () => {
    const account = contract();
    const merchant = gAddress();
    const d = allowed(check(capture(cfg, account, merchant)), "capture");
    assert.deepEqual(d.ok && d.checks, [{ kind: "hold", account, ruleId: 3, merchants: [merchant] }]);
  });

  it("(d) account.execute(usdc, transfer, …)", () => {
    const account = contract();
    allowed(check(executeTransfer(cfg, account, gAddress())), "execute");
  });

  it("(e) policy.release signed by the merchant", () => {
    const account = contract();
    const merchant = gAddress();
    const d = allowed(check(release(cfg, account, merchant)), "release");
    assert.deepEqual(d.ok && d.checks, [{ kind: "hold", account, ruleId: 3, merchants: [merchant] }]);
  });

  it("(f) account.remove_context_rule", () => {
    allowed(check(removeRule(contract())), "removeRule");
  });
});

describe("wallet creation denies", () => {
  it("wrong wasm hash", () => denied(check(createWallet(cfg, { wasm: "ab".repeat(32) })), "UNAUTHORIZED", /wasm/));
  it("extra policy", () =>
    denied(
      check(
        createWallet(cfg, {
          policies: map([
            [addr(cfg.policyId), guardParams(cfg.usdcSacId)],
            [addr(contract()), guardParams(cfg.usdcSacId)],
          ]),
        }),
      ),
      "UNAUTHORIZED",
      /exactly one policy/,
    ));
  it("no policy", () => denied(check(createWallet(cfg, { policies: map([]) }))));
  it("a policy that is not Arrha's", () =>
    denied(check(createWallet(cfg, { policies: map([[addr(contract()), guardParams(cfg.usdcSacId)]]) })), "UNAUTHORIZED", /not the Arrha policy/));
  it("guard for another token", () => denied(check(createWallet(cfg, { policies: map([[addr(cfg.policyId), guardParams(contract())]]) }))));
  it("Hold params at construction", () =>
    denied(check(createWallet(cfg, { policies: map([[addr(cfg.policyId), holdParams(1n, gAddress(), cfg.usdcSacId)]]) }))));
  it("two signers", () =>
    denied(check(createWallet(cfg, { signers: [external(cfg.webauthnVerifier), external(cfg.webauthnVerifier)] }))));
  it("a Delegated (G) signer instead of a passkey", () => denied(check(createWallet(cfg, { signers: [delegated(gAddress())] }))));
  it("a passkey on another verifier", () => denied(check(createWallet(cfg, { signers: [external(contract())] }))));
  it("unexpected deployer", () => denied(check(createWallet(cfg, { deployer: gAddress() })), "UNAUTHORIZED", /deployer/));
  it("extra constructor argument", () => denied(check(createWallet(cfg, { ctorExtra: [u32(1)] }))));
  it("deployer entry for a different deployment", () => {
    const other = createWallet(cfg);
    const f = other.func;
    assert.ok(f.type === "hostFunctionTypeCreateContractV2");
    denied(check(createWallet(cfg, { authArgs: f.createContractV2 })), "UNAUTHORIZED", /does not match/);
  });
  it("auth entry from someone other than the deployer", () => denied(check(createWallet(cfg, { authDeployer: gAddress() }))));
  it("upload wasm host function", () => {
    const func = xdr.HostFunction.hostFunctionTypeUploadContractWasm(new Uint8Array([0, 97, 115, 109]));
    denied(checkRelayCall(func, [], cfg, ctx), "UNAUTHORIZED", /not sponsored/);
  });
});

describe("hold rule denies", () => {
  const account = contract();
  it("extra policy on the hold rule", () => {
    const m = gAddress();
    denied(
      check(
        addHoldRule(cfg, account, {
          merchant: m,
          policies: map([
            [addr(cfg.policyId), holdParams(5n, m, cfg.usdcSacId)],
            [addr(contract()), holdParams(5n, m, cfg.usdcSacId)],
          ]),
        }),
      ),
    );
  });
  it("Guard params instead of Hold", () =>
    denied(check(addHoldRule(cfg, account, { policies: map([[addr(cfg.policyId), guardParams(cfg.usdcSacId)]]) }))));
  it("Default rule type (unguarded bypass)", () => denied(check(addHoldRule(cfg, account, { ctxType: vec([sym("Default")]) }))));
  it("rule on another contract", () =>
    denied(check(addHoldRule(cfg, account, { ctxType: vec([sym("CallContract"), addr(contract())]) }))));
  it("no expiry", () => denied(check(addHoldRule(cfg, account, { validUntil: xdr.ScVal.scvVoid() })), "UNAUTHORIZED", /expire/));
  it("expiry beyond 31 days", () => denied(check(addHoldRule(cfg, account, { validUntil: u32(LATEST + 31 * 17_280 + 1) }))));
  it("expiry in the past", () => denied(check(addHoldRule(cfg, account, { validUntil: u32(LATEST) }))));
  it("Hold merchant differs from the rule signer", () => {
    const m = gAddress();
    denied(check(addHoldRule(cfg, account, { merchant: m, policies: map([[addr(cfg.policyId), holdParams(5n, gAddress(), cfg.usdcSacId)]]) })));
  });
  it("two signers on the rule", () => denied(check(addHoldRule(cfg, account, { signers: [delegated(gAddress()), delegated(gAddress())] }))));
  it("zero amount", () => denied(check(addHoldRule(cfg, account, { amount: 0n }))));
  it("negative amount", () => denied(check(addHoldRule(cfg, account, { amount: -1n }))));
});

describe("call denies", () => {
  it("unknown contract", () => {
    const account = contract();
    denied(check(invoke(contract(), "transfer", [addr(account), addr(gAddress()), u32(1)], account)), "UNAUTHORIZED", /unknown/);
  });
  it("unknown function on the wallet (upgrade)", () => {
    const account = contract();
    denied(check(invoke(account, "upgrade", [], account)));
  });
  it("USDC approve", () => {
    const account = contract();
    denied(check(invoke(cfg.usdcSacId, "approve", [addr(account)], account)), "UNAUTHORIZED", /approve/);
  });
  it("policy.enforce called directly", () => {
    const account = contract();
    denied(check(invoke(cfg.policyId, "enforce", [addr(account)], account)), "UNAUTHORIZED", /enforce/);
  });
  it("execute into another token", () => denied(check(executeTransfer(cfg, contract(), gAddress(), 1n, contract()))));
  it("execute a non-transfer function", () => denied(check(executeTransfer(cfg, contract(), gAddress(), 1n, cfg.usdcSacId, "approve"))));
  it("execute with zero amount", () => denied(check(executeTransfer(cfg, contract(), gAddress(), 0n))));
  it("capture from a G-address (not a smart account)", () => {
    const merchant = gAddress();
    denied(check(capture(cfg, gAddress(), merchant)));
  });
  it("capture signed by someone other than the recipient", () =>
    denied(check(capture(cfg, contract(), gAddress(), { signer: gAddress() })), "UNAUTHORIZED", /recipient/));
  it("capture over two rules", () => denied(check(capture(cfg, contract(), gAddress(), { ruleIds: [3, 4] }))));
  it("capture with zero amount", () => denied(check(capture(cfg, contract(), gAddress(), { amount: 0n }))));
  it("account entry missing", () => {
    const account = contract();
    denied(check(invoke(account, "remove_context_rule", [u32(1)], gAddress())), "UNAUTHORIZED", /smart account/);
  });
});

describe("auth entry denies", () => {
  it("source-account credentials", () => {
    const account = contract();
    const c = removeRule(account);
    const fn = c.auth[0]!.rootInvocation.function;
    denied(check({ func: c.func, auth: [sourceAccountEntry(fn)] }), "UNAUTHORIZED", /source-account/);
  });
  it("auth entry for the sponsor", () => {
    const c = release(cfg, contract(), sponsor);
    denied(check(c), "UNAUTHORIZED", /sponsor/);
  });
  it("expired signature", () => denied(check(invoke(contract(), "remove_context_rule", [u32(1)], contract(), { exp: LATEST })), "INVALID_AUTH"));
  it("signature valid for too long", () => {
    const account = contract();
    denied(check(invoke(account, "remove_context_rule", [u32(1)], account, { exp: LATEST + 1_001 })), "INVALID_AUTH", /1000/);
  });
  it("signature at exactly the cap is fine", () => {
    const account = contract();
    allowed(check(invoke(account, "remove_context_rule", [u32(1)], account, { exp: LATEST + 1_000 })), "removeRule");
  });
  it("extra entry authorizing an unrelated call", () => {
    const account = contract();
    const c = removeRule(account);
    const other = entry(gAddress(), contractFn(invokeArgs(contract(), "transfer", [])));
    denied(check({ func: c.func, auth: [...c.auth, other] }), "UNAUTHORIZED", /does not authorize/);
  });
  it("too many entries", () => {
    const account = contract();
    const c = removeRule(account);
    denied(check({ func: c.func, auth: [...c.auth, ...c.auth, ...c.auth, ...c.auth, ...c.auth] }), "UNAUTHORIZED", /too many/);
  });
});

describe("decodeRelayBody", () => {
  it("accepts {func, auth}", () => {
    const d = decodeRelayBody(toBody(removeRule(contract())));
    assert.ok(!("ok" in d));
  });
  it("accepts {xdr} with one invokeHostFunction", () => {
    const account = contract();
    const c = removeRule(account);
    const tx = new TransactionBuilder(new Account(gAddress(), "1"), { fee: "100", networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.invokeHostFunction({ func: c.func, auth: c.auth }))
      .setTimeout(30)
      .build();
    const d = decodeRelayBody({ xdr: tx.toXDR() });
    assert.ok(!("ok" in d));
    if (!("ok" in d)) allowed(checkRelayCall(d.func, d.auth, cfg, ctx), "removeRule");
  });
  it("rejects a classic payment envelope", () => {
    const tx = new TransactionBuilder(new Account(gAddress(), "1"), { fee: "100", networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.payment({ destination: gAddress(), asset: Asset.native(), amount: "1" }))
      .setTimeout(30)
      .build();
    const d = decodeRelayBody({ xdr: tx.toXDR() });
    assert.ok("ok" in d);
  });
  it("rejects garbage", () => {
    for (const body of [null, {}, { func: "!!!!", auth: [] }, { func: "AAAA", auth: [] }, { xdr: "AAAA" }, { func: "AAAA" }, { func: "AAAA", auth: [], x: 1 }]) {
      const d = decodeRelayBody(body);
      assert.ok("ok" in d && !d.ok, JSON.stringify(body));
    }
  });
});
