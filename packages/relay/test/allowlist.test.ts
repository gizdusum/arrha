/**
 * Allow paths and the second (and third) ways into each deny reason. The one-per-reason
 * guarantee lives in deny-matrix.test.ts.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Address, Keypair, hash, xdr } from "@stellar/stellar-sdk";
import {
  checkRelayCall,
  factoryWalletAddress,
  walletAddress,
  type Allowed,
} from "../src/allowlist.ts";
import { MIN_AUTH_MARGIN_LEDGERS } from "../src/config.ts";
import type { DenyReason } from "../src/errors.ts";
import {
  LATEST,
  addHoldRule,
  addr,
  authPayload,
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
  kitCreateWallet,
  passkeyKeyData,
  map,
  release,
  removeRule,
  sym,
  testConfig,
  u32,
  vec,
  type Call,
} from "./fixtures.ts";

const cfg = testConfig();
const sponsor = Keypair.random().publicKey();
const ctx = { latestLedger: LATEST, sponsor };

function allowed(c: Call, action: Allowed["action"]): Allowed {
  const d = checkRelayCall(c, cfg, ctx);
  assert.ok(d.ok, d.ok ? "" : d.reason);
  assert.equal(d.action, action);
  return d;
}

function denied(c: Call, reason: DenyReason): void {
  const d = checkRelayCall(c, cfg, ctx);
  assert.equal(d.ok ? "ALLOWED" : d.reason, reason);
}

describe("allow paths", () => {
  it("(a) wallet creation: factory.deploy(salt, [one passkey]) with no auth entries", () => {
    const salt = xdr.ScVal.scvBytes(Buffer.alloc(32, 7));
    const passkey = external(cfg.webauthnVerifier);
    const signers = vec([passkey]);
    const d = allowed(createWallet(cfg, { salt, signers: [passkey] }), "createWallet");
    assert.deepEqual(
      d.checks,
      [{ kind: "factory" }],
      "the factory must run the arrha-factory wasm",
    );
    // The address the factory derives: its own address, salt sha256(xdr(salt) || xdr(signers)).
    assert.equal(d.account, factoryWalletAddress(cfg, salt, signers));
    const derived = hash(Buffer.concat([salt.toXdr(), signers.toXdr()]));
    const preimage = xdr.ContractIdPreimage.contractIdPreimageFromAddress(
      new xdr.ContractIdPreimageFromAddress({
        address: Address.fromString(cfg.factoryId).toScAddress(),
        salt: derived,
      }),
    );
    assert.equal(d.account, walletAddress(preimage, cfg.networkPassphrase));
  });

  it("(a) the wallet address depends on the signers, so nobody can take it with other keys", () => {
    const salt = xdr.ScVal.scvBytes(Buffer.alloc(32, 7));
    const a = allowed(createWallet(cfg, { salt }), "createWallet").account;
    const b = allowed(createWallet(cfg, { salt }), "createWallet").account;
    assert.notEqual(a, b, "same salt, different passkeys: different wallets");
  });

  it("(b) add_context_rule installing only the Arrha Hold policy", () => {
    const account = contract();
    assert.deepEqual(allowed(addHoldRule(cfg, account), "addHold").checks, [
      { kind: "arrhaWallet", account },
    ]);
  });

  it("(b) hold expiring exactly at the 31-day limit", () => {
    allowed(
      addHoldRule(cfg, contract(), { validUntil: u32(LATEST + cfg.maxHoldLedgers) }),
      "addHold",
    );
  });

  it("(c) merchant capture through a hold rule (V2 credentials + signer entry)", () => {
    const account = contract();
    const m = gAddress();
    assert.deepEqual(allowed(capture(cfg, account, m), "capture").checks, [
      { kind: "arrhaWallet", account },
      { kind: "hold", account, ruleId: 3, merchants: [m] },
    ]);
  });

  it("capture, release or a co-signature by a contract: only with `contractSigners` on", () => {
    const account = contract();
    const c = contract();
    const passkeyCall = executeTransfer(cfg, account, gAddress());
    const checkAuth = contractFn(invokeArgs(account, "__check_auth", []));
    const calls: Call[] = [
      capture(cfg, account, c),
      release(cfg, account, c),
      { func: passkeyCall.func, auth: [...passkeyCall.auth, entry(c, checkAuth)] },
    ];
    for (const call of calls) {
      denied(call, "CONTRACT_SIGNER_NOT_SPONSORED");
      assert.ok(checkRelayCall(call, { ...cfg, contractSigners: true }, ctx).ok);
    }
  });

  it("(d) account.execute(usdc, transfer, …) to a G or C address", () => {
    allowed(executeTransfer(cfg, contract(), gAddress()), "execute");
    allowed(executeTransfer(cfg, contract(), contract()), "execute");
  });

  it("(e) policy.release signed by the merchant", () => {
    const account = contract();
    const m = gAddress();
    assert.deepEqual(allowed(release(cfg, account, m), "release").checks, [
      { kind: "arrhaWallet", account },
      { kind: "hold", account, ruleId: 3, merchants: [m] },
    ]);
  });

  it("(f) account.remove_context_rule", () => {
    allowed(removeRule(contract()), "removeRule");
  });

  it("auth expiring exactly at the cap is allowed", () => {
    const a = contract();
    allowed(
      invoke(a, "remove_context_rule", [u32(1)], a, { exp: LATEST + cfg.maxAuthLedgers }),
      "removeRule",
    );
  });

  it("auth expiring just past the minimum margin is allowed", () => {
    const a = contract();
    allowed(
      invoke(a, "remove_context_rule", [u32(1)], a, { exp: LATEST + MIN_AUTH_MARGIN_LEDGERS + 1 }),
      "removeRule",
    );
  });

  it("auth expiring just past the minimum margin is allowed", () => {
    const a = contract();
    allowed(
      invoke(a, "remove_context_rule", [u32(1)], a, { exp: LATEST + MIN_AUTH_MARGIN_LEDGERS + 1 }),
      "removeRule",
    );
  });

  it("the allowed decision carries the exact func and auth it checked", () => {
    const c = removeRule(contract());
    const d = allowed(c, "removeRule");
    assert.equal(d.func, c.func);
    assert.equal(d.auth, c.auth);
  });
});

describe("wallet creation: more deny variants", () => {
  it("the kit's shared-deployer path (CreateContractV2) is refused", () => {
    denied(kitCreateWallet(cfg), "WALLET_NOT_FROM_FACTORY");
  });
  it("any other factory function", () => {
    denied(createWallet(cfg, { fn: "account_address" }), "FUNCTION_NOT_SPONSORED");
  });
  it("two passkeys", () => {
    denied(
      createWallet(cfg, {
        signers: [external(cfg.webauthnVerifier), external(cfg.webauthnVerifier)],
      }),
      "WALLET_SIGNER",
    );
  });
  it("no signer", () => {
    denied(createWallet(cfg, { signers: [] }), "WALLET_SIGNER");
  });
  it("a passkey on another verifier", () => {
    denied(createWallet(cfg, { signers: [external(contract())] }), "WALLET_SIGNER");
  });
  it("signers not a vec", () => {
    const c = createWallet(cfg);
    assert.ok(c.func.type === "hostFunctionTypeInvokeContract");
    const [salt] = c.func.invokeContract.args;
    assert.ok(salt);
    const bad = invokeArgs(cfg.factoryId, "deploy", [salt, u32(1)]);
    denied(
      { func: xdr.HostFunction.hostFunctionTypeInvokeContract(bad), auth: [] },
      "WALLET_SIGNER",
    );
  });
  it("passkey key data: 65-byte uncompressed key, then a 1–1023 byte credential id", () => {
    const k = (b: Buffer): Call =>
      createWallet(cfg, { signers: [external(cfg.webauthnVerifier, b)] });
    allowed(k(passkeyKeyData(1)), "createWallet");
    allowed(k(passkeyKeyData(1023)), "createWallet");
    denied(k(passkeyKeyData(0)), "WALLET_SIGNER");
    denied(k(passkeyKeyData(1024)), "WALLET_SIGNER");
    const compressed = passkeyKeyData(16);
    compressed[0] = 0x02;
    denied(k(compressed), "WALLET_SIGNER");
  });
  it("a salt that is not 32 bytes", () => {
    denied(createWallet(cfg, { salt: xdr.ScVal.scvBytes(Buffer.alloc(31)) }), "WALLET_SALT");
    denied(createWallet(cfg, { salt: u32(1) }), "WALLET_SALT");
  });
  it("an extra argument", () => {
    denied(createWallet(cfg, { extraArg: u32(1) }), "ARGS_INVALID");
  });
  it("any auth entry", () => {
    denied(createWallet(cfg, { auth: removeRule(contract()).auth }), "WALLET_AUTH_UNEXPECTED");
  });
});

describe("hold rule: more deny variants", () => {
  const account = contract();
  it("extra policy next to the Hold policy", () => {
    const m = gAddress();
    const policies = map([
      [addr(cfg.policyId), holdParams(5n, m, cfg.usdcSacId)],
      [addr(contract()), holdParams(5n, m, cfg.usdcSacId)],
    ]);
    denied(addHoldRule(cfg, account, { merchant: m, policies }), "POLICY_COUNT");
  });
  it("Guard params instead of Hold", () => {
    denied(
      addHoldRule(cfg, account, {
        policies: map([[addr(cfg.policyId), guardParams(cfg.usdcSacId)]]),
      }),
      "POLICY_PARAMS",
    );
  });
  it("rule on another contract", () => {
    denied(
      addHoldRule(cfg, account, { ctxType: vec([sym("CallContract"), addr(contract())]) }),
      "RULE_CONTEXT",
    );
  });
  it("expiry in the past or now", () => {
    denied(addHoldRule(cfg, account, { validUntil: u32(LATEST) }), "RULE_EXPIRY_RANGE");
  });
  it("the wallet as its own merchant", () => {
    denied(addHoldRule(cfg, account, { merchant: account }), "RULE_SIGNER");
  });
  it("passkey signer on a hold rule", () => {
    denied(addHoldRule(cfg, account, { signers: [external(cfg.webauthnVerifier)] }), "RULE_SIGNER");
  });
  it("zero and negative amounts", () => {
    denied(addHoldRule(cfg, account, { amount: 0n }), "AMOUNT_NOT_POSITIVE");
    denied(addHoldRule(cfg, account, { amount: -1n }), "AMOUNT_NOT_POSITIVE");
  });
  it("Hold params with a missing field", () => {
    const m = gAddress();
    const p = vec([
      sym("Hold"),
      map([
        [sym("amount"), u32(1)],
        [sym("merchant"), addr(m)],
      ]),
    ]);
    denied(
      addHoldRule(cfg, account, { merchant: m, policies: map([[addr(cfg.policyId), p]]) }),
      "POLICY_PARAMS",
    );
  });
  it("extra argument", () => {
    denied(addHoldRule(cfg, account, { extraArg: true }), "ARGS_INVALID");
  });
});

describe("calls: more deny variants", () => {
  it("auth one ledger ahead (would expire before landing)", () => {
    const a = contract();
    denied(
      invoke(a, "remove_context_rule", [u32(1)], a, { exp: LATEST + 1 }),
      "AUTH_EXPIRES_TOO_SOON",
    );
  });

  it("removing the default rule (it carries the guard)", () => {
    denied(removeRule(contract(), 0), "RULE_PROTECTED");
  });

  it("the sponsor in muxed (M…) form is refused, not missed", () => {
    const c = release(cfg, contract(), gAddress());
    const [first] = c.auth;
    assert.ok(first !== undefined);
    const muxed = xdr.ScAddress.scAddressTypeMuxedAccount(
      new xdr.MuxedEd25519Account({
        id: xdr.Uint64.fromString("7"),
        ed25519: Keypair.fromPublicKey(sponsor).rawPublicKey(),
      }),
    );
    denied(
      { func: c.func, auth: [entryFor(muxed, first.rootInvocation.function)] },
      "AUTH_ADDRESS_UNSUPPORTED",
    );
  });

  it("USDC functions other than transfer", () => {
    const a = contract();
    for (const fn of ["approve", "burn", "transfer_from", "set_admin", "mint"]) {
      denied(invoke(cfg.usdcSacId, fn, [addr(a)], a), "FUNCTION_NOT_SPONSORED");
    }
  });
  it("policy functions other than release (e.g. faking a capture through enforce)", () => {
    const a = contract();
    for (const fn of ["enforce", "install", "uninstall"]) {
      denied(invoke(cfg.policyId, fn, [addr(a)], a), "FUNCTION_NOT_SPONSORED");
    }
  });
  it("wallet functions other than the three allowed", () => {
    const a = contract();
    for (const fn of [
      "upgrade",
      "add_signer",
      "remove_policy",
      "update_context_rule_valid_until",
      "add_policy",
    ]) {
      denied(invoke(a, fn, [], a), "CONTRACT_UNKNOWN");
    }
  });
  it("execute a non-transfer function on USDC", () => {
    denied(executeTransfer(cfg, contract(), gAddress(), { fn: "approve" }), "EXECUTE_TARGET");
  });
  it("capture from a G-address", () => {
    denied(capture(cfg, gAddress(), gAddress()), "TRANSFER_FROM");
  });
  it("capture with zero amount", () => {
    denied(capture(cfg, contract(), gAddress(), { amount: 0n }), "AMOUNT_NOT_POSITIVE");
  });
  it("capture signed with the payer's passkey (default rule)", () => {
    const signature = authPayload([0], [external(cfg.webauthnVerifier)]);
    denied(capture(cfg, contract(), gAddress(), { signature }), "CAPTURE_SIGNATURE");
  });
  it("capture with two signers", () => {
    const m = gAddress();
    const signature = authPayload([3], [delegated(m), delegated(gAddress())]);
    denied(capture(cfg, contract(), m, { signature }), "CAPTURE_SIGNATURE");
  });
  it("release with a G-address as the wallet", () => {
    denied(invoke(cfg.policyId, "release", [addr(gAddress()), u32(1)], gAddress()), "ARGS_INVALID");
  });
  it("release plus an unrelated entry", () => {
    const c = release(cfg, contract(), gAddress());
    denied(
      { func: c.func, auth: [...c.auth, ...removeRule(contract()).auth] },
      "AUTH_NOT_FOR_CALL",
    );
  });
  it("auth entry whose __check_auth has sub-invocations", () => {
    const account = contract();
    const c = capture(cfg, account, gAddress());
    const [acct, signerEntry] = c.auth;
    assert.ok(acct && signerEntry);
    const nested = new xdr.SorobanAuthorizationEntry({
      credentials: signerEntry.credentials,
      rootInvocation: new xdr.SorobanAuthorizedInvocation({
        function: signerEntry.rootInvocation.function,
        subInvocations: [acct.rootInvocation],
      }),
    });
    denied({ func: c.func, auth: [acct, nested] }, "AUTH_NOT_FOR_CALL");
  });
  it("auth expiry checked on every entry, not just the first", () => {
    const account = contract();
    const c = removeRule(account);
    const late = invoke(account, "remove_context_rule", [u32(3)], account, {
      exp: LATEST + cfg.maxAuthLedgers + 1,
    });
    denied({ func: c.func, auth: [...c.auth, ...late.auth] }, "AUTH_TOO_LONG");
  });
});
