import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Address, scValToNative, xdr } from "@stellar/stellar-sdk";
import { TESTNET_FACTORY_ID } from "../src/constants.ts";
import { ArrhaSdkError } from "../src/errors.ts";
import type { ChainReader } from "../src/reader.ts";
import { fromB64, toB64 } from "../src/scval.ts";
import { buildWalletAddress, buildWalletDeploy, walletStatus } from "../src/wallet.ts";
import { contract, gAddress } from "./fixtures.ts";

const salt = "ab".repeat(32);
const verifier = contract();
const payer = gAddress();
const signers = [
  { kind: "external" as const, verifier, keyData: "04" + "11".repeat(64) },
  { kind: "delegated" as const, address: payer },
];

describe("buildWalletDeploy", () => {
  it("encodes factory.deploy(salt, signers) like the contract expects", () => {
    const factory = contract();
    const call = buildWalletDeploy({ factory, salt, signers });
    assert.equal(call.contractId, factory);
    assert.equal(call.functionName, "deploy");
    assert.equal(call.args.length, 2);
    const [s, v] = call.args.map(fromB64);
    assert.ok(s && v);
    if (s.type !== "scvBytes") return assert.fail(s.type);
    assert.equal(Buffer.from(s.bytes.toBytes()).toString("hex"), salt);
    assert.deepEqual(scValToNative(v), [
      ["External", verifier, new Uint8Array(Buffer.from("04" + "11".repeat(64), "hex"))],
      ["Delegated", payer],
    ]);
    const fn = xdr.HostFunction.fromXdr(call.hostFunction, "base64");
    if (fn.type !== "hostFunctionTypeInvokeContract") return assert.fail(fn.type);
    assert.equal(Address.fromScAddress(fn.invokeContract.contractAddress).toString(), factory);
  });

  it("defaults to the testnet factory and has an address twin", () => {
    assert.equal(buildWalletDeploy({ salt, signers }).contractId, TESTNET_FACTORY_ID);
    const where = buildWalletAddress({ salt, signers });
    assert.equal(where.functionName, "account_address");
    assert.deepEqual(where.args, buildWalletDeploy({ salt, signers }).args);
  });

  it("refuses bad parameters", () => {
    for (const bad of [
      { salt: "ab", signers },
      { salt, signers: [] },
      { salt, signers: [{ kind: "external", verifier: gAddress(), keyData: "00" }] },
      { salt, signers: [{ kind: "external", verifier, keyData: "0g" }] },
      { salt, signers, factory: gAddress() },
    ])
      assert.throws(
        () => buildWalletDeploy(bad as Parameters<typeof buildWalletDeploy>[0]),
        (e: unknown) => e instanceof ArrhaSdkError && e.code === "INVALID_PARAMS",
      );
  });
});

describe("walletStatus", () => {
  function reader(recorded: boolean, address = contract()): ChainReader & { calls: string[] } {
    const calls: string[] = [];
    return {
      calls,
      latestLedger: () => Promise.resolve(1),
      contractWasmHash: () => Promise.reject(new Error("unused")),
      call(_id, fn, args) {
        calls.push(fn);
        if (fn === "account_address")
          return Promise.resolve({
            value: toB64(Address.fromString(address).toScVal()),
            ledger: 1,
          });
        const first = args[0];
        assert.ok(first);
        assert.equal(Address.fromScVal(fromB64(first)).toString(), address);
        return Promise.resolve({ value: toB64(xdr.ScVal.scvBool(recorded)), ledger: 1 });
      },
    };
  }

  it("reports a wallet the factory recorded as deployed (a front-run deploy is success)", async () => {
    const address = contract();
    const r = reader(true, address);
    assert.deepEqual(await walletStatus(r, { salt, signers }), { address, deployed: true });
    assert.deepEqual(r.calls, ["account_address", "is_arrha_account"]);
  });

  it("reports a wallet not yet deployed", async () => {
    assert.equal((await walletStatus(reader(false), { salt, signers })).deployed, false);
  });

  it("throws on an unexpected return value", async () => {
    const bad: ChainReader = {
      ...reader(true),
      call: () => Promise.resolve({ value: toB64(xdr.ScVal.scvU32(1)), ledger: 1 }),
    };
    await assert.rejects(
      walletStatus(bad, { salt, signers }),
      (e: unknown) => e instanceof ArrhaSdkError && e.code === "INVALID_XDR",
    );
  });
});
