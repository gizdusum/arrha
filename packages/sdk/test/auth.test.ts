import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Address, Keypair, Networks, scValToNative, xdr } from "@stellar/stellar-sdk";
import { MAX_AUTH_LEDGERS, addressCredentials, authorizeForRule } from "../src/auth.ts";
import { buildCapture, buildRelease } from "../src/builders.ts";
import { ArrhaSdkError } from "../src/errors.ts";
import { fromB64 } from "../src/scval.ts";
import { contract, gAddress } from "./fixtures.ts";

const account = contract();
const token = contract();
const merchant = gAddress();
const LATEST = 1_000;
const capture = buildCapture({ account, token, to: merchant, amount: 5n, ruleId: 5 });

interface Shape {
  contractId?: string;
  functionName?: string;
  args?: readonly string[];
  subInvocations?: xdr.SorobanAuthorizedInvocation[];
}

function rootOf(s: Shape = {}): xdr.SorobanAuthorizedInvocation {
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: Address.fromString(s.contractId ?? capture.contractId).toScAddress(),
        functionName: s.functionName ?? capture.functionName,
        args: (s.args ?? capture.args).map(fromB64),
      }),
    ),
    subInvocations: s.subInvocations ?? [],
  });
}

function simulatedEntry(addressOf: string, v2: boolean, shape: Shape = {}): string {
  const creds = new xdr.SorobanAddressCredentials({
    address: Address.fromString(addressOf).toScAddress(),
    nonce: xdr.Int64.fromString("42"),
    signatureExpirationLedger: 0,
    signature: xdr.ScVal.scvVoid(),
  });
  return new xdr.SorobanAuthorizationEntry({
    credentials: v2
      ? xdr.SorobanCredentials.sorobanCredentialsAddressV2(creds)
      : xdr.SorobanCredentials.sorobanCredentialsAddress(creds),
    rootInvocation: rootOf(shape),
  }).toXdr("base64");
}

const parse = (b64: string) => xdr.SorobanAuthorizationEntry.fromXdr(b64, "base64");
const base = {
  account,
  ruleId: 5,
  signer: null,
  expected: capture,
  latestLedger: LATEST,
  networkPassphrase: Networks.TESTNET,
};
const refusedWith = (code: string) => (e: unknown) => e instanceof ArrhaSdkError && e.code === code;

for (const v2 of [false, true])
  describe(`authorizeForRule with ${v2 ? "V2" : "V1"} credentials`, () => {
    it("fills the account entry and adds the signer's __check_auth entry", async () => {
      const signer = Keypair.random();
      const out = await authorizeForRule({
        ...base,
        entries: [simulatedEntry(account, v2)],
        signer,
        ledgersValid: 100,
      });
      assert.equal(out.length, 2);
      const [acct, check] = out.map(parse);
      assert.ok(acct && check);
      assert.equal(
        acct.credentials.type,
        v2 ? "sorobanCredentialsAddressV2" : "sorobanCredentialsAddress",
      );
      const creds = addressCredentials(acct.credentials);
      assert.ok(creds);
      assert.equal(creds.signatureExpirationLedger, LATEST + 100);
      const sig = creds.signature;
      if (sig.type !== "scvMap") return assert.fail("signature is not a map");
      const keys = (sig.map ?? []).map((e): unknown => scValToNative(e.key));
      assert.deepEqual(keys, ["context_rule_ids", "signers"]);
      const native = scValToNative(sig) as { context_rule_ids: number[] };
      assert.deepEqual(native.context_rule_ids, [5]);
      const signerCreds = addressCredentials(check.credentials);
      assert.ok(signerCreds);
      assert.equal(Address.fromScAddress(signerCreds.address).toString(), signer.publicKey());
      const fn = check.rootInvocation.function;
      if (fn.type !== "sorobanAuthorizedFunctionTypeContractFn") return assert.fail(fn.type);
      assert.equal(fn.contractFn.functionName.toString(), "__check_auth");
    });
  });

describe("authorizeForRule", () => {
  it("passes other entries through and refuses when the account has none", async () => {
    const other = simulatedEntry(gAddress(), false, { functionName: "anything" });
    const out = await authorizeForRule({
      ...base,
      entries: [other, simulatedEntry(account, false)],
    });
    assert.equal(out[0], other);
    assert.equal(out.length, 2);
    await assert.rejects(
      authorizeForRule({ ...base, entries: [other] }),
      refusedWith("INVALID_PARAMS"),
    );
    await assert.rejects(
      authorizeForRule({ ...base, entries: ["junk"] }),
      refusedWith("INVALID_XDR"),
    );
  });

  it("signs for 60 ledgers by default", async () => {
    const [acct] = (
      await authorizeForRule({ ...base, entries: [simulatedEntry(account, false)] })
    ).map(parse);
    assert.equal(
      acct && addressCredentials(acct.credentials)?.signatureExpirationLedger,
      LATEST + 60,
    );
  });

  const tampered: [string, Shape][] = [
    ["another contract", { contractId: contract() }],
    ["another function", { functionName: "approve" }],
    [
      "another amount",
      { args: buildCapture({ account, token, to: merchant, amount: 6n, ruleId: 5 }).args },
    ],
    [
      "another recipient",
      { args: buildCapture({ account, token, to: gAddress(), amount: 5n, ruleId: 5 }).args },
    ],
    ["fewer args", { args: capture.args.slice(0, 2) }],
    ["a sub-invocation", { subInvocations: [rootOf({ contractId: contract() })] }],
  ];
  for (const [what, shape] of tampered)
    it(`refuses an account entry with ${what}`, async () => {
      await assert.rejects(
        authorizeForRule({ ...base, entries: [simulatedEntry(account, false, shape)] }),
        refusedWith("UNEXPECTED_AUTH"),
      );
    });

  it("refuses an entry whose root is not a contract call", async () => {
    const entry = new xdr.SorobanAuthorizationEntry({
      credentials: parse(simulatedEntry(account, false)).credentials,
      rootInvocation: new xdr.SorobanAuthorizedInvocation({
        function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeCreateContractHostFn(
          new xdr.CreateContractArgs({
            contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAsset(
              xdr.Asset.assetTypeNative(),
            ),
            executable: xdr.ContractExecutable.contractExecutableStellarAsset(),
          }),
        ),
        subInvocations: [],
      }),
    });
    await assert.rejects(
      authorizeForRule({ ...base, entries: [entry.toXdr("base64")] }),
      refusedWith("UNEXPECTED_AUTH"),
    );
  });

  it("refuses a second entry for the account", async () => {
    const e = simulatedEntry(account, false);
    await assert.rejects(
      authorizeForRule({ ...base, entries: [e, e] }),
      refusedWith("UNEXPECTED_AUTH"),
    );
  });

  it("checks against the expected call, whatever it is", async () => {
    const release = buildRelease({ policy: contract(), account, ruleId: 5 });
    const entries = [simulatedEntry(account, false)];
    await assert.rejects(
      authorizeForRule({ ...base, entries, expected: release }),
      refusedWith("UNEXPECTED_AUTH"),
    );
  });

  it("refuses a signature lifetime above the cap or below one ledger", async () => {
    const entries = [simulatedEntry(account, false)];
    for (const ledgersValid of [MAX_AUTH_LEDGERS + 1, 0, 1.5])
      await assert.rejects(
        authorizeForRule({ ...base, entries, ledgersValid }),
        refusedWith("INVALID_PARAMS"),
      );
    const out = await authorizeForRule({ ...base, entries, ledgersValid: MAX_AUTH_LEDGERS });
    assert.equal(out.length, 1);
  });
});
