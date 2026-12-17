/**
 * Opt-in testnet test. Runs only with ARRHA_TESTNET=1:
 *   pnpm --filter @arrha/sdk test:testnet
 *
 * Creates a real hold on a fresh kit account with the SDK's own builders and
 * `authorizeForRule`, then checks that `verifyHold` accepts it and rejects tampered
 * variants (wrong merchant, wrong rule, non-kit account), follows a capture, and
 * reports a released hold. Every key is fresh and funded by friendbot; nothing is read
 * from or written to disk. ARRHA_POLICY_ID defaults to the deployment in docs/testnet.md.
 */
import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import {
  Address,
  Asset,
  BASE_FEE,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { z } from "zod";
import {
  ArrhaSdkError,
  KIT_ACCOUNT_WASM_HASH,
  TESTNET_POLICY_ID,
  authorizeForRule,
  buildCapture,
  buildHoldRule,
  buildRelease,
  createRpcReader,
  errorText,
  guardInstallParams,
  verifyHold,
  type Invocation,
  type VerifyResult,
} from "../src/index.ts";
import { addr, delegated, fromB64, i128, map } from "../src/scval.ts";

const ENABLED = process.env.ARRHA_TESTNET === "1";
const RPC_URL = process.env.STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org";
const PASSPHRASE = Networks.TESTNET;
const POLICY = process.env.ARRHA_POLICY_ID ?? TESTNET_POLICY_ID;
const UNIT = 10_000_000n; // 7 decimals

const server = new rpc.Server(RPC_URL);
const reader = createRpcReader({ rpcUrl: RPC_URL, networkPassphrase: PASSPHRASE });

// The public RPC sheds load at times; retry only those transport errors.
const TRANSIENT = /retry later|queue full|fetch failed|ECONNRESET|ETIMEDOUT|\b(429|502|503|504)\b/i;
async function retry<T>(f: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await f();
    } catch (e) {
      if (attempt >= 6 || !TRANSIENT.test(errorText(e))) throw e;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

/** Friendbot answers 400 at times under parallel load; it is safe to ask again. */
async function fund(kp: Keypair): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    const r = await retry(() => fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`));
    if (r.ok) return;
    if (attempt >= 5) throw new Error(`friendbot ${String(r.status)}: ${await r.text()}`);
    await new Promise((res) => setTimeout(res, 3000 * attempt));
  }
}

/**
 * Build, sign and submit one operation. Soroban operations are prepared first (an
 * enforcing simulation that also fills in fees and footprint); classic ones are not.
 */
async function submit(
  source: Keypair,
  op: xdr.Operation,
  soroban = true,
): Promise<xdr.ScVal | undefined> {
  return retry(async () => {
    const acc = await server.getAccount(source.publicKey());
    const tx = new TransactionBuilder(acc, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
      .addOperation(op)
      .setTimeout(60)
      .build();
    const prepared = soroban ? await server.prepareTransaction(tx) : tx;
    prepared.sign(source);
    const sent = await server.sendTransaction(prepared);
    if (sent.status === "ERROR") throw new Error(`send error ${sent.hash}`);
    const res = await server.pollTransaction(sent.hash, { attempts: 30 });
    if (res.status !== rpc.Api.GetTransactionStatus.SUCCESS)
      throw new Error(`${res.status} ${sent.hash}`);
    return res.returnValue;
  });
}

/** Submit an SDK invocation, authorized for `account` by `signer` on `ruleId`. */
async function submitAs(
  feePayer: Keypair,
  call: Invocation,
  account: string,
  ruleId: number,
  signer: Keypair,
): Promise<xdr.ScVal | undefined> {
  const func = xdr.HostFunction.fromXdr(call.hostFunction, "base64");
  const acc = await retry(() => server.getAccount(feePayer.publicKey()));
  const draft = new TransactionBuilder(acc, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(Operation.invokeHostFunction({ func, auth: [] }))
    .setTimeout(60)
    .build();
  const sim = await retry(() => server.simulateTransaction(draft));
  if (rpc.Api.isSimulationError(sim)) throw new Error(`simulation: ${sim.error}`);
  const latest = await reader.latestLedger();
  const auth = await authorizeForRule({
    entries: (sim.result?.auth ?? []).map((a) => a.toXdr("base64")),
    account,
    ruleId,
    signer,
    validUntilLedger: latest + 100,
    networkPassphrase: PASSPHRASE,
  });
  return submit(
    feePayer,
    Operation.invokeHostFunction({
      func,
      auth: auth.map((a) => xdr.SorobanAuthorizationEntry.fromXdr(a, "base64")),
    }),
  );
}

const reasonOf = (r: VerifyResult): string => (r.ok ? "OK" : r.reason);

describe("verifyHold on testnet", { skip: !ENABLED }, () => {
  const ops = Keypair.random();
  const issuer = Keypair.random();
  const payer = Keypair.random();
  const merchant = Keypair.random();
  const asset = new Asset("ARRT", issuer.publicKey());
  const token = asset.contractId(PASSPHRASE);
  let account = "";
  let ruleId = -1;

  before(async () => {
    for (const kp of [ops, issuer, payer, merchant]) await fund(kp);
    await submit(ops, Operation.createStellarAssetContract({ asset })).catch(() => undefined);
    await submit(merchant, Operation.changeTrust({ asset }), false);

    // Kit account: payer on rule 0, guard installed by the constructor.
    const deployed = await submit(
      ops,
      Operation.createCustomContract({
        address: Address.fromString(ops.publicKey()),
        wasmHash: Buffer.from(KIT_ACCOUNT_WASM_HASH, "hex"),
        constructorArgs: [
          xdr.ScVal.scvVec([delegated(payer.publicKey())]),
          map([[addr(POLICY), fromB64(guardInstallParams({ token }))]]),
        ],
      }),
    );
    assert.ok(deployed);
    account = Address.fromScVal(deployed).toString();
    await submit(
      issuer,
      Operation.invokeContractFunction({
        contract: token,
        function: "mint",
        args: [addr(account), i128(100n * UNIT)],
      }),
    );

    // The payer approves a 50 ARRT hold for the merchant, through the SDK builder.
    const latest = await reader.latestLedger();
    const call = buildHoldRule({
      account,
      policy: POLICY,
      token,
      merchant: merchant.publicKey(),
      amount: 50n * UNIT,
      validUntilLedger: latest + 2_000,
    });
    const rule = await submitAs(ops, call, account, 0, payer);
    assert.ok(rule);
    ruleId = z.object({ id: z.number() }).parse(scValToNative(rule)).id;
  });

  const params = () => ({
    account,
    ruleId,
    merchant: merchant.publicKey(),
    token,
    policy: POLICY,
  });

  it("verifies the real hold", async () => {
    const r = await verifyHold(reader, params());
    assert.equal(reasonOf(r), "OK");
    if (r.ok) {
      assert.equal(r.hold.amount, 50n * UNIT);
      assert.equal(r.hold.remaining, 50n * UNIT);
    }
  });

  it("rejects it for another merchant", async () => {
    const r = await verifyHold(reader, { ...params(), merchant: Keypair.random().publicKey() });
    assert.equal(reasonOf(r), "RULE_SIGNERS_MISMATCH");
  });

  it("rejects a rule that does not exist", async () => {
    const r = await verifyHold(reader, { ...params(), ruleId: ruleId + 7 });
    assert.equal(reasonOf(r), "RULE_NOT_FOUND");
  });

  it("rejects a contract that is not a kit account", async () => {
    const r = await verifyHold(reader, { ...params(), account: token });
    assert.equal(reasonOf(r), "ACCOUNT_NOT_KIT");
  });

  it("rejects another token", async () => {
    const other = new Asset("ARRX", issuer.publicKey()).contractId(PASSPHRASE);
    const r = await verifyHold(reader, { ...params(), token: other });
    assert.equal(reasonOf(r), "GUARD_TOKEN_MISMATCH");
  });

  it("follows a capture and reports a release", async () => {
    const capture = buildCapture({
      account,
      token,
      to: merchant.publicKey(),
      amount: 20n * UNIT,
      ruleId,
    });
    await submitAs(merchant, capture, account, ruleId, merchant);
    const after = await verifyHold(reader, params());
    assert.equal(reasonOf(after), "OK");
    if (after.ok) assert.equal(after.hold.remaining, 30n * UNIT);

    const release = buildRelease({ policy: POLICY, account, ruleId });
    await submit(
      merchant,
      Operation.invokeHostFunction({
        func: xdr.HostFunction.fromXdr(release.hostFunction, "base64"),
        auth: [],
      }),
    );
    assert.equal(reasonOf(await verifyHold(reader, params())), "HOLD_RELEASED");
  });

  it("refuses to build a capture from rule 0", () => {
    assert.throws(
      () => buildCapture({ account, token, to: merchant.publicKey(), amount: 1n, ruleId: 0 }),
      ArrhaSdkError,
    );
  });
});
