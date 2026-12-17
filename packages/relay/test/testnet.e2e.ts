// Opt-in testnet test. Runs only with ARRHA_TESTNET=1:
//   pnpm --filter @arrha/relay test:testnet
//
// Needs ARRHA_SPONSOR_SECRET (env or ~/.arrha/testnet.env). ARRHA_POLICY_ID
// defaults to the spike policy (same Guard{token} encoding) until the
// production policy is deployed; the full faucet check (which reads the
// production policy's `guarded_token`) runs only when ARRHA_POLICY_ID is set.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { randomBytes } from "node:crypto";
import {
  Address,
  Keypair,
  Operation,
  TransactionBuilder,
  authorizeEntry,
  hash,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { KIT_SHARED_DEPLOYER, loadConfig, loadSponsor, readEnv } from "../src/config.ts";
import { dripUsdc, sendUsdc } from "../src/faucet.ts";
import { createRelayHandler } from "../src/handlers.ts";
import { RpcNetwork } from "../src/network.ts";
import { MemoryRateLimitStore } from "../src/rate-limit.ts";

const SPIKE_POLICY = "CBDVO25CHL5RUQEBRYVBP27GIQBHDUACXDOW5CNODIU6G3ZRZ6TNULKZ";
const enabled = process.env.ARRHA_TESTNET === "1";

describe("testnet (opt-in)", { skip: !enabled && "set ARRHA_TESTNET=1" }, () => {
  const env = readEnv();
  const productionPolicy = Boolean(env.ARRHA_POLICY_ID);
  const config = loadConfig({ ...env, ARRHA_POLICY_ID: env.ARRHA_POLICY_ID || SPIKE_POLICY });
  const sponsor = loadSponsor(env);
  const network = new RpcNetwork(config.rpcUrl, config.horizonUrl, config.networkPassphrase);
  const deps = { config, sponsor, network, limits: new MemoryRateLimitStore() };
  const relay = createRelayHandler(deps, { getIp: () => "testnet-e2e" });
  const deployer = Keypair.fromRawEd25519Seed(hash(Buffer.from("openzeppelin-smart-account-kit")));
  assert.equal(deployer.publicKey(), KIT_SHARED_DEPLOYER);
  const sym = (s: string) => xdr.ScVal.scvSymbol(s);
  const addr = (a: string) => Address.fromString(a).toScVal();
  let wallet = "";

  /** Build {func, auth} for a kit-style wallet deployment, the way smart-account-kit does with the shared deployer. */
  async function walletDeployment(policies: xdr.ScVal) {
    const passkey = xdr.ScVal.scvVec([
      sym("External"),
      addr(config.webauthnVerifier),
      // 65-byte uncompressed P-256 point + credential id; never used to sign here.
      xdr.ScVal.scvBytes(Buffer.concat([Buffer.from([4]), randomBytes(64), randomBytes(16)])),
    ]);
    const func = xdr.HostFunction.hostFunctionTypeCreateContractV2(
      new xdr.CreateContractArgsV2({
        contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
          new xdr.ContractIdPreimageFromAddress({
            address: Address.fromString(deployer.publicKey()).toScAddress(),
            salt: randomBytes(32),
          }),
        ),
        executable: xdr.ContractExecutable.contractExecutableWasm(Buffer.from(config.accountWasmHash, "hex")),
        constructorArgs: [xdr.ScVal.scvVec([passkey]), policies],
      }),
    );
    const source = await network.getAccount(sponsor.publicKey());
    const draft = new TransactionBuilder(source, { fee: "100", networkPassphrase: config.networkPassphrase })
      .addOperation(Operation.invokeHostFunction({ func, auth: [] }))
      .setTimeout(60)
      .build();
    const sim = await network.server.simulateTransaction(draft);
    assert.ok(rpc.Api.isSimulationSuccess(sim), rpc.Api.isSimulationError(sim) ? sim.error : "sim");
    const latest = await network.latestLedger();
    const auth = await Promise.all(
      (sim.result?.auth ?? []).map((e) => authorizeEntry(e, deployer, latest + 720, config.networkPassphrase)),
    );
    return { func: func.toXdr("base64"), auth: auth.map((a) => a.toXdr("base64")) };
  }

  const post = (body: unknown) =>
    relay(new Request("http://localhost/api/relay", { method: "POST", body: JSON.stringify(body) }));

  const guardOnly = () =>
    xdr.ScVal.scvMap([
      new xdr.ScMapEntry({
        key: addr(config.policyId),
        val: xdr.ScVal.scvVec([sym("Guard"), xdr.ScVal.scvMap([new xdr.ScMapEntry({ key: sym("token"), val: addr(config.usdcSacId) })])]),
      }),
    ]);

  it("sponsors a kit wallet deployment with the Arrha guard", { timeout: 120_000 }, async () => {
    const res = await post(await walletDeployment(guardOnly()));
    const j = (await res.json()) as { success: boolean; data?: { hash: string; status: string; account: string }; error?: string };
    assert.equal(j.success, true, j.error);
    assert.equal(j.data!.status, "SUCCESS");
    wallet = j.data!.account;
    console.log(`wallet ${wallet} deploy tx ${j.data!.hash}`);
    assert.equal(await network.contractWasmHash(wallet), config.accountWasmHash);
  });

  it("refuses a deployment with an extra policy before it reaches the network", { timeout: 60_000 }, async () => {
    // Take a valid, deployer-signed payload and add a second policy to the constructor.
    const ok = await walletDeployment(guardOnly());
    const f = xdr.HostFunction.fromXdr(ok.func, "base64");
    assert.ok(f.type === "hostFunctionTypeCreateContractV2");
    const a = f.createContractV2;
    const extra = xdr.ScVal.scvMap([
      ...(a.constructorArgs[1]!.type === "scvMap" ? a.constructorArgs[1]!.map ?? [] : []),
      new xdr.ScMapEntry({ key: addr(Keypair.random().publicKey()), val: xdr.ScVal.scvVoid() }),
    ]);
    const tampered = xdr.HostFunction.hostFunctionTypeCreateContractV2(
      new xdr.CreateContractArgsV2({ contractIdPreimage: a.contractIdPreimage, executable: a.executable, constructorArgs: [a.constructorArgs[0]!, extra] }),
    );
    const res = await post({ func: tampered.toXdr("base64"), auth: ok.auth });
    assert.equal(res.status, 403);
    const j = (await res.json()) as { code: string; error: string };
    assert.equal(j.code, "UNAUTHORIZED");
    assert.match(j.error, /exactly one policy/);
  });

  it("buys test USDC on the DEX if needed and sends it to the wallet", { timeout: 180_000 }, async () => {
    assert.ok(wallet, "needs the deployed wallet");
    const r = await sendUsdc(wallet, deps);
    assert.equal(r.ok, true, r.ok ? "" : r.reason);
    if (r.ok) console.log(`faucet tx ${r.hash}${r.refillHash ? ` (refill ${r.refillHash})` : ""}`);
    const bal = await network.read(sponsor.publicKey(), config.usdcSacId, "balance", [addr(wallet)]);
    assert.ok(BigInt(scValToNative(bal)) >= 10_000_000n);
  });

  it("full faucet with wallet verification (production policy only)", { skip: !productionPolicy && "ARRHA_POLICY_ID not set" }, async () => {
    const r = await dripUsdc(wallet, { ip: "testnet-e2e" }, deps);
    // The wallet above used the production policy, so it verifies; it already received USDC from sendUsdc but not from dripUsdc's limits.
    assert.equal(r.ok, true, r.ok ? "" : r.reason);
  });
});
