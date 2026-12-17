import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Address, Keypair, Networks, scValToNative, xdr } from "@stellar/stellar-sdk";
import { addressCredentials, authorizeForRule } from "../src/auth.ts";
import { ArrhaSdkError } from "../src/errors.ts";
import { contract, gAddress } from "./fixtures.ts";

const account = contract();
const token = contract();

function simulatedEntry(addressOf: string, v2: boolean): string {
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
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({
          contractAddress: Address.fromString(token).toScAddress(),
          functionName: "transfer",
          args: [],
        }),
      ),
      subInvocations: [],
    }),
  }).toXdr("base64");
}

const parse = (b64: string) => xdr.SorobanAuthorizationEntry.fromXdr(b64, "base64");

for (const v2 of [false, true])
  describe(`authorizeForRule with ${v2 ? "V2" : "V1"} credentials`, () => {
    it("fills the account entry and adds the signer's __check_auth entry", async () => {
      const signer = Keypair.random();
      const out = await authorizeForRule({
        entries: [simulatedEntry(account, v2)],
        account,
        ruleId: 5,
        signer,
        validUntilLedger: 900,
        networkPassphrase: Networks.TESTNET,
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
      assert.equal(creds.signatureExpirationLedger, 900);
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
    const other = simulatedEntry(gAddress(), false);
    const base = {
      account,
      ruleId: 1,
      signer: null,
      validUntilLedger: 10,
      networkPassphrase: Networks.TESTNET,
    };
    const out = await authorizeForRule({
      ...base,
      entries: [other, simulatedEntry(account, false)],
    });
    assert.equal(out[0], other);
    assert.equal(out.length, 2);
    await assert.rejects(
      authorizeForRule({ ...base, entries: [other] }),
      (e: unknown) => e instanceof ArrhaSdkError && e.code === "INVALID_PARAMS",
    );
    await assert.rejects(
      authorizeForRule({ ...base, entries: ["junk"] }),
      (e: unknown) => e instanceof ArrhaSdkError && e.code === "INVALID_XDR",
    );
  });
});
