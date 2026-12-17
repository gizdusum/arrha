import { strict as assert } from "node:assert";
import { test } from "node:test";
import { Address, Keypair, StrKey, xdr } from "@stellar/stellar-sdk";
import { parseAuthEntry } from "./xdr.ts";

const payer = StrKey.encodeContract(new Uint8Array(32).fill(7));
const token = StrKey.encodeContract(new Uint8Array(32).fill(9));

function invocation() {
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: Address.fromString(token).toScAddress(),
        functionName: "transfer",
        args: [],
      }),
    ),
    subInvocations: [],
  });
}

function addressCreds() {
  return new xdr.SorobanAddressCredentials({
    address: Address.fromString(payer).toScAddress(),
    nonce: 1234567890123456789n,
    signatureExpirationLedger: 500_000,
    signature: xdr.ScVal.scvVoid(),
  });
}

test("parses V1 address credentials", () => {
  const entry = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(addressCreds()),
    rootInvocation: invocation(),
  });
  const parsed = parseAuthEntry(entry.toXdr("base64"));
  assert.equal(parsed.kind, "address");
  assert.equal(parsed.address, payer);
  assert.equal(parsed.nonce, "1234567890123456789");
  assert.equal(parsed.signatureExpirationLedger, 500_000);
  assert.equal(parsed.contract, token);
  assert.equal(parsed.functionName, "transfer");
});

test("parses V2 address credentials (Protocol 30 simulation)", () => {
  const entry = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(addressCreds()),
    rootInvocation: invocation(),
  });
  const parsed = parseAuthEntry(entry.toXdr("base64"));
  assert.equal(parsed.kind, "addressV2");
  assert.equal(parsed.address, payer);
  assert.equal(parsed.signatureExpirationLedger, 500_000);
});

test("parses source-account credentials", () => {
  const entry = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: invocation(),
  });
  const parsed = parseAuthEntry(entry.toXdr("base64"));
  assert.equal(parsed.kind, "sourceAccount");
  assert.equal(parsed.address, null);
});

test("G addresses round-trip too", () => {
  const g = Keypair.random().publicKey();
  const entry = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(
      new xdr.SorobanAddressCredentials({
        address: Address.fromString(g).toScAddress(),
        nonce: 1n,
        signatureExpirationLedger: 1,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: invocation(),
  });
  assert.equal(parseAuthEntry(entry.toXdr("base64")).address, g);
});
