import assert from "node:assert/strict";
import { test } from "node:test";
/**
 * The web app encodes Arrha calls with `@arrha/sdk`. These tests pin that encoding to the
 * deployed policy wasm's own spec, so a drift between the SDK and the contract fails here.
 */
import { buildCapture, buildSpend, guardInstallParams, holdInstallParams } from "@arrha/sdk";
import { Keypair, StrKey, contract, scValToNative, xdr } from "@stellar/stellar-sdk";
import { holdRuleName, requestIdFromRuleName } from "./encoding.ts";
import { POLICY_SPEC_ENTRIES, POLICY_WASM_HASH } from "./policy-spec.ts";

// The deployed policy (docs/testnet.md). The spec entries come from this exact wasm.
const DEPLOYED_POLICY_WASM = "e0005409cf59363c6811cd585ef5471b07ed4076a63d94213acacb3451c8db50";

const spec = new contract.Spec(
  POLICY_SPEC_ENTRIES.map((e) => xdr.ScSpecEntry.fromXdr(e, "base64")),
);
const installParamsType = xdr.ScSpecTypeDef.scSpecTypeUdt(
  new xdr.ScSpecTypeUdt({ name: "InstallParams" }),
);

const TOKEN = StrKey.encodeContract(Buffer.alloc(32, 1));
const ACCOUNT = StrKey.encodeContract(Buffer.alloc(32, 2));
const MERCHANT = Keypair.random().publicKey();

test("the spec fixture is from the deployed policy wasm", () => {
  assert.equal(POLICY_WASM_HASH, DEPLOYED_POLICY_WASM);
});

test("Hold install params match the contract's InstallParams::Hold encoding", () => {
  const ours = holdInstallParams({ token: TOKEN, merchant: MERCHANT, amount: 2_000_000_000n });
  const contracts = spec.nativeToScVal(
    { tag: "Hold", values: [{ token: TOKEN, merchant: MERCHANT, amount: 2_000_000_000n }] },
    installParamsType,
  );
  assert.equal(ours, contracts.toXdr("base64"));
});

test("Guard install params match the contract's InstallParams::Guard encoding", () => {
  const ours = guardInstallParams({ token: TOKEN });
  const contracts = spec.nativeToScVal(
    { tag: "Guard", values: [{ token: TOKEN }] },
    installParamsType,
  );
  assert.equal(ours, contracts.toXdr("base64"));
});

test("Hold amount is an i128, not the u64 a bare bigint would give", () => {
  const v = xdr.ScVal.fromXdr(
    holdInstallParams({ token: TOKEN, merchant: MERCHANT, amount: 5n }),
    "base64",
  );
  if (v.type !== "scvVec") return assert.fail(`expected a vec, got ${v.type}`);
  const params = v.vec?.[1];
  if (params?.type !== "scvMap") return assert.fail("expected a map");
  const entries = params.map ?? [];
  const amount = entries.find((e) => scValToNative(e.key) === "amount")?.val;
  assert.equal(amount?.type, "scvI128");
});

test("capture and spend transfer args are address, address, i128", () => {
  const capture = buildCapture({
    account: ACCOUNT,
    token: TOKEN,
    to: MERCHANT,
    amount: 7n,
    ruleId: 1,
  });
  const [from, to, amount] = capture.args.map((b) => xdr.ScVal.fromXdr(b, "base64"));
  assert.ok(from && to);
  assert.equal(scValToNative(from), ACCOUNT);
  assert.equal(scValToNative(to), MERCHANT);
  assert.equal(amount?.type, "scvI128");

  const spend = buildSpend({ account: ACCOUNT, token: TOKEN, to: MERCHANT, amount: 7n });
  assert.equal(spend.functionName, "execute");
  const inner = xdr.ScVal.fromXdr(spend.args[2] ?? "", "base64");
  if (inner.type !== "scvVec") return assert.fail("expected the transfer args vec");
  assert.equal(inner.vec?.[2]?.type, "scvI128");
});

test("rule names fit the account's 20-byte limit and round-trip the request id", () => {
  const name = holdRuleName("k3j9x2m4q7");
  assert.ok(new TextEncoder().encode(name).length <= 20);
  assert.equal(requestIdFromRuleName(name), "k3j9x2m4q7");
  assert.equal(requestIdFromRuleName("Default"), null);
  assert.throws(() => holdRuleName("much-too-long-request-id"));
});
