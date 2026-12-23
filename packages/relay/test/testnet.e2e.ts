/**
 * Opt-in testnet test. Runs only with ARRHA_TESTNET=1:
 *   pnpm --filter @arrha/relay test:testnet
 *
 * Needs ARRHA_SPONSOR_SECRET (env or ~/.arrha/testnet.env). ARRHA_POLICY_ID defaults to
 * the production `arrha-policy` deployment and ARRHA_FACTORY_ID to the USDC `arrha-factory`
 * listed in docs/testnet.md. The spike policy deployments are unsafe
 * (docs/spike-results.md) and must not be used.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, it } from "node:test";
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
import { z } from "zod";
import { loadConfig, loadSponsor, readEnv } from "../src/config.ts";
import { dripUsdc, toUnits } from "../src/faucet.ts";
import { createRelayHandler } from "../src/handlers.ts";
import { RpcNetwork } from "../src/network.ts";
import { MemoryRateLimitStore } from "../src/rate-limit.ts";
import { MemoryWalletRegistry } from "../src/registry.ts";

/**
 * Current `arrha-policy` deployment on testnet, the one the USDC factory pins (24 Dec 2026).
 * Earlier deployments (CAU4OLZJ…, the one of 21 Dec, CBSNMFRG…, CDAH5MCI…, CAT7WERE…) are superseded; see docs/testnet.md.
 */
const TESTNET_POLICY = "CDO56TTNYVURFM4VZB2ASQHKHXYGGVUC7LNPSCNRNFPZMLH54XTHST3V";
const enabled = process.env.ARRHA_TESTNET === "1";

const RelayOk = z.object({
  success: z.literal(true),
  data: z.object({
    hash: z.string(),
    status: z.literal("SUCCESS"),
    account: z.string(),
    feeStroops: z.string().regex(/^\d+$/),
  }),
});
const RelayError = z.object({ success: z.literal(false), code: z.string(), reason: z.string() });

describe("testnet (opt-in)", { skip: enabled ? false : "set ARRHA_TESTNET=1" }, () => {
  if (!enabled) return;
  const env = readEnv();
  const config = loadConfig({ ...env, ARRHA_POLICY_ID: env.ARRHA_POLICY_ID ?? TESTNET_POLICY });
  const sponsor = loadSponsor(env);
  const network = new RpcNetwork(config.rpcUrl, config.horizonUrl, config.networkPassphrase);
  const deps = {
    config,
    sponsor,
    network,
    limits: new MemoryRateLimitStore(),
    registry: new MemoryWalletRegistry(),
  };
  const relay = createRelayHandler(deps, { getIp: () => "testnet-e2e" });
  /** The kit's shared deployer: the old wallet path, which the relay must now refuse. */
  const deployer = Keypair.fromRawEd25519Seed(hash(Buffer.from("openzeppelin-smart-account-kit")));
  const sym = (s: string): xdr.ScVal => xdr.ScVal.scvSymbol(s);
  const addr = (a: string): xdr.ScVal => Address.fromString(a).toScVal();
  let wallet = "";
  let deployed: { func: string; auth: string[] } | null = null;

  const guardOnly = (): xdr.ScVal =>
    xdr.ScVal.scvMap([
      new xdr.ScMapEntry({
        key: addr(config.policyId),
        val: xdr.ScVal.scvVec([
          sym("Guard"),
          xdr.ScVal.scvMap([
            new xdr.ScMapEntry({ key: sym("token"), val: addr(config.usdcSacId) }),
          ]),
        ]),
      }),
    ]);

  const passkey = (): xdr.ScVal =>
    xdr.ScVal.scvVec([
      sym("External"),
      addr(config.webauthnVerifier),
      // 65-byte uncompressed P-256 point + credential id; never used to sign here.
      xdr.ScVal.scvBytes(Buffer.concat([Buffer.from([4]), randomBytes(64), randomBytes(16)])),
    ]);

  /** `{func, auth}` for `factory.deploy(salt, [passkey])`: no auth entries. */
  function factoryDeployment(): { body: { func: string; auth: string[] }; args: xdr.ScVal[] } {
    const args = [xdr.ScVal.scvBytes(randomBytes(32)), xdr.ScVal.scvVec([passkey()])];
    const func = xdr.HostFunction.hostFunctionTypeInvokeContract(
      new xdr.InvokeContractArgs({
        contractAddress: Address.fromString(config.factoryId).toScAddress(),
        functionName: "deploy",
        args,
      }),
    );
    return { body: { func: func.toXdr("base64"), auth: [] }, args };
  }

  /** `{func, auth}` for a kit-style deployment through the shared deployer, signed as the kit does. */
  async function kitDeployment(): Promise<{ func: string; auth: string[] }> {
    const func = xdr.HostFunction.hostFunctionTypeCreateContractV2(
      new xdr.CreateContractArgsV2({
        contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
          new xdr.ContractIdPreimageFromAddress({
            address: Address.fromString(deployer.publicKey()).toScAddress(),
            salt: randomBytes(32),
          }),
        ),
        executable: xdr.ContractExecutable.contractExecutableWasm(
          Buffer.from(config.accountWasmHash, "hex"),
        ),
        constructorArgs: [xdr.ScVal.scvVec([passkey()]), guardOnly()],
      }),
    );
    const source = await network.getAccount(sponsor.publicKey());
    const draft = new TransactionBuilder(source, {
      fee: "100",
      networkPassphrase: config.networkPassphrase,
    })
      .addOperation(Operation.invokeHostFunction({ func, auth: [] }))
      .setTimeout(60)
      .build();
    const sim = await network.server.simulateTransaction(draft);
    assert.ok(
      rpc.Api.isSimulationSuccess(sim),
      rpc.Api.isSimulationError(sim) ? sim.error : "simulation",
    );
    const latest = await network.latestLedger();
    const auth = await Promise.all(
      (sim.result?.auth ?? []).map((e) =>
        authorizeEntry(e, deployer, latest + 720, config.networkPassphrase),
      ),
    );
    return { func: func.toXdr("base64"), auth: auth.map((a) => a.toXdr("base64")) };
  }

  const read = async (contract: string, fn: string, args: xdr.ScVal[]): Promise<unknown> =>
    scValToNative(await network.read(sponsor.publicKey(), contract, fn, args));

  const post = (body: unknown): Promise<Response> =>
    relay(
      new Request("http://localhost/api/relay", { method: "POST", body: JSON.stringify(body) }),
    );

  it("the factory pins the relay's wasm, policy and token", { timeout: 60_000 }, async () => {
    const c = z
      .object({
        account_wasm_hash: z.instanceof(Uint8Array),
        policy: z.string(),
        token: z.string(),
      })
      .parse(await read(config.factoryId, "config", []));
    assert.equal(Buffer.from(c.account_wasm_hash).toString("hex"), config.accountWasmHash);
    assert.equal(c.policy, config.policyId);
    assert.equal(c.token, config.usdcSacId);
  });

  it("sponsors a wallet deployment through the factory", { timeout: 120_000 }, async () => {
    const { body: call, args } = factoryDeployment();
    const predicted = z.string().parse(await read(config.factoryId, "account_address", args));
    const res = await post(call);
    const body = RelayOk.parse(await res.json());
    wallet = body.data.account;
    deployed = call;
    console.log(`wallet ${wallet} deploy tx ${body.data.hash} fee ${body.data.feeStroops}`);
    assert.equal(wallet, predicted, "the relay derives the factory's address offline");
    assert.equal(await network.contractWasmHash(wallet), config.accountWasmHash);
    assert.equal(await read(config.factoryId, "is_arrha_account", [addr(wallet)]), true);
  });

  it(
    "answers a repeated deployment with EXISTS and submits nothing",
    { timeout: 60_000 },
    async () => {
      assert.ok(deployed !== null, "needs the deployed wallet");
      const res = await post(deployed);
      const body = z
        .object({
          success: z.literal(true),
          data: z.object({
            status: z.literal("EXISTS"),
            account: z.string(),
            registered: z.boolean(),
          }),
        })
        .parse(await res.json());
      assert.equal(body.data.account, wallet);
      assert.equal(body.data.registered, true);
    },
  );

  it("refuses the kit shared-deployer path", { timeout: 60_000 }, async () => {
    const res = await post(await kitDeployment());
    assert.equal(res.status, 403);
    assert.equal(RelayError.parse(await res.json()).reason, "WALLET_NOT_FROM_FACTORY");
  });

  it("drips test USDC to a verified Arrha wallet once", { timeout: 180_000 }, async () => {
    assert.ok(wallet !== "", "needs the deployed wallet");
    const r = await dripUsdc(wallet, { ip: "testnet-e2e" }, deps);
    assert.ok(r.ok, r.ok ? "" : r.reason);
    console.log(
      `faucet tx ${r.hash}${r.refillHash === undefined ? "" : ` (refill ${r.refillHash})`}`,
    );
    const balance = z
      .bigint()
      .parse(
        scValToNative(
          await network.read(sponsor.publicKey(), config.usdcSacId, "balance", [addr(wallet)]),
        ),
      );
    assert.equal(balance, toUnits(config.faucet.amount));
    const again = await dripUsdc(wallet, { ip: "testnet-e2e" }, deps);
    assert.ok(!again.ok && again.reason === "FAUCET_ALREADY_GIVEN");
  });
});
