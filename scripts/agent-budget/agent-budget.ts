// Example scenario on testnet: an AI agent's API budget as an Arrha hold.
//
// A user's Arrha wallet holds 5 USDC for an API provider (the merchant role). A simulated
// agent makes metered API calls; after each one the provider captures its cost. A call
// that would go over what is left is refused on chain by the policy (OverCapture). At
// the end the provider releases the rest. Example scenario only, not a product feature.
//
// Testnet only. Uses the deployed contracts of docs/testnet.md through @arrha/sdk and
// Circle testnet USDC, bought with friendbot XLM on the testnet DEX. The payer's signer
// is a G-address Delegated signer standing in for the passkey (see README.md).
//
// Keys: three throwaway testnet keys in agent-budget.secret.json (git-ignored, mode
// 0600), created and funded by friendbot on first run. Secrets are never printed.
//
// Run: pnpm agent-budget
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  Account,
  Address,
  Asset,
  BASE_FEE,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";
import {
  ChainCallError,
  TESTNET_FACTORY_ID,
  TESTNET_POLICY_ID,
  TESTNET_USDC_ID,
  addressCredentials,
  authorizeForRule,
  buildCapture,
  buildHoldRule,
  buildRelease,
  buildWalletDeploy,
  createRpcReader,
  decodeArrhaError,
  errorText,
  verifyHold,
  walletStatus,
  type Invocation,
} from "@arrha/sdk";

const RPC_URL = process.env.STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org";
const PASSPHRASE = Networks.TESTNET;
const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const USDC = new Asset("USDC", USDC_ISSUER);
const UNIT = 10_000_000n; // 7 decimals
const KEYS_FILE = fileURLToPath(new URL("agent-budget.secret.json", import.meta.url));

/** The budget, the agent's metered calls, and the call that would go over. */
const BUDGET = usdc("5");
const CALLS = [usdc("0.4"), usdc("0.7"), usdc("1.1")];
const TOO_MUCH = usdc("3");
const HOLD_LEDGERS = 720; // about one hour
/** XLM the payer may spend on the DEX for the wallet's USDC (testnet funds). */
const MAX_XLM = "300";

const server = new rpc.Server(RPC_URL);
const reader = createRpcReader({ rpcUrl: RPC_URL, networkPassphrase: PASSPHRASE });

function usdc(s: string): bigint {
  const [whole = "0", frac = ""] = s.split(".");
  return BigInt(whole) * UNIT + BigInt(frac.padEnd(7, "0"));
}
function show(n: bigint): string {
  const frac = (n % UNIT).toString().padStart(7, "0").replace(/0+$/, "");
  return `${(n / UNIT).toString()}${frac ? `.${frac}` : ""} USDC`;
}

interface Step {
  step: string;
  result: string;
  hash?: string;
}
const log: Step[] = [];
function record(s: Step): void {
  log.push(s);
  console.log(`- ${s.step}: ${s.result}${s.hash ? ` (tx ${s.hash})` : ""}`);
}

// ---------------------------------------------------------------- keys and funding

interface Keys {
  feePayer: Keypair;
  payer: Keypair;
  provider: Keypair;
}

/** Load the throwaway keys, or create them. Only public keys are ever printed. */
function loadKeys(): Keys {
  if (!existsSync(KEYS_FILE)) {
    const fresh = {
      feePayer: Keypair.random().secret(),
      payer: Keypair.random().secret(),
      provider: Keypair.random().secret(),
    };
    writeFileSync(KEYS_FILE, JSON.stringify(fresh, null, 2), { mode: 0o600 });
  }
  const raw: unknown = JSON.parse(readFileSync(KEYS_FILE, "utf8"));
  const get = (k: string): Keypair => {
    const v = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>)[k] : null;
    if (typeof v !== "string") throw new Error(`${KEYS_FILE}: missing ${k}`);
    return Keypair.fromSecret(v);
  };
  return { feePayer: get("feePayer"), payer: get("payer"), provider: get("provider") };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Friendbot funding, only for accounts that do not exist yet. */
async function ensureFunded(kp: Keypair): Promise<void> {
  try {
    await server.getAccount(kp.publicKey());
    return;
  } catch {
    // not found: fund below
  }
  for (let attempt = 1; ; attempt++) {
    const r = await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`);
    if (r.ok) return;
    if (attempt >= 5) throw new Error(`friendbot ${String(r.status)}`);
    await sleep(3000 * attempt);
  }
}

// ---------------------------------------------------------------- submitting

/** Send a built, signed transaction and wait for it. Returns the hash and the response. */
async function send(
  tx: Transaction,
): Promise<{ hash: string; res: rpc.Api.GetTransactionResponse }> {
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error(`send error ${sent.hash}`);
  const res = await server.pollTransaction(sent.hash, { attempts: 40 });
  return { hash: sent.hash, res };
}

/** Classic operations (trustline, DEX buy), signed by `source`. */
async function classic(source: Keypair, ops: xdr.Operation[]): Promise<string> {
  const b = new TransactionBuilder(await server.getAccount(source.publicKey()), {
    fee: BASE_FEE,
    networkPassphrase: PASSPHRASE,
  });
  for (const op of ops) b.addOperation(op);
  const tx = b.setTimeout(60).build();
  tx.sign(source);
  const { hash, res } = await send(tx);
  if (res.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`${res.status} ${hash}`);
  return hash;
}

/** Enforcing simulation; on failure, throw with the diagnostic events (decodeArrhaError). */
async function simulate(tx: Transaction): Promise<rpc.Api.SimulateTransactionSuccessResponse> {
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim))
    throw new ChainCallError(
      `simulation: ${sim.error}`,
      sim.events.map((e) => e.toXdr("base64")),
    );
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error("simulation: no result");
  return sim;
}

function draft(source: string, seq: string, op: xdr.Operation): Transaction {
  return new TransactionBuilder(new Account(source, seq), {
    fee: BASE_FEE,
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(op)
    .setTimeout(60)
    .build();
}

/** Simulate, sign as `feePayer`, submit; return the hash and return value. */
async function invoke(
  feePayer: Keypair,
  op: xdr.Operation,
): Promise<{ hash: string; value: xdr.ScVal | undefined }> {
  const acc = await server.getAccount(feePayer.publicKey());
  const tx = new TransactionBuilder(acc, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(op)
    .setTimeout(60)
    .build();
  const prepared = rpc.assembleTransaction(tx, await simulate(tx)).build();
  prepared.sign(feePayer);
  const { hash, res } = await send(prepared);
  if (res.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`${res.status} ${hash}`);
  return { hash, value: res.returnValue };
}

const hostOp = (call: Invocation, auth: string[] = []) =>
  Operation.invokeHostFunction({
    func: xdr.HostFunction.fromXdr(call.hostFunction, "base64"),
    auth: auth.map((a) => xdr.SorobanAuthorizationEntry.fromXdr(a, "base64")),
  });

/** Auth entries for `call`, signed for the wallet by `signer` through `ruleId`. */
async function signedAuth(
  feePayer: Keypair,
  call: Invocation,
  account: string,
  ruleId: number,
  signer: Keypair,
): Promise<string[]> {
  const acc = await server.getAccount(feePayer.publicKey());
  const recording = await server.simulateTransaction(
    draft(feePayer.publicKey(), acc.sequenceNumber(), hostOp(call)),
  );
  if (rpc.Api.isSimulationError(recording))
    throw new ChainCallError(
      `simulation: ${recording.error}`,
      recording.events.map((e) => e.toXdr("base64")),
    );
  if (!rpc.Api.isSimulationSuccess(recording)) throw new Error("simulation: no result");
  return authorizeForRule({
    entries: (recording.result?.auth ?? []).map((a) => a.toXdr("base64")),
    expected: call,
    account,
    ruleId,
    signer,
    latestLedger: await reader.latestLedger(),
    networkPassphrase: PASSPHRASE,
  });
}

/** Submit `call` for the wallet, authorized by `signer` through `ruleId`. */
async function invokeAs(
  feePayer: Keypair,
  call: Invocation,
  account: string,
  ruleId: number,
  signer: Keypair,
): Promise<{ hash: string; value: xdr.ScVal | undefined }> {
  const auth = await signedAuth(feePayer, call, account, ruleId, signer);
  return invoke(feePayer, hostOp(call, auth));
}

// ---------------------------------------------------------------- the scenario

async function main(): Promise<void> {
  const keys = loadKeys();
  const { feePayer, payer, provider } = keys;
  console.log("Arrha agent budget, example scenario on testnet (Built on Stellar).");
  console.log({
    payer: payer.publicKey(),
    provider: provider.publicKey(),
    feePayer: feePayer.publicKey(),
    policy: TESTNET_POLICY_ID,
    factory: TESTNET_FACTORY_ID,
    usdc: TESTNET_USDC_ID,
  });
  for (const kp of [feePayer, payer, provider]) await ensureFunded(kp);

  // 0. Test USDC for the payer: Circle testnet USDC bought with friendbot XLM.
  const need = BUDGET + usdc("1");
  const have = await usdcBalance(payer.publicKey());
  if (have === null || have < need) {
    const ops: xdr.Operation[] = [];
    if (have === null) ops.push(Operation.changeTrust({ asset: USDC }));
    ops.push(
      Operation.pathPaymentStrictReceive({
        sendAsset: Asset.native(),
        sendMax: MAX_XLM,
        destination: payer.publicKey(),
        destAsset: USDC,
        destAmount: fromUnits(need - (have ?? 0n)),
        path: [],
      }),
    );
    record({
      step: "payer buys test USDC on the testnet DEX",
      result: "ok",
      hash: await classic(payer, ops),
    });
  }
  for (const kp of [provider]) {
    if ((await usdcBalance(kp.publicKey())) === null)
      record({
        step: "provider adds a USDC trustline",
        result: "ok",
        hash: await classic(kp, [Operation.changeTrust({ asset: USDC })]),
      });
  }

  // 1. The user's Arrha wallet, made by the factory, with 6 USDC in it.
  const walletParams = {
    factory: TESTNET_FACTORY_ID,
    salt: randomBytes(32).toString("hex"),
    signers: [{ kind: "delegated" as const, address: payer.publicKey() }],
  };
  const deployed = await invoke(feePayer, hostOp(buildWalletDeploy(walletParams)));
  const wallet = Address.fromScVal(must(deployed.value)).toString();
  const status = await walletStatus(reader, walletParams);
  record({
    step: "factory deploys the user's Arrha wallet",
    result: `${wallet}, vouched for: ${String(status.deployed)}`,
    hash: deployed.hash,
  });
  const fund = await invoke(
    payer,
    Operation.invokeContractFunction({
      contract: TESTNET_USDC_ID,
      function: "transfer",
      args: [
        Address.fromString(payer.publicKey()).toScVal(),
        Address.fromString(wallet).toScVal(),
        nativeToScVal(need, { type: "i128" }),
      ],
    }),
  );
  record({ step: `payer moves ${show(need)} into the wallet`, result: "ok", hash: fund.hash });

  // 2. The budget: a 5 USDC hold for the API provider, about one hour.
  const latest = await reader.latestLedger();
  const holdCall = buildHoldRule({
    account: wallet,
    policy: TESTNET_POLICY_ID,
    token: TESTNET_USDC_ID,
    merchant: provider.publicKey(),
    amount: BUDGET,
    validUntilLedger: latest + HOLD_LEDGERS,
    name: "agent budget",
  });
  const hold = await invokeAs(feePayer, holdCall, wallet, 0, payer);
  const ruleId = ruleIdOf(hold.value);
  record({
    step: `user approves a ${show(BUDGET)} budget for the provider (hold, rule ${String(ruleId)})`,
    result: `valid until ledger ${String(latest + HOLD_LEDGERS)}`,
    hash: hold.hash,
  });

  // The provider checks the hold is real before serving the agent.
  const params = {
    account: wallet,
    ruleId,
    merchant: provider.publicKey(),
    token: TESTNET_USDC_ID,
    policy: TESTNET_POLICY_ID,
    factory: TESTNET_FACTORY_ID,
  };
  const checked = await verifyHold(reader, params);
  if (!checked.ok) throw new Error(`verifyHold: ${checked.reason} ${checked.detail}`);
  record({
    step: "provider verifies the hold (verifyHold)",
    result: `ok, ${show(checked.hold.remaining)} available`,
  });

  // 3. The agent's metered calls; the provider captures each cost.
  let used = 0n;
  for (const [i, cost] of CALLS.entries()) {
    const call = buildCapture({
      account: wallet,
      token: TESTNET_USDC_ID,
      to: provider.publicKey(),
      amount: cost,
      ruleId,
    });
    const r = await invokeAs(provider, call, wallet, ruleId, provider);
    used += cost;
    record({
      step: `agent API call ${String(i + 1)}: provider captures ${show(cost)}`,
      result: `used ${show(used)}, left ${show(BUDGET - used)}`,
      hash: r.hash,
    });
  }

  // 4. A call that would go over the budget: refused by the policy, on chain.
  await overBudget(provider, wallet, ruleId, BUDGET - used);

  // 5. The provider releases the rest; the wallet's funds are free again.
  const release = await invoke(
    provider,
    hostOp(buildRelease({ policy: TESTNET_POLICY_ID, account: wallet, ruleId })),
  );
  record({
    step: `provider releases the unused ${show(BUDGET - used)}`,
    result: "ok",
    hash: release.hash,
  });
  const after = await verifyHold(reader, params);
  record({ step: "hold after release", result: after.ok ? "still active" : after.reason });

  const walletUsdc = await sacBalance(wallet);
  console.log("\nSUMMARY");
  console.log(`Budget ${show(BUDGET)}, used ${show(used)}, released ${show(BUDGET - used)}.`);
  console.log(`Wallet ${wallet} holds ${show(walletUsdc)}, all free to spend.`);
  console.log(JSON.stringify({ wallet, ruleId, provider: provider.publicKey(), log }, null, 2));
  console.log("Explorer: https://stellar.expert/explorer/testnet/tx/<hash>");
}

/**
 * Over-budget capture: first the enforcing simulation (what any client sees), then the
 * same capture submitted anyway with the footprint of an allowed one, so the policy
 * refuses it in a real transaction on the ledger.
 */
async function overBudget(
  provider: Keypair,
  wallet: string,
  ruleId: number,
  left: bigint,
): Promise<void> {
  const capture = (amount: bigint) =>
    buildCapture({
      account: wallet,
      token: TESTNET_USDC_ID,
      to: provider.publicKey(),
      amount,
      ruleId,
    });
  const ctx = { policy: TESTNET_POLICY_ID, account: wallet };

  const overAuth = await signedAuth(provider, capture(TOO_MUCH), wallet, ruleId, provider);
  const acc = await server.getAccount(provider.publicKey());
  const overTx = new TransactionBuilder(acc, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(hostOp(capture(TOO_MUCH), overAuth))
    .setTimeout(60)
    .build();
  try {
    await simulate(overTx);
    throw new Error("over-budget capture passed simulation");
  } catch (e) {
    const d = decodeArrhaError(e, ctx);
    record({
      step: `agent API call 4 costs ${show(TOO_MUCH)}, only ${show(left)} left: simulation`,
      result: `refused, ${d.kind === "arrha" ? `${d.name} (#${String(d.code)})` : errorText(e).slice(0, 120)}`,
    });
  }

  // Footprint and resources of an allowed capture (what is left), with headroom.
  const okAuth = await signedAuth(provider, capture(left), wallet, ruleId, provider);
  const okTx = new TransactionBuilder(acc, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(hostOp(capture(left), okAuth))
    .setTimeout(60)
    .build();
  const okSim = await simulate(okTx);
  const data = okSim.transactionData.build();
  const res = data.resources;
  // Auth nonces are ledger entries: swap the allowed capture's for the over-budget one's.
  const isNonce = (k: xdr.LedgerKey) =>
    k.type === "contractData" && k.contractData.key.type === "scvLedgerKeyNonce";
  const nonceKeys = overAuth.flatMap((b64) => {
    const creds = addressCredentials(
      xdr.SorobanAuthorizationEntry.fromXdr(b64, "base64").credentials,
    );
    if (creds === null) return [];
    return [
      xdr.LedgerKey.contractData(
        new xdr.LedgerKeyContractData({
          contract: creds.address,
          key: xdr.ScVal.scvLedgerKeyNonce(new xdr.ScNonceKey({ nonce: creds.nonce })),
          durability: xdr.ContractDataDurability.temporary,
        }),
      ),
    ];
  });
  const footprint = new xdr.LedgerFootprint({
    readOnly: res.footprint.readOnly,
    readWrite: [...res.footprint.readWrite.filter((k) => !isNonce(k)), ...nonceKeys],
  });
  const padded = new xdr.SorobanTransactionData({
    ext: data.ext,
    resources: new xdr.SorobanResources({
      footprint,
      instructions: Math.ceil(res.instructions * 1.5),
      diskReadBytes: Math.ceil(res.diskReadBytes * 1.5),
      writeBytes: Math.ceil(res.writeBytes * 1.5),
    }),
    resourceFee: data.resourceFee * 2n,
  });
  const fresh = await server.getAccount(provider.publicKey());
  const onChain = new TransactionBuilder(fresh, {
    fee: (BigInt(BASE_FEE) + padded.resourceFee).toString(),
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(hostOp(capture(TOO_MUCH), overAuth))
    .setSorobanData(padded)
    .setTimeout(60)
    .build();
  onChain.sign(provider);
  const { hash, res: out } = await send(onChain);
  if (out.status === rpc.Api.GetTransactionStatus.SUCCESS)
    throw new Error(`over-budget capture landed ${hash}`);
  const events =
    out.status === rpc.Api.GetTransactionStatus.FAILED
      ? (out.diagnosticEventsXdr ?? []).map((e) => e.toXdr("base64"))
      : [];
  const d = decodeArrhaError(new ChainCallError(out.status, events), ctx);
  if (d.kind !== "arrha" || d.name !== "OverCapture")
    throw new Error(
      `over-budget tx ${hash} failed for another reason: ${JSON.stringify(d).slice(0, 200)}`,
    );
  record({
    step: `the same call submitted anyway`,
    result: `${out.status} on chain, ${d.name} (#${String(d.code)}) raised by the policy; nothing moved`,
    hash,
  });
}

// ---------------------------------------------------------------- small helpers

function must(v: xdr.ScVal | undefined): xdr.ScVal {
  if (v === undefined) throw new Error("no return value");
  return v;
}

/** The id of the context rule `add_context_rule` returned. */
function ruleIdOf(v: xdr.ScVal | undefined): number {
  const rule: unknown = scValToNative(must(v));
  if (typeof rule === "object" && rule !== null && "id" in rule && typeof rule.id === "number")
    return rule.id;
  throw new Error("no rule id");
}

function fromUnits(n: bigint): string {
  const frac = (n % UNIT).toString().padStart(7, "0");
  return `${(n / UNIT).toString()}.${frac}`;
}

/** USDC balance of a G account through the SAC, or null without a trustline. */
async function usdcBalance(g: string): Promise<bigint | null> {
  try {
    return await sacBalance(g);
  } catch {
    return null;
  }
}

async function sacBalance(who: string): Promise<bigint> {
  const r = await reader.call(TESTNET_USDC_ID, "balance", [
    Address.fromString(who).toScVal().toXdr("base64"),
  ]);
  const v: unknown = scValToNative(xdr.ScVal.fromXdr(r.value, "base64"));
  if (typeof v !== "bigint") throw new Error("balance: not an i128");
  return v;
}

main().catch((e: unknown) => {
  console.error(`agent-budget failed: ${errorText(e).slice(0, 500)}`);
  process.exit(1);
});
