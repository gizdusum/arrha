import assert from "node:assert/strict";
import { test } from "node:test";
import { Keypair, StrKey, contract, scValToNative, xdr } from "@stellar/stellar-sdk";
import {
  MAX_HOLD_LEDGERS,
  guardInstallParams,
  holdInstallParams,
  holdRuleName,
  requestIdFromRuleName,
  transferArgs,
  validUntilLedger,
} from "./encoding.ts";
import { POLICY_SPEC_ENTRIES, POLICY_WASM_HASH } from "./policy-spec.ts";

// The deployed policy (docs/testnet.md). The spec entries come from this exact wasm.
const DEPLOYED_POLICY_WASM = "48bd842781e83b6dc3432f0023dbbaf02b4b8ec8f0167de95c9aac441ad08cda";

const spec = new contract.Spec(
  POLICY_SPEC_ENTRIES.map((e) => xdr.ScSpecEntry.fromXdr(e, "base64")),
);
const installParamsType = xdr.ScSpecTypeDef.scSpecTypeUdt(
  new xdr.ScSpecTypeUdt({ name: "InstallParams" }),
);

const TOKEN = StrKey.encodeContract(Buffer.alloc(32, 1));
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
  const ours = guardInstallParams(TOKEN);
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

test("transfer args are address, address, i128", () => {
  const [from, to, amount] = transferArgs(TOKEN, MERCHANT, 7n).map((b) =>
    xdr.ScVal.fromXdr(b, "base64"),
  );
  assert.ok(from && to);
  assert.equal(scValToNative(from), TOKEN);
  assert.equal(scValToNative(to), MERCHANT);
  assert.equal(amount?.type, "scvI128");
});

test("rule names fit the account's 20-byte limit and round-trip the request id", () => {
  const name = holdRuleName("k3j9x2m4q7");
  assert.ok(new TextEncoder().encode(name).length <= 20);
  assert.equal(requestIdFromRuleName(name), "k3j9x2m4q7");
  assert.equal(requestIdFromRuleName("Default"), null);
  assert.throws(() => holdRuleName("much-too-long-request-id"));
});

test("valid_until rounds down and is capped at 31 days", () => {
  const now = new Date("2026-12-20T10:00:00Z");
  assert.equal(validUntilLedger(new Date(now.getTime() + 3600_000), now, 1000), 1000 + 720);
  assert.equal(validUntilLedger(new Date(now.getTime() + 12_999), now, 1000), 1002);
  assert.equal(
    validUntilLedger(new Date(now.getTime() + 90 * 86_400_000), now, 1000),
    1000 + MAX_HOLD_LEDGERS,
  );
  assert.throws(() => validUntilLedger(now, now, 1000));
});
