import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Address, Networks, scValToNative, xdr } from "@stellar/stellar-sdk";
import { TESTNET_FACTORY_ID } from "../src/constants.ts";
import { ArrhaSdkError } from "../src/errors.ts";
import type { ChainReader } from "../src/reader.ts";
import { fromB64, toB64 } from "../src/scval.ts";
import {
  buildWalletAddress,
  buildWalletDeploy,
  walletAddress,
  walletStatus,
} from "../src/wallet.ts";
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

/**
 * A passkey wallet the testnet factory deployed on 18 Dec 2026, read back from the chain: its
 * rule 0 signer gives the key data, and salt = sha256(credential id), the last bytes of it.
 * That factory (`CCDOAQUI…RH5B`) was superseded on 21 Dec by {@link TESTNET_FACTORY_ID}; it runs
 * the same wasm, so the derivation checked here is the same.
 */
const TESTNET_WALLET = {
  address: "CDZ4ANDQ2QQVPTSS2KDMSFA7DZNALSHK4XCEKYJOMW7WFT5QIEQKUCSZ",
  params: {
    factory: "CCDOAQUIJYZTAODTW3LU5ZKNOLPXPMQPMSFNJKKG5SGIZAWFZ5GVRH5B",
    salt: "6b6fee2f25d71d2f400ee187d76eb1454fc420214bfcef05e64642e6e78c4079",
    signers: [
      {
        kind: "external" as const,
        verifier: "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
        keyData:
          "0478707308688bb03fb4f5a6a8a7eee3158a45b80f47b1058f27318da8d7738d5c923d99e34700a718df6fe9dc30a81d344f5fae0f2f5c6c4356cd962a2a415a670021ace70b7f0681fee8fa47956ef51f1ab1a9760d577c2c610aa960940437b7",
      },
    ],
  },
};

describe("walletAddress", () => {
  it("gives the address the testnet factory deployed a real wallet at", () => {
    assert.equal(walletAddress(TESTNET_WALLET.params), TESTNET_WALLET.address);
    assert.equal(
      walletAddress({ ...TESTNET_WALLET.params, networkPassphrase: Networks.TESTNET }),
      TESTNET_WALLET.address,
    );
  });

  it("changes with the network, the factory, the salt and every signer byte", () => {
    const p = TESTNET_WALLET.params;
    const [signer] = p.signers;
    assert.ok(signer);
    const flipped = signer.keyData.slice(0, -1) + (signer.keyData.endsWith("7") ? "8" : "7");
    for (const other of [
      { ...p, networkPassphrase: Networks.PUBLIC },
      { ...p, factory: contract() },
      { ...p, salt: "00".repeat(32) },
      { ...p, signers: [{ ...signer, keyData: flipped }] },
      { ...p, signers: [...p.signers, { kind: "delegated" as const, address: payer }] },
    ])
      assert.notEqual(walletAddress(other), TESTNET_WALLET.address);
  });
});

describe("walletStatus", () => {
  function reader(
    recorded: boolean,
    address = walletAddress({ salt, signers }),
  ): ChainReader & { calls: string[] } {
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
    const address = walletAddress({ salt, signers });
    const r = reader(true, address);
    assert.deepEqual(await walletStatus(r, { salt, signers }), { address, deployed: true });
    assert.deepEqual(r.calls, ["account_address", "is_arrha_account"]);
  });

  it("reports a wallet not yet deployed", async () => {
    assert.equal((await walletStatus(reader(false), { salt, signers })).deployed, false);
  });

  it("refuses an RPC that answers another address than the parameters give", async () => {
    const r = reader(true, contract());
    await assert.rejects(
      walletStatus(r, { salt, signers }),
      (e: unknown) => e instanceof ArrhaSdkError && e.code === "ADDRESS_MISMATCH",
    );
    // Refused before asking whether the factory vouches for it.
    assert.deepEqual(r.calls, ["account_address"]);
  });

  it("refuses the right address on the wrong network passphrase", async () => {
    await assert.rejects(
      walletStatus(reader(true), { salt, signers, networkPassphrase: Networks.PUBLIC }),
      (e: unknown) => e instanceof ArrhaSdkError && e.code === "ADDRESS_MISMATCH",
    );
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
