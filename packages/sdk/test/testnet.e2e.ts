/**
 * Opt-in testnet test. Runs only with ARRHA_TESTNET=1:
 *   pnpm --filter @arrha/sdk test:testnet
 *
 * Deploys a factory for a fresh test token, makes a wallet through it, creates a real
 * hold with the SDK's own builders and `authorizeForRule`, then checks that
 * `verifyHold` accepts it and rejects tampered variants, follows a capture, and reports
 * a released hold. It then runs the reviewer's late-guard PoC (an account not from the
 * factory, with an unguarded rule) and shows `verifyHold` refuses it while the payer
 * drains the "held" funds. Every key is fresh and funded by friendbot; nothing is read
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
  ChainCallError,
  FACTORY_WASM_HASH,
  KIT_ACCOUNT_WASM_HASH,
  TESTNET_FACTORY_ID,
  TESTNET_POLICY_ID,
  authorizeForRule,
  buildCapture,
  buildHoldRule,
  buildRelease,
  buildWalletDeploy,
  createRpcReader,
  decodeArrhaError,
  errorText,
  guardInstallParams,
  verifyHold,
  walletStatus,
  type Invocation,
  type VerifyResult,
  type WalletParams,
} from "../src/index.ts";
import { addr, delegated, fromB64, i128, map, toB64, u32, variant } from "../src/scval.ts";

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
    let prepared = tx;
    if (soroban) {
      // Enforcing simulation; keep its diagnostic events on failure (decodeArrhaError).
      const sim = await server.simulateTransaction(tx);
      if (rpc.Api.isSimulationError(sim))
        throw new ChainCallError(
          `simulation: ${sim.error}`,
          sim.events.map((ev) => ev.toXdr("base64")),
        );
      prepared = rpc.assembleTransaction(tx, sim).build();
    }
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
  if (rpc.Api.isSimulationError(sim))
    throw new ChainCallError(
      `simulation: ${sim.error}`,
      sim.events.map((ev) => ev.toXdr("base64")),
    );
  const auth = await authorizeForRule({
    entries: (sim.result?.auth ?? []).map((a) => a.toXdr("base64")),
    expected: call,
    account,
    ruleId,
    signer,
    latestLedger: await reader.latestLedger(),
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

/** An invocation the SDK has no builder for (test-only calls). */
function invocation(contractId: string, functionName: string, args: xdr.ScVal[]): Invocation {
  const func = xdr.HostFunction.hostFunctionTypeInvokeContract(
    new xdr.InvokeContractArgs({
      contractAddress: Address.fromString(contractId).toScAddress(),
      functionName,
      args,
    }),
  );
  return { contractId, functionName, args: args.map(toB64), hostFunction: func.toXdr("base64") };
}

/** Run `call` with no auth entries (factory deploys need none) and return its value. */
const invoke = (source: Keypair, call: Invocation) =>
  submit(
    source,
    Operation.invokeHostFunction({
      func: xdr.HostFunction.fromXdr(call.hostFunction, "base64"),
      auth: [],
    }),
  );

const contractOf = (v: xdr.ScVal | undefined): string => {
  assert.ok(v);
  return Address.fromScVal(v).toString();
};

const ruleIdOf = (v: xdr.ScVal | undefined): number => {
  assert.ok(v);
  return z.object({ id: z.number() }).parse(scValToNative(v)).id;
};

describe("verifyHold on testnet", { skip: !ENABLED }, () => {
  const ops = Keypair.random();
  const issuer = Keypair.random();
  const payer = Keypair.random();
  const merchant = Keypair.random();
  const asset = new Asset("ARRT", issuer.publicKey());
  const token = asset.contractId(PASSPHRASE);
  let factory = "";
  let account = "";
  let walletParams: WalletParams = { salt: "", signers: [] };
  let ruleId = -1;

  before(async () => {
    for (const kp of [ops, issuer, payer, merchant]) await fund(kp);
    await submit(ops, Operation.createStellarAssetContract({ asset })).catch(() => undefined);
    await submit(merchant, Operation.changeTrust({ asset }), false);

    // A factory for this run's token (a factory's token is fixed at construction).
    factory = contractOf(
      await submit(
        ops,
        Operation.createCustomContract({
          address: Address.fromString(ops.publicKey()),
          wasmHash: Buffer.from(FACTORY_WASM_HASH, "hex"),
          constructorArgs: [
            xdr.ScVal.scvBytes(Buffer.from(KIT_ACCOUNT_WASM_HASH, "hex")),
            addr(POLICY),
            addr(token),
          ],
        }),
      ),
    );

    // The payer's wallet, made by the factory: payer on rule 0, guard from the constructor.
    walletParams = {
      factory,
      salt: Buffer.from(Keypair.random().rawPublicKey()).toString("hex"),
      signers: [{ kind: "delegated", address: payer.publicKey() }],
    };
    const before = await walletStatus(reader, walletParams);
    assert.equal(before.deployed, false);
    account = contractOf(await invoke(ops, buildWalletDeploy(walletParams)));
    assert.equal(account, before.address, "account_address predicted the address");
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
    ruleId = ruleIdOf(await submitAs(ops, call, account, 0, payer));
  });

  const params = () => ({
    account,
    ruleId,
    merchant: merchant.publicKey(),
    token,
    policy: POLICY,
    factory,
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
    assert.equal(reasonOf(r), "HOLD_NOT_FOUND");
  });

  it("rejects the real hold under a factory for another token (the USDC one)", async () => {
    const r = await verifyHold(reader, { ...params(), factory: TESTNET_FACTORY_ID });
    assert.equal(reasonOf(r), "FACTORY_MISMATCH");
  });

  it("treats a second deploy of the same wallet as already done", async () => {
    // A front-run (or a retry) of the same salt and signers fails on chain...
    await assert.rejects(invoke(ops, buildWalletDeploy(walletParams)));
    // ...and walletStatus shows the wallet exists, recorded by the factory.
    assert.deepEqual(await walletStatus(reader, walletParams), {
      address: account,
      deployed: true,
    });
  });

  it("rejects a fake factory: a contract with another wasm, or none", async () => {
    // The kit account is a wasm contract that is not arrha-factory; the token has no wasm.
    for (const fake of [account, token]) {
      const r = await verifyHold(reader, { ...params(), factory: fake });
      assert.equal(reasonOf(r), "FACTORY_NOT_ARRHA");
    }
  });

  it("rejects a contract that is not a kit account", async () => {
    const r = await verifyHold(reader, { ...params(), account: token });
    assert.equal(reasonOf(r), "ACCOUNT_NOT_KIT");
  });

  it("rejects another token", async () => {
    const other = new Asset("ARRX", issuer.publicKey()).contractId(PASSPHRASE);
    const r = await verifyHold(reader, { ...params(), token: other });
    assert.equal(reasonOf(r), "FACTORY_MISMATCH");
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
    if (after.ok) {
      assert.equal(after.hold.remaining, 30n * UNIT);
      assert.ok(after.hold.ledger > 0);
    }

    // A real over-capture: the RPC's error carries the policy's own diagnostic event.
    const over = buildCapture({
      account,
      token,
      to: merchant.publicKey(),
      amount: 31n * UNIT,
      ruleId,
    });
    const err: unknown = await submitAs(merchant, over, account, ruleId, merchant).then(
      () => assert.fail("over-capture landed"),
      (e: unknown) => e,
    );
    assert.deepEqual(decodeArrhaError(err, { policy: POLICY, account }), {
      kind: "arrha",
      code: 8,
      name: "OverCapture",
    });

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

  it("refuses the reviewer's late-guard account, which drains a hold the policy accepted", async () => {
    // 1: a kit account with no policy at all, not made by the factory.
    const bare = contractOf(
      await submit(
        ops,
        Operation.createCustomContract({
          address: Address.fromString(ops.publicKey()),
          wasmHash: Buffer.from(KIT_ACCOUNT_WASM_HASH, "hex"),
          salt: Keypair.random().rawPublicKey(),
          constructorArgs: [xdr.ScVal.scvVec([delegated(payer.publicKey())]), map([])],
        }),
      ),
    );
    await submit(
      issuer,
      Operation.invokeContractFunction({
        contract: token,
        function: "mint",
        args: [addr(bare), i128(100n * UNIT)],
      }),
    );
    // 2: an unguarded CallContract(token) rule, signed by the payer.
    const drainRule = ruleIdOf(
      await submitAs(
        ops,
        invocation(bare, "add_context_rule", [
          variant("CallContract", addr(token)),
          xdr.ScVal.scvString("drain"),
          xdr.ScVal.scvVoid(),
          xdr.ScVal.scvVec([delegated(payer.publicKey())]),
          map([]),
        ]),
        bare,
        0,
        payer,
      ),
    );
    // 3: the guard, added to rule 0 afterwards. The policy accepts it.
    await submitAs(
      ops,
      invocation(bare, "add_policy", [
        u32(0),
        addr(POLICY),
        fromB64(guardInstallParams({ token })),
      ]),
      bare,
      0,
      payer,
    );
    // 4: a hold the policy accepts.
    const latest = await reader.latestLedger();
    const hold = ruleIdOf(
      await submitAs(
        ops,
        buildHoldRule({
          account: bare,
          policy: POLICY,
          token,
          merchant: merchant.publicKey(),
          amount: 50n * UNIT,
          validUntilLedger: latest + 2_000,
        }),
        bare,
        0,
        payer,
      ),
    );

    // verifyHold refuses it: the factory never vouched for this account.
    const r = await verifyHold(reader, { ...params(), account: bare, ruleId: hold });
    assert.equal(reasonOf(r), "NOT_FACTORY_ACCOUNT");

    // And it is right to: the payer drains everything through the unguarded rule...
    const sink = Keypair.random();
    await fund(sink);
    const drain = invocation(token, "transfer", [
      addr(bare),
      addr(sink.publicKey()),
      i128(100n * UNIT),
    ]);
    await submit(sink, Operation.changeTrust({ asset }), false);
    await submitAs(ops, drain, bare, drainRule, payer);
    // ...and the merchant's capture of the "valid" hold fails at the token.
    const capture = buildCapture({
      account: bare,
      token,
      to: merchant.publicKey(),
      amount: 1n,
      ruleId: hold,
    });
    const err: unknown = await submitAs(merchant, capture, bare, hold, merchant).then(
      () => assert.fail("capture landed"),
      (e: unknown) => e,
    );
    // The token raised the #10 (insufficient balance): it decodes only when the token is
    // named as the raiser, and for the real policy and account it is no Arrha error.
    assert.equal(decodeArrhaError(err, { policy: token }).kind, "arrha");
    assert.equal(decodeArrhaError(err, { policy: POLICY, account: bare }).kind, "unknown");
  });
});
