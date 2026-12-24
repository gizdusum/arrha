// Testnet end-to-end of the production arrha-policy contract.
//
// Every key is generated fresh and funded by friendbot; nothing is read from or
// written to disk. A throwaway test asset ("ARRT", issued by a fresh key) stands in
// for USDC: Circle's testnet USDC faucet needs a browser.
//
// By default the run uses the deployed policy (docs/testnet.md). Set
// ARRHA_POLICY_ID to use another one, or ARRHA_POLICY_ID=deploy to upload and deploy
// contracts/target/wasm32v1-none/release/arrha_policy.wasm first.
//
// The payer's wallet is made the way real Arrha wallets are: by an arrha-factory. A
// factory's token is fixed at construction, so each run deploys a factory for its ARRT
// from the uploaded factory wasm (docs/testnet.md).
//
// Run: pnpm --filter @arrha/testnet-e2e start
import {
  Address,
  Asset,
  BASE_FEE,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  authorizeInvocation,
  buildAuthorizationEntryPreimage,
  hash,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ChainCallError, decodeArrhaError } from "../../packages/sdk/src/errors.ts";

const RPC_URL = process.env.STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org";
const PASSPHRASE = Networks.TESTNET;
const KIT_ACCOUNT_WASM_HASH = "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1";
const DEPLOYED_POLICY = "CDO56TTNYVURFM4VZB2ASQHKHXYGGVUC7LNPSCNRNFPZMLH54XTHST3V";
/** The policy of 21 Dec 2026, which had audit 4's F1. Only the attack's control uses it. */
const OLD_POLICY = "CAZ3BY4SDRJSNDXB6N3RRL2UDPB4RGPHUIIEI3PYFZRGE644IMMKTPCO";
const FACTORY_WASM_HASH = "1179ee0f17667be798cb00841c3a04a1e4ae9a647638edf5ac2370b5c7904ca8";
const POLICY_WASM = fileURLToPath(
  new URL("../../contracts/target/wasm32v1-none/release/arrha_policy.wasm", import.meta.url),
);

const rawServer = new rpc.Server(RPC_URL);

// The public testnet RPC sometimes sheds load ("preflight queue full; retry later").
// Retry only those transport errors; a contract rejection is never retried (it comes
// back as a simulation error or a failed transaction, not as a thrown RPC error).
const TRANSIENT = /retry later|queue full|fetch failed|ECONNRESET|ETIMEDOUT|\b(429|502|503|504)\b/i;
/** Readable text for anything thrown: the RPC client sometimes throws plain objects. */
function errorText(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  try {
    return JSON.stringify(e);
  } catch {
    return String(e);
  }
}

async function retry<T>(what: string, f: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await f();
    } catch (e) {
      const msg = errorText(e);
      if (attempt >= 6 || !TRANSIENT.test(msg)) throw e;
      console.log(`  ${what}: transient RPC error, retry ${attempt}: ${msg.slice(0, 80)}`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}
const server = {
  getAccount: (a: string) => retry("getAccount", () => rawServer.getAccount(a)),
  getLatestLedger: () => retry("getLatestLedger", () => rawServer.getLatestLedger()),
  simulateTransaction: (tx: Parameters<rpc.Server["simulateTransaction"]>[0]) =>
    retry("simulate", () => rawServer.simulateTransaction(tx)),
  prepareTransaction: (tx: Parameters<rpc.Server["prepareTransaction"]>[0]) =>
    retry("prepare", () => rawServer.prepareTransaction(tx)),
  sendTransaction: async (tx: Parameters<rpc.Server["sendTransaction"]>[0]) => {
    const r = await retry("send", () => rawServer.sendTransaction(tx));
    if (r.status === "TRY_AGAIN_LATER") throw new Error("send: TRY_AGAIN_LATER (retry later)");
    return r;
  },
  pollTransaction: (h: string, o: Parameters<rpc.Server["pollTransaction"]>[1]) =>
    retry("poll", () => rawServer.pollTransaction(h, o)),
};

// Address credentials for V1 (ADDRESS) and Protocol 30 V2 (ADDRESS_V2) entries.
function getAddressCredentials(c: xdr.SorobanCredentials): xdr.SorobanAddressCredentials | null {
  if (c.type === "sorobanCredentialsAddress") return c.address;
  if (c.type === "sorobanCredentialsAddressV2") return c.addressV2;
  return null;
}
const log: { step: string; hash?: string | undefined; result: string }[] = [];

// ------------------------------------------------------------------ helpers

async function fund(kp: Keypair) {
  const r = await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`);
  if (!r.ok) throw new Error(`friendbot ${r.status}`);
}

async function submit(
  source: Keypair,
  op: xdr.Operation,
  label: string,
): Promise<{ hash: string; ret?: xdr.ScVal | undefined }> {
  const acc = await server.getAccount(source.publicKey());
  const tx = new TransactionBuilder(acc, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(op)
    .setTimeout(60)
    .build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(source);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR")
    throw new Error(`${label}: send error ${JSON.stringify(sent.errorResult)}`);
  const res = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (res.status !== rpc.Api.GetTransactionStatus.SUCCESS)
    throw new Error(`${label}: ${res.status} ${sent.hash}`);
  return { hash: sent.hash, ret: res.returnValue };
}

/** The return value of a submitted call, which must have one. */
function retOf(r: { hash: string; ret?: xdr.ScVal | undefined }): xdr.ScVal {
  if (!r.ret) throw new Error(`no return value in ${r.hash}`);
  return r.ret;
}

/** The id of the context rule an `add_context_rule` call returned. */
function ruleIdOf(r: { hash: string; ret?: xdr.ScVal | undefined }): number {
  const rule: unknown = scValToNative(retOf(r));
  if (typeof rule === "object" && rule !== null && "id" in rule && typeof rule.id === "number")
    return rule.id;
  throw new Error(`no rule id in ${r.hash}`);
}

async function classic(source: Keypair, op: xdr.Operation) {
  const acc = await server.getAccount(source.publicKey());
  const tx = new TransactionBuilder(acc, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(op)
    .setTimeout(60)
    .build();
  tx.sign(source);
  const sent = await server.sendTransaction(tx);
  await server.pollTransaction(sent.hash, { attempts: 30 });
}

function invokeOp(
  contract: string,
  fn: string,
  args: xdr.ScVal[],
  auth: xdr.SorobanAuthorizationEntry[] = [],
) {
  return Operation.invokeHostFunction({
    func: xdr.HostFunction.hostFunctionTypeInvokeContract(
      new xdr.InvokeContractArgs({
        contractAddress: Address.fromString(contract).toScAddress(),
        functionName: fn,
        args,
      }),
    ),
    auth,
  });
}

const sym = (s: string) => xdr.ScVal.scvSymbol(s);
const addr = (a: string) => Address.fromString(a).toScVal();
const i128 = (n: bigint) => nativeToScVal(n, { type: "i128" });
const u32 = (n: number) => xdr.ScVal.scvU32(n);
const map = (entries: [xdr.ScVal, xdr.ScVal][]) =>
  xdr.ScVal.scvMap(entries.map(([key, val]) => new xdr.ScMapEntry({ key, val })));
const delegated = (g: string) => xdr.ScVal.scvVec([sym("Delegated"), addr(g)]);

/**
 * Sign for the smart account with one Delegated (G-address) signer choosing `ruleId`,
 * or with no signer at all when `signer` is null.
 * 1. Simulate to learn the account's auth entry (nonce, credential type V1/V2).
 * 2. Put AuthPayload {signers: {Delegated(G): ""}, context_rule_ids: [ruleId]} in it.
 * 3. Add the G-address's own entry authorizing `account.__check_auth(AuthDigestPreimage)`.
 * Simulation in recording mode does not run __check_auth, so a rejected step fails
 * at submission (the RPC's enforcing preflight in prepareTransaction).
 */
async function invokeAsAccount(
  ...[feePayer, account, signer, ruleId, contract, fn, args, label]: AsAccount
) {
  const auth = await authAsAccount(
    feePayer,
    account,
    signer,
    ruleId,
    contract,
    fn,
    args,
    label,
    [],
  );
  return submit(feePayer, invokeOp(contract, fn, args, auth), label);
}

type AsAccount = [
  feePayer: Keypair,
  account: string,
  signer: Keypair | null,
  ruleId: number,
  contract: string,
  fn: string,
  args: xdr.ScVal[],
  label: string,
];

/** The signed auth entries of {@link invokeAsAccount}, which may cover `more` calls. */
async function authAsAccount(
  feePayer: Keypair,
  account: string,
  signer: Keypair | null,
  ruleId: number,
  contract: string,
  fn: string,
  args: xdr.ScVal[],
  label: string,
  more: xdr.SorobanAuthorizedInvocation[],
): Promise<xdr.SorobanAuthorizationEntry[]> {
  const acc = await server.getAccount(feePayer.publicKey());
  const draft = new TransactionBuilder(acc, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(invokeOp(contract, fn, args))
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(draft);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${label}: simulation ${sim.error}`);
  const latest = (await server.getLatestLedger()).sequence;
  const validUntil = latest + 100;

  const entries = (sim.result?.auth ?? []).map((entry) => {
    const ac = getAddressCredentials(entry.credentials);
    if (!ac || Address.fromScAddress(ac.address).toString() !== account) return entry;
    const root = entry.rootInvocation;
    return new xdr.SorobanAuthorizationEntry({
      credentials: entry.credentials,
      rootInvocation: new xdr.SorobanAuthorizedInvocation({
        function: root.function,
        subInvocations: [...root.subInvocations, ...more],
      }),
    });
  });
  const out: xdr.SorobanAuthorizationEntry[] = [];
  for (const entry of entries) {
    const creds = entry.credentials;
    const ac = getAddressCredentials(creds);
    if (!ac || Address.fromScAddress(ac.address).toString() !== account) {
      out.push(entry);
      continue;
    }
    const payloadHash = hash(
      buildAuthorizationEntryPreimage(entry, validUntil, PASSPHRASE).toXdr(),
    );
    // One rule id per call in the entry, in order.
    const ruleIds = xdr.ScVal.scvVec([ruleId, ...more.map(() => ruleId)].map(u32));
    const signers = signer
      ? [
          [delegated(signer.publicKey()), xdr.ScVal.scvBytes(Buffer.alloc(0))] as [
            xdr.ScVal,
            xdr.ScVal,
          ],
        ]
      : [];
    const signed = new xdr.SorobanAddressCredentials({
      address: ac.address,
      nonce: ac.nonce,
      signatureExpirationLedger: validUntil,
      signature: map([
        [sym("context_rule_ids"), ruleIds],
        [sym("signers"), map(signers)],
      ]),
    });
    const signedCreds =
      creds.type === "sorobanCredentialsAddressV2"
        ? xdr.SorobanCredentials.sorobanCredentialsAddressV2(signed)
        : xdr.SorobanCredentials.sorobanCredentialsAddress(signed);
    out.push(
      new xdr.SorobanAuthorizationEntry({
        credentials: signedCreds,
        rootInvocation: entry.rootInvocation,
      }),
    );
    if (!signer) continue;
    const digestPreimage = map([
      [sym("account"), addr(account)],
      [sym("context_rule_ids"), ruleIds],
      [sym("signature_payload"), xdr.ScVal.scvBytes(payloadHash)],
    ]);
    const checkAuthInvocation = new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({
          contractAddress: Address.fromString(account).toScAddress(),
          functionName: "__check_auth",
          args: [digestPreimage],
        }),
      ),
      subInvocations: [],
    });
    out.push(
      await authorizeInvocation({
        signer,
        validUntilLedgerSeq: validUntil,
        invocation: checkAuthInvocation,
        networkPassphrase: PASSPHRASE,
      }),
    );
  }
  return out;
}

async function readCall(source: Keypair, contract: string, fn: string, args: xdr.ScVal[]) {
  const acc = await server.getAccount(source.publicKey());
  const tx = new TransactionBuilder(acc, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(invokeOp(contract, fn, args))
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${fn}: ${sim.error}`);
  if (!sim.result) throw new Error(`${fn}: no result`);
  const value: unknown = scValToNative(sim.result.retval);
  return value;
}

let failures = 0;
async function step(
  name: string,
  fn: () => Promise<{ hash: string } | undefined>,
  expectFail = false,
) {
  try {
    const r = await fn();
    if (expectFail) {
      failures++;
      log.push({ step: name, hash: r ? r.hash : undefined, result: "UNEXPECTED SUCCESS" });
    } else {
      log.push({ step: name, hash: r ? r.hash : undefined, result: "ok" });
    }
  } catch (e) {
    const msg = errorText(e);
    if (!expectFail) {
      failures++;
      log.push({ step: name, result: `UNEXPECTED FAILURE: ${msg.slice(0, 200)}` });
    } else {
      log.push({ step: name, result: `rejected as expected: ${msg.slice(0, 140)}` });
    }
  }
  console.log(log[log.length - 1]);
}

function expectEq(name: string, got: unknown, want: unknown) {
  const g = String(got);
  const w = String(want);
  const ok = g === w;
  if (!ok) failures++;
  log.push({ step: name, result: ok ? `ok (${g})` : `MISMATCH: got ${g}, want ${w}` });
  console.log(log[log.length - 1]);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ run

const ops = Keypair.random(); // fee payer, deployer
const issuer = Keypair.random();
const payer = Keypair.random(); // stands in for the passkey
const merchant = Keypair.random();
const shop = Keypair.random();
const attacker = Keypair.random();
await Promise.all([ops, issuer, payer, merchant, shop, attacker].map(fund));
console.log("funded keys");

// Test asset + its Stellar Asset Contract
const asset = new Asset("ARRT", issuer.publicKey());
await submit(ops, Operation.createStellarAssetContract({ asset }), "deploy SAC").catch(
  () => undefined,
);
const token = asset.contractId(PASSPHRASE);
for (const kp of [merchant, shop, attacker]) await classic(kp, Operation.changeTrust({ asset }));

// Policy contract
let policy = process.env.ARRHA_POLICY_ID ?? DEPLOYED_POLICY;
if (policy === "deploy") {
  const wasm = readFileSync(POLICY_WASM);
  await submit(ops, Operation.uploadContractWasm({ wasm }), "upload policy").catch(() => undefined);
  const d = await submit(
    ops,
    Operation.createCustomContract({
      address: Address.fromString(ops.publicKey()),
      wasmHash: hash(wasm),
    }),
    "deploy policy",
  );
  policy = Address.fromScVal(retOf(d)).toString();
  log.push({ step: "deploy policy", hash: d.hash, result: policy });
}

/** A factory for this run's token, pinned to the kit wasm and `by`, and a wallet from it. */
async function makeWallet(by: string) {
  const deployed = await submit(
    ops,
    Operation.createCustomContract({
      address: Address.fromString(ops.publicKey()),
      wasmHash: Buffer.from(FACTORY_WASM_HASH, "hex"),
      constructorArgs: [
        xdr.ScVal.scvBytes(Buffer.from(KIT_ACCOUNT_WASM_HASH, "hex")),
        addr(by),
        addr(token),
      ],
    }),
    "deploy factory",
  );
  const from = Address.fromScVal(retOf(deployed)).toString();
  log.push({
    step: `deploy arrha-factory for ARRT, policy ${by}`,
    hash: deployed.hash,
    result: from,
  });
  // The payer's smart account: signer = payer, guard from the constructor
  const made = await submit(
    ops,
    invokeOp(from, "deploy", [
      xdr.ScVal.scvBytes(Keypair.random().rawPublicKey()),
      xdr.ScVal.scvVec([delegated(payer.publicKey())]),
    ]),
    "deploy account",
  );
  const wallet = Address.fromScVal(retOf(made)).toString();
  log.push({ step: "factory.deploy smart account with guard", hash: made.hash, result: wallet });
  return { factory: from, account: wallet };
}
const { factory, account } = await makeWallet(policy);
expectEq(
  "factory vouches for the account",
  await readCall(ops, factory, "is_arrha_account", [addr(account)]),
  true,
);
console.log({ token, policy, factory, account });

const U = 10_000_000n; // 7 decimals
async function readI128(contract: string, fn: string, args: xdr.ScVal[]): Promise<bigint> {
  const v = await readCall(ops, contract, fn, args);
  if (typeof v !== "bigint") throw new Error(`${fn}: expected an i128`);
  return v;
}
const balance = async () => (await readI128(token, "balance", [addr(account)])) / U;
const heldTotal = async () => (await readI128(policy, "held_total", [addr(account)])) / U;

await step("mint 1000 ARRT to account", () =>
  submit(issuer, invokeOp(token, "mint", [addr(account), i128(1000n * U)]), "mint"),
);

const execArgs = (to: string, amount: bigint) => [
  addr(token),
  sym("transfer"),
  xdr.ScVal.scvVec([addr(account), addr(to), i128(amount)]),
];

// 0. Nobody can use the payer's rule without the payer's signature.
await step(
  "unsigned execute through payer rule",
  () =>
    invokeAsAccount(
      attacker,
      account,
      null,
      0,
      account,
      "execute",
      execArgs(attacker.publicKey(), 1n * U),
      "unsigned",
    ),
  true,
);

// 1. Payer approves a 200 ARRT hold for the merchant (new context rule)
const holdParams = (m: string, amount: bigint) =>
  xdr.ScVal.scvVec([
    sym("Hold"),
    map([
      [sym("amount"), i128(amount * U)],
      [sym("merchant"), addr(m)],
      [sym("token"), addr(token)],
    ]),
  ]);
const addRuleArgs = (name: string, m: string, amount: bigint, until: number, by = policy) => [
  xdr.ScVal.scvVec([sym("CallContract"), addr(token)]),
  xdr.ScVal.scvString(name),
  u32(until),
  xdr.ScVal.scvVec([delegated(m)]),
  map([[addr(by), holdParams(m, amount)]]),
];
let latest = (await server.getLatestLedger()).sequence;
let holdRule = -1;
await step("payer approves 200 ARRT hold (add_context_rule)", async () => {
  const r = await invokeAsAccount(
    ops,
    account,
    payer,
    0,
    account,
    "add_context_rule",
    addRuleArgs("hotel hold", merchant.publicKey(), 200n, latest + 2000),
    "hold",
  );
  holdRule = ruleIdOf(r);
  return r;
});
expectEq("held_total after hold", await heldTotal(), 200n);

// 1b. Audit 4, F1: one signature that adds a hold and strips the policy from the rule id the
// hold is about to get. The account checks every call of an auth entry before any of them
// runs, so the second call is judged while the rule does not exist yet. Simulated in enforcing
// mode with real signatures and never sent. The same entry is accepted by the policy of
// 21 Dec, so the refusal is the policy's and not a malformed call.
/** The outcome of one entry with a 1 ARRT hold for the attacker's friend and `second`. */
async function oneEntry(
  wallet: string,
  walletPolicy: string,
  second: { fn: string; args: xdr.ScVal[] },
): Promise<string> {
  const until = (await server.getLatestLedger()).sequence + 2000;
  const args = addRuleArgs("back door", shop.publicKey(), 1n, until, walletPolicy);
  const call = new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: Address.fromString(wallet).toScAddress(),
        functionName: second.fn,
        args: second.args,
      }),
    ),
    subInvocations: [],
  });
  const add = "add_context_rule";
  const auth = await authAsAccount(ops, wallet, payer, 0, wallet, add, args, "one entry", [call]);
  const acc = await server.getAccount(ops.publicKey());
  const sim = await server.simulateTransaction(
    new TransactionBuilder(acc, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
      .addOperation(invokeOp(wallet, add, args, auth))
      .setTimeout(60)
      .build(),
  );
  if (!rpc.Api.isSimulationError(sim)) return "accepted";
  const e = decodeArrhaError(
    new ChainCallError(
      sim.error,
      sim.events.map((ev) => ev.toXdr("base64")),
    ),
    { policy: walletPolicy, account: wallet },
  );
  return e.kind === "arrha"
    ? `${e.name} (#${String(e.code)}) from the policy`
    : `${e.kind}: ${JSON.stringify(e)}`;
}
/** Whether a contract exists on this network. */
async function onChain(id: string): Promise<boolean> {
  const key = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: Address.fromString(id).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
  return (await retry("look", () => rawServer.getLedgerEntries(key))).entries.length > 0;
}
/** `remove_policy(the next rule id, the policy's id)` on `wallet`. */
async function stripNextRule(wallet: string, walletPolicy: string, next: number) {
  const id = await readCall(ops, wallet, "get_policy_id", [addr(walletPolicy)]);
  if (typeof id !== "number") throw new Error("get_policy_id: expected a u32");
  return { fn: "remove_policy", args: [u32(next), u32(id)] };
}
const renameGuard = {
  fn: "update_context_rule_name",
  args: [u32(0), xdr.ScVal.scvString("main")],
};
if (policy !== OLD_POLICY) {
  expectEq(
    "one entry: add a hold and strip the policy from its rule",
    await oneEntry(account, policy, await stripNextRule(account, policy, holdRule + 1)),
    "Forbidden (#12) from the policy",
  );
  expectEq(
    "one entry: add a hold and rename the payer's rule (control)",
    await oneEntry(account, policy, renameGuard),
    "accepted",
  );
  // A testnet reset deletes the old policy, and nothing brings it back: then this control is out.
  if (await onChain(OLD_POLICY)) {
    const old = await makeWallet(OLD_POLICY);
    await submit(issuer, invokeOp(token, "mint", [addr(old.account), i128(1n * U)]), "mint old");
    expectEq(
      "the same attack on a wallet with the 21 Dec policy",
      await oneEntry(old.account, OLD_POLICY, await stripNextRule(old.account, OLD_POLICY, 1)),
      "accepted",
    );
  } else {
    log.push({ step: "the same attack on the 21 Dec policy", result: "skipped: not on testnet" });
    console.log(log[log.length - 1]);
  }
  expectEq("held_total after the attempts", await heldTotal(), 200n);
}

// 2. Merchant captures 140 of 200; 61 more is over the rest.
await step("merchant captures 140 ARRT", () =>
  invokeAsAccount(
    ops,
    account,
    merchant,
    holdRule,
    token,
    "transfer",
    [addr(account), addr(merchant.publicKey()), i128(140n * U)],
    "capture",
  ),
);
await step(
  "merchant over-capture 61 ARRT",
  () =>
    invokeAsAccount(
      ops,
      account,
      merchant,
      holdRule,
      token,
      "transfer",
      [addr(account), addr(merchant.publicKey()), i128(61n * U)],
      "overcapture",
    ),
  true,
);

// 3. Payer spends: free balance through execute only. A capture counts as an outflow for
// the rest of its ledger (docs/LIMITATIONS.md, same-ledger rule), and simulation runs at the
// latest closed ledger, so wait for the ledger after the capture first, as clients do.
const afterCapture = (await server.getLatestLedger()).sequence;
while ((await server.getLatestLedger()).sequence <= afterCapture) await sleep(1000);
await step("payer execute transfer 800 ARRT (free balance)", () =>
  invokeAsAccount(
    ops,
    account,
    payer,
    0,
    account,
    "execute",
    execArgs(shop.publicKey(), 800n * U),
    "spend ok",
  ),
);
await step(
  "payer execute transfer 1 ARRT below held",
  () =>
    invokeAsAccount(
      ops,
      account,
      payer,
      0,
      account,
      "execute",
      execArgs(shop.publicKey(), 1n * U),
      "spend held",
    ),
  true,
);
await step(
  "payer direct transfer while held",
  () =>
    invokeAsAccount(
      ops,
      account,
      payer,
      0,
      token,
      "transfer",
      [addr(account), addr(shop.publicKey()), i128(1n * U)],
      "direct",
    ),
  true,
);
await step(
  "payer removes active hold rule",
  () =>
    invokeAsAccount(
      ops,
      account,
      payer,
      0,
      account,
      "remove_context_rule",
      [u32(holdRule)],
      "remove",
    ),
  true,
);
await step(
  "payer opens a self-hold over held funds",
  () =>
    invokeAsAccount(
      ops,
      account,
      payer,
      0,
      account,
      "add_context_rule",
      addRuleArgs("self", shop.publicKey(), 1n, latest + 2000),
      "self hold",
    ),
  true,
);
await step(
  "payer removes the guard rule",
  () =>
    invokeAsAccount(
      ops,
      account,
      payer,
      0,
      account,
      "remove_context_rule",
      [u32(0)],
      "remove guard",
    ),
  true,
);

// 4. Merchant releases the rest; payer spends it and cleans up.
await step("merchant releases remaining 60 ARRT", () =>
  submit(merchant, invokeOp(policy, "release", [addr(account), u32(holdRule)]), "release"),
);
expectEq("held_total after release", await heldTotal(), 0n);
await step("payer execute transfer 60 ARRT after release", () =>
  invokeAsAccount(
    ops,
    account,
    payer,
    0,
    account,
    "execute",
    execArgs(shop.publicKey(), 60n * U),
    "spend released",
  ),
);
await step("payer removes released hold rule", () =>
  invokeAsAccount(
    ops,
    account,
    payer,
    0,
    account,
    "remove_context_rule",
    [u32(holdRule)],
    "cleanup",
  ),
);

// 5. Short hold that expires unused.
await step("mint 100 ARRT to account", () =>
  submit(issuer, invokeOp(token, "mint", [addr(account), i128(100n * U)]), "mint 2"),
);
latest = (await server.getLatestLedger()).sequence;
const shortUntil = latest + 4;
let shortRule = -1;
await step(`payer approves 50 ARRT hold expiring at ledger ${shortUntil}`, async () => {
  const r = await invokeAsAccount(
    ops,
    account,
    payer,
    0,
    account,
    "add_context_rule",
    addRuleArgs("short hold", merchant.publicKey(), 50n, shortUntil),
    "short hold",
  );
  shortRule = ruleIdOf(r);
  return r;
});
expectEq("held_total with short hold", await heldTotal(), 50n);
await step(
  "payer execute transfer 51 ARRT while short hold active",
  () =>
    invokeAsAccount(
      ops,
      account,
      payer,
      0,
      account,
      "execute",
      execArgs(shop.publicKey(), 51n * U),
      "spend held 2",
    ),
  true,
);
while ((await server.getLatestLedger()).sequence <= shortUntil + 1) await sleep(2000);
console.log("short hold expired");
expectEq("held_total after expiry", await heldTotal(), 0n);
await step(
  "merchant captures after expiry",
  () =>
    invokeAsAccount(
      ops,
      account,
      merchant,
      shortRule,
      token,
      "transfer",
      [addr(account), addr(merchant.publicKey()), i128(1n * U)],
      "late capture",
    ),
  true,
);
await step("payer execute transfer 100 ARRT after expiry", () =>
  invokeAsAccount(
    ops,
    account,
    payer,
    0,
    account,
    "execute",
    execArgs(shop.publicKey(), 100n * U),
    "spend expired",
  ),
);
await step("payer removes expired hold rule", () =>
  invokeAsAccount(
    ops,
    account,
    payer,
    0,
    account,
    "remove_context_rule",
    [u32(shortRule)],
    "cleanup 2",
  ),
);
expectEq("account balance at end", await balance(), 0n);

console.log("\nRESULTS");
console.log(
  JSON.stringify({ token, policy, factory, account, merchant: merchant.publicKey(), log }, null, 2),
);
if (failures > 0) {
  console.error(`${failures} step(s) did not behave as expected`);
  process.exit(1);
}
console.log("all steps behaved as expected");
