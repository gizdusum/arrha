// Spike S6: testnet end-to-end of Arrha holds as smart-account policies.
//
// Every key is generated fresh and funded by friendbot; nothing is read from or
// written to disk. A throwaway test asset ("ARRT", issued by a fresh key) stands
// in for USDC so the run needs no faucet.
//
// Run: pnpm --filter @arrha/spike-e2e start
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

const RPC_URL = process.env.STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org";
const PASSPHRASE = Networks.TESTNET;
const KIT_ACCOUNT_WASM_HASH = "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1";
const POLICY_WASM = fileURLToPath(
  new URL("../../contracts/target/wasm32v1-none/release/arrha_spike.wasm", import.meta.url),
);

const server = new rpc.Server(RPC_URL);

// Address credentials for V1 (ADDRESS) and Protocol 30 V2 (ADDRESS_V2) entries.
function getAddressCredentials(c: xdr.SorobanCredentials): xdr.SorobanAddressCredentials | null {
  if (c.type === "sorobanCredentialsAddress") return c.address;
  if (c.type === "sorobanCredentialsAddressV2") return c.addressV2;
  return null;
}
const log: { step: string; hash?: string; result: string }[] = [];

// ------------------------------------------------------------------ helpers

async function fund(kp: Keypair) {
  const r = await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`);
  if (!r.ok) throw new Error(`friendbot ${r.status}`);
}

async function submit(
  source: Keypair,
  op: xdr.Operation,
  label: string,
): Promise<{ hash: string; ret?: xdr.ScVal }> {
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
  if (res.status !== "SUCCESS") throw new Error(`${label}: ${res.status} ${sent.hash}`);
  return { hash: sent.hash, ret: (res as rpc.Api.GetSuccessfulTransactionResponse).returnValue };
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
 * Sign for the smart account with one Delegated (G-address) signer choosing `ruleId`.
 * 1. Simulate to learn the account's auth entry (nonce, credential type V1/V2).
 * 2. Put AuthPayload {signers: {Delegated(G): ""}, context_rule_ids: [ruleId]} in it.
 * 3. Add the G-address's own entry authorizing `account.__check_auth(AuthDigestPreimage)`.
 */
async function invokeAsAccount(
  feePayer: Keypair,
  account: string,
  signer: Keypair,
  ruleId: number,
  contract: string,
  fn: string,
  args: xdr.ScVal[],
  label: string,
) {
  const acc = await server.getAccount(feePayer.publicKey());
  const draft = new TransactionBuilder(acc, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(invokeOp(contract, fn, args))
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(draft);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${label}: simulation ${sim.error}`);
  const latest = (await server.getLatestLedger()).sequence;
  const validUntil = latest + 100;

  const entries = sim.result?.auth ?? [];
  const out: xdr.SorobanAuthorizationEntry[] = [];
  for (const entry of entries) {
    const creds = entry.credentials;
    const ac = getAddressCredentials(creds);
    if (!ac || Address.fromScAddress(ac.address).toString() !== account) {
      out.push(entry);
      continue;
    }
    const payloadHash = hash(
      buildAuthorizationEntryPreimage(entry, validUntil, PASSPHRASE).toXDR(),
    );
    const ruleIds = xdr.ScVal.scvVec([u32(ruleId)]);
    const signed = new xdr.SorobanAddressCredentials({
      address: ac.address,
      nonce: ac.nonce,
      signatureExpirationLedger: validUntil,
      signature: map([
        [sym("context_rule_ids"), ruleIds],
        [
          sym("signers"),
          map([[delegated(signer.publicKey()), xdr.ScVal.scvBytes(Buffer.alloc(0))]]),
        ],
      ]),
    });
    const signedCreds =
      creds.type === "sorobanCredentialsAddressV2"
        ? xdr.SorobanCredentials.sorobanCredentialsAddressV2(signed)
        : xdr.SorobanCredentials.sorobanCredentialsAddress(signed);
    const accountEntry = new xdr.SorobanAuthorizationEntry({
      credentials: signedCreds,
      rootInvocation: entry.rootInvocation,
    });
    console.log(`  auth: account entry uses ${creds.type}`);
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
    const signerEntry = await authorizeInvocation({
      signer,
      validUntilLedgerSeq: validUntil,
      invocation: checkAuthInvocation,
      networkPassphrase: PASSPHRASE,
    });
    out.push(accountEntry, signerEntry);
  }
  return submit(feePayer, invokeOp(contract, fn, args, out), label);
}

async function readCall(source: Keypair, contract: string, fn: string, args: xdr.ScVal[]) {
  const acc = await server.getAccount(source.publicKey());
  const tx = new TransactionBuilder(acc, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(invokeOp(contract, fn, args))
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${fn}: ${sim.error}`);
  return scValToNative(sim.result!.retval);
}

async function step(name: string, fn: () => Promise<{ hash: string } | void>, expectFail = false) {
  try {
    const r = await fn();
    if (expectFail) {
      log.push({ step: name, hash: r ? r.hash : undefined, result: "UNEXPECTED SUCCESS" });
      throw new Error(`${name} should have failed`);
    }
    log.push({ step: name, hash: r ? r.hash : undefined, result: "ok" });
  } catch (e) {
    if (!expectFail) throw e;
    const msg = String((e as Error).message);
    if (msg.includes("should have failed")) throw e;
    log.push({ step: name, result: `rejected as expected: ${msg.slice(0, 140)}` });
  }
  console.log(log[log.length - 1]);
}

// ------------------------------------------------------------------ run

const ops = Keypair.random(); // fee payer, deployer
const issuer = Keypair.random();
const payer = Keypair.random(); // stands in for the passkey
const merchant = Keypair.random();
const shop = Keypair.random();
await Promise.all([ops, issuer, payer, merchant, shop].map(fund));
console.log("funded keys");

// Test asset + its Stellar Asset Contract
const asset = new Asset("ARRT", issuer.publicKey());
await submit(ops, Operation.createStellarAssetContract({ asset }), "deploy SAC").catch(
  () => undefined,
);
const token = asset.contractId(PASSPHRASE);
for (const kp of [merchant, shop]) await classic(kp, Operation.changeTrust({ asset }));

// Policy contract
const wasm = readFileSync(POLICY_WASM);
await submit(ops, Operation.uploadContractWasm({ wasm }), "upload policy");
const policyDeploy = await submit(
  ops,
  Operation.createCustomContract({
    address: Address.fromString(ops.publicKey()),
    wasmHash: hash(wasm),
  }),
  "deploy policy",
);
const policy = Address.fromScVal(policyDeploy.ret!).toString();

// Payer's smart account: kit wasm, signer = payer, guard on the default rule
const guardParams = xdr.ScVal.scvVec([sym("Guard"), map([[sym("token"), addr(token)]])]);
const accountDeploy = await submit(
  ops,
  Operation.createCustomContract({
    address: Address.fromString(ops.publicKey()),
    wasmHash: Buffer.from(KIT_ACCOUNT_WASM_HASH, "hex"),
    constructorArgs: [
      xdr.ScVal.scvVec([delegated(payer.publicKey())]),
      map([[addr(policy), guardParams]]),
    ],
  }),
  "deploy account",
);
const account = Address.fromScVal(accountDeploy.ret!).toString();
log.push({ step: "deploy smart account with guard", hash: accountDeploy.hash, result: account });
console.log({ token, policy, account });

// Fund the account with 1000 ARRT (7 decimals)
const U = 10_000_000n;
await step("mint 1000 ARRT to account", () =>
  submit(issuer, invokeOp(token, "mint", [addr(account), i128(1000n * U)]), "mint"),
);

// 1. Payer approves a 200 ARRT hold for the merchant (new context rule)
const latest = (await server.getLatestLedger()).sequence;
const holdUntil = latest + 2000;
const holdParams = xdr.ScVal.scvVec([
  sym("Hold"),
  map([
    [sym("amount"), i128(200n * U)],
    [sym("merchant"), addr(merchant.publicKey())],
    [sym("token"), addr(token)],
  ]),
]);
const addRuleArgs = [
  xdr.ScVal.scvVec([sym("CallContract"), addr(token)]),
  xdr.ScVal.scvString("hotel hold"),
  u32(holdUntil),
  xdr.ScVal.scvVec([delegated(merchant.publicKey())]),
  map([[addr(policy), holdParams]]),
];
let holdRule = -1;
await step("payer approves 200 ARRT hold (add_context_rule)", async () => {
  const r = await invokeAsAccount(
    ops,
    account,
    payer,
    0,
    account,
    "add_context_rule",
    addRuleArgs,
    "hold",
  );
  holdRule = scValToNative(r.ret!).id;
  return r;
});
console.log("held_total", await readCall(ops, policy, "held_total", [addr(account)]));

// 2. Merchant captures 140 of 200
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
// 3. Merchant tries to capture 61 more (only 60 left)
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

// 4. Payer spends through execute within free balance (860 - 60 held = 800 free)
const execArgs = (amount: bigint) => [
  addr(token),
  sym("transfer"),
  xdr.ScVal.scvVec([addr(account), addr(shop.publicKey()), i128(amount)]),
];
await step("payer execute transfer 800 ARRT (free balance)", () =>
  invokeAsAccount(ops, account, payer, 0, account, "execute", execArgs(800n * U), "spend ok"),
);
// 5. Payer tries to dip into the held 60
await step(
  "payer execute transfer 1 ARRT below held",
  () => invokeAsAccount(ops, account, payer, 0, account, "execute", execArgs(1n * U), "spend held"),
  true,
);
// 6. Payer direct transfer while held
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
// 7. Payer tries to remove the hold rule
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
// 8. Merchant releases the rest
await step("merchant releases remaining 60 ARRT", () =>
  submit(merchant, invokeOp(policy, "release", [addr(account), u32(holdRule)]), "release"),
);
console.log("held_total", await readCall(ops, policy, "held_total", [addr(account)]));
// 9. Payer can now spend the released funds and clean up the rule
await step("payer execute transfer 60 ARRT after release", () =>
  invokeAsAccount(ops, account, payer, 0, account, "execute", execArgs(60n * U), "spend released"),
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

console.log("\nRESULTS");
console.log(
  JSON.stringify({ token, policy, account, merchant: merchant.publicKey(), log }, null, 2),
);
