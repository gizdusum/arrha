/**
 * The deploy data must bring back the addresses the code uses. If a redeploy changes an address
 * and not deploy/testnet, or the other way round, a testnet reset could not be repaired: these
 * tests fail first. Nothing here touches the network.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { Asset, Networks } from "@stellar/stellar-sdk";
import { POLICY_DEPLOY_TX } from "../scripts/testnet-reset.ts";
import {
  assertTestnet,
  contractId,
  loadDeployment,
  relabel,
  sharedDeployer,
  usdcVerdict,
} from "../scripts/testnet-recover.ts";
import * as config from "../src/config.ts";

const root = (file: string) => fileURLToPath(new URL(`../../../${file}`, import.meta.url));
const read = (file: string) => readFileSync(root(file), "utf8");
const d = loadDeployment();

describe("testnet deploy data", () => {
  it("deployer and salts give the addresses in the code", () => {
    assert.equal(contractId(d.deployer, d.policy.salt), config.TESTNET_POLICY_ID);
    assert.equal(contractId(d.deployer, d.factory.salt), config.TESTNET_FACTORY_ID);
    assert.equal(
      contractId(d.verifier.deployer, d.verifier.salt),
      config.TESTNET_WEBAUTHN_VERIFIER,
    );
    assert.equal(sharedDeployer(d.verifier.deployerSeedText).publicKey(), d.verifier.deployer);
    const usdc = new Asset(d.usdc.code, d.usdc.issuer).contractId(Networks.TESTNET);
    assert.equal(usdc, config.usdcSacFor(config.TESTNET_USDC_ISSUER));
  });

  it("names the same addresses as the app, the SDK, the release settings and the docs", () => {
    for (const [name, id, files] of [
      ["policy", d.policy.contract, ["packages/sdk/src/constants.ts", "docs/testnet.md"]],
      ["factory", d.factory.contract, ["packages/sdk/src/constants.ts", "docs/testnet.md"]],
      ["verifier", d.verifier.contract, []],
      ["test USDC", d.usdc.contract, ["docs/testnet.md"]],
    ] as const)
      for (const file of ["apps/web/src/lib/arrha/config.ts", "deploy/app/build.env", ...files])
        assert.ok(read(file).includes(id), `${file} does not name the ${name} ${id}`);
  });

  it("the kept wasm is the deployed code", () => {
    for (const [file, want, inCode] of [
      [d.walletWasm.file, d.walletWasm.sha256, config.KIT_ACCOUNT_WASM_HASH],
      [d.factory.file, d.factory.wasmSha256, config.FACTORY_WASM_HASH],
      [d.policy.file, d.policy.wasmSha256, d.policy.wasmSha256],
      [d.verifier.file, d.verifier.wasmSha256, d.verifier.wasmSha256],
    ] as const) {
      const sha = createHash("sha256")
        .update(readFileSync(root(file)))
        .digest("hex");
      assert.equal(sha, want, file);
      assert.equal(sha, inCode, file);
    }
    assert.ok(read("docs/testnet.md").includes(d.policy.wasmSha256));
  });

  it("the reset check looks for the current policy's deploy transaction", () => {
    const json = JSON.parse(read("deploy/testnet/deployment.json")) as {
      policy: { deployTx: string };
    };
    assert.equal(json.policy.deployTx, POLICY_DEPLOY_TX);
  });
});

describe("testnet:recover", () => {
  it("refuses every network but testnet", () => {
    assert.doesNotThrow(() => {
      assertTestnet("the RPC", Networks.TESTNET);
    });
    for (const other of [Networks.PUBLIC, Networks.FUTURENET, "", undefined])
      assert.throws(() => {
        assertTestnet("the RPC", other);
      }, /not Stellar testnet.*nothing was sent/);
  });

  it("says plainly when Circle's test USDC is not back, not sold yet or too dear", () => {
    const first = (s: Parameters<typeof usdcVerdict>[0]) => {
      const v = usdcVerdict(s);
      return [v.ok, v.lines[0]?.split(":")[0]];
    };
    const cap = 500;
    assert.deepEqual(first({ issuer: false, quote: null, cap }), [
      false,
      "CIRCLE'S TEST USDC IS NOT BACK YET",
    ]);
    assert.equal(first({ issuer: true, quote: null, cap })[0], false);
    assert.equal(first({ issuer: true, quote: 501, cap })[0], false);
    assert.equal(first({ issuer: true, quote: 130, cap })[0], true);
    for (const l of usdcVerdict({ issuer: false, quote: null, cap }).lines)
      assert.ok(!l.includes("undefined"));
  });

  it("a rehearsal uses the same code under another hash", () => {
    const bytes = readFileSync(root(d.policy.file));
    const w = relabel({ name: "arrha-policy", bytes, hash: d.policy.wasmSha256 });
    assert.notEqual(w.hash, d.policy.wasmSha256);
    assert.deepEqual(w.bytes.subarray(0, bytes.length), bytes);
    assert.ok(WebAssembly.validate(new Uint8Array(w.bytes)));
  });
});
