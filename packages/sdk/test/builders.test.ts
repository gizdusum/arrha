import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Address, nativeToScVal, scValToNative, xdr } from "@stellar/stellar-sdk";
import {
  buildCapture,
  buildHoldRule,
  buildRelease,
  buildRemoveRule,
  buildSpend,
  guardInstallParams,
  holdInstallParams,
} from "../src/builders.ts";
import { ArrhaSdkError } from "../src/errors.ts";
import { fromB64 } from "../src/scval.ts";
import { contract, gAddress } from "./fixtures.ts";

const account = contract();
const policy = contract();
const token = contract();
const merchant = gAddress();

const natives = (args: readonly string[]): unknown[] =>
  args.map((a): unknown => scValToNative(fromB64(a)));

function invokeArgs(b64: string): xdr.InvokeContractArgs {
  const f = xdr.HostFunction.fromXdr(b64, "base64");
  assert.equal(f.type, "hostFunctionTypeInvokeContract");
  return f.invokeContract;
}

/** Hand-built encoding of the testnet e2e script (scripts/testnet-e2e), keys in order. */
function e2eHoldParams(amount: bigint): string {
  const s = (v: string) => xdr.ScVal.scvSymbol(v);
  const a = (v: string) => Address.fromString(v).toScVal();
  return xdr.ScVal.scvVec([
    s("Hold"),
    xdr.ScVal.scvMap([
      new xdr.ScMapEntry({ key: s("amount"), val: nativeToScVal(amount, { type: "i128" }) }),
      new xdr.ScMapEntry({ key: s("merchant"), val: a(merchant) }),
      new xdr.ScMapEntry({ key: s("token"), val: a(token) }),
    ]),
  ]).toXdr("base64");
}

function rejects(f: () => unknown) {
  assert.throws(f, (e: unknown) => e instanceof ArrhaSdkError && e.code === "INVALID_PARAMS");
}

describe("install params", () => {
  it("Hold params match the encoding proven on testnet", () => {
    assert.equal(holdInstallParams({ token, merchant, amount: 50n }), e2eHoldParams(50n));
  });

  it("Guard params are Guard { token }", () => {
    assert.deepEqual(scValToNative(fromB64(guardInstallParams({ token }))), ["Guard", { token }]);
  });

  it("refuse bad input", () => {
    rejects(() => holdInstallParams({ token, merchant, amount: 0n }));
    rejects(() => guardInstallParams({ token: merchant }));
  });
});

describe("buildHoldRule", () => {
  const call = buildHoldRule({
    account,
    policy,
    token,
    merchant,
    amount: 200n,
    validUntilLedger: 77,
  });

  it("calls add_context_rule on the account, signed by the payer on rule 0", () => {
    assert.equal(call.contractId, account);
    assert.equal(call.functionName, "add_context_rule");
    assert.deepEqual(call.auth, { ruleId: 0, signer: "payer" });
    const inv = invokeArgs(call.hostFunction);
    assert.equal(Address.fromScAddress(inv.contractAddress).toString(), account);
    assert.equal(inv.functionName.toString(), "add_context_rule");
    assert.deepEqual(
      inv.args.map((a) => a.toXdr("base64")),
      [...call.args],
    );
  });

  it("encodes type, name, expiry, signers and the policy map", () => {
    const [type, name, until, signers, policies] = call.args;
    assert.deepEqual(scValToNative(fromB64(type ?? "")), ["CallContract", token]);
    assert.equal(scValToNative(fromB64(name ?? "")), "arrha hold");
    assert.equal(fromB64(until ?? "").type, "scvU32");
    assert.deepEqual(scValToNative(fromB64(signers ?? "")), [["Delegated", merchant]]);
    const map = fromB64(policies ?? "");
    if (map.type !== "scvMap") return assert.fail("policies is not a map");
    const entries = map.map ?? [];
    assert.equal(entries.length, 1);
    const entry = entries[0];
    assert.equal(Address.fromScVal(entry?.key ?? xdr.ScVal.scvVoid()).toString(), policy);
    assert.equal(entry?.val.toXdr("base64"), e2eHoldParams(200n));
  });

  it("refuses bad input", () => {
    const ok = { account, policy, token, merchant, amount: 1n, validUntilLedger: 1 };
    rejects(() => buildHoldRule({ ...ok, amount: 0n }));
    rejects(() => buildHoldRule({ ...ok, amount: -5n }));
    rejects(() => buildHoldRule({ ...ok, amount: 2n ** 127n }));
    rejects(() => buildHoldRule({ ...ok, account: merchant }));
    rejects(() => buildHoldRule({ ...ok, merchant: "nope" }));
    rejects(() => buildHoldRule({ ...ok, validUntilLedger: -1 }));
    rejects(() => buildHoldRule({ ...ok, validUntilLedger: 2 ** 32 }));
    rejects(() => buildHoldRule({ ...ok, name: "x".repeat(21) }));
  });
});

describe("buildCapture", () => {
  it("is token.transfer(account, to, amount), signed by the merchant on the hold rule", () => {
    const call = buildCapture({ account, token, to: merchant, amount: 140n, ruleId: 3 });
    assert.equal(call.contractId, token);
    assert.equal(call.functionName, "transfer");
    assert.deepEqual(natives(call.args), [account, merchant, 140n]);
    assert.deepEqual(call.auth, { ruleId: 3, signer: "merchant" });
  });

  it("refuses rule 0 and bad amounts", () => {
    rejects(() => buildCapture({ account, token, to: merchant, amount: 1n, ruleId: 0 }));
    rejects(() => buildCapture({ account, token, to: merchant, amount: 0n, ruleId: 1 }));
  });
});

describe("buildRelease", () => {
  it("is policy.release(account, ruleId)", () => {
    const call = buildRelease({ policy, account, ruleId: 4 });
    assert.equal(call.contractId, policy);
    assert.equal(call.functionName, "release");
    assert.deepEqual(natives(call.args), [account, 4]);
  });

  it("refuses rule 0", () => rejects(() => buildRelease({ policy, account, ruleId: 0 })));
});

describe("buildSpend", () => {
  it("is account.execute(token, transfer, [account, to, amount]) on rule 0", () => {
    const to = gAddress();
    const call = buildSpend({ account, token, to, amount: 9n });
    assert.equal(call.contractId, account);
    assert.equal(call.functionName, "execute");
    assert.deepEqual(natives(call.args), [token, "transfer", [account, to, 9n]]);
    assert.deepEqual(call.auth, { ruleId: 0, signer: "payer" });
  });

  it("refuses a G-address account", () =>
    rejects(() => buildSpend({ account: gAddress(), token, to: merchant, amount: 1n })));
});

describe("buildRemoveRule", () => {
  it("is account.remove_context_rule(ruleId) on rule 0", () => {
    const call = buildRemoveRule({ account, ruleId: 3 });
    assert.equal(call.contractId, account);
    assert.equal(call.functionName, "remove_context_rule");
    assert.deepEqual(natives(call.args), [3]);
    assert.deepEqual(call.auth, { ruleId: 0, signer: "payer" });
    // The kit's `remove_context_rule({ context_rule_id })` encodes the id as a u32.
    const args = invokeArgs(call.hostFunction);
    assert.equal(args.functionName.toString(), "remove_context_rule");
    assert.deepEqual(
      args.args.map((a) => a.toXdr("base64")),
      [xdr.ScVal.scvU32(3).toXdr("base64")],
    );
  });

  it("refuses the guard's rule 0", () => rejects(() => buildRemoveRule({ account, ruleId: 0 })));

  it("refuses a G-address account and a bad id", () => {
    rejects(() => buildRemoveRule({ account: gAddress(), ruleId: 1 }));
    rejects(() => buildRemoveRule({ account, ruleId: -1 }));
    rejects(() => buildRemoveRule({ account, ruleId: 2 ** 32 }));
  });
});
