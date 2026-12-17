/**
 * Merchant quickstart, as one typechecked file. Every code block in `packages/sdk/README.md`
 * ("Quickstart") is copied from here, and `test/readme-examples.test.ts` fails if they drift
 * apart. `pnpm --filter @arrha/sdk typecheck` compiles this file, so CI catches API changes.
 *
 * Testnet only. Nothing here runs on import: the functions are called by your own server code.
 */

// #region config
import type { Keypair } from "@stellar/stellar-sdk";
import {
  Account,
  Address,
  BASE_FEE,
  Networks,
  Operation,
  TransactionBuilder,
  authorizeEntry,
  rpc,
  xdr,
} from "@stellar/stellar-sdk";
import { z } from "zod";
import {
  ChainCallError,
  READ_ONLY_SOURCE,
  TESTNET_FACTORY_ID,
  TESTNET_POLICY_ID,
  TESTNET_USDC_ID,
  addressCredentials,
  authorizeForRule,
  buildCapture,
  buildRelease,
  createRpcReader,
  decodeArrhaError,
  verifyHold,
  type Invocation,
  type VerifiedHold,
} from "@arrha/sdk";

// Your own config, never values sent by the payer.
const config = {
  rpcUrl: "https://soroban-testnet.stellar.org", // use an RPC you trust
  networkPassphrase: Networks.TESTNET,
  policy: TESTNET_POLICY_ID,
  factory: TESTNET_FACTORY_ID,
  token: TESTNET_USDC_ID, // Circle testnet USDC (SAC)
} as const;

const reader = createRpcReader({
  rpcUrl: config.rpcUrl,
  networkPassphrase: config.networkPassphrase,
});
const server = new rpc.Server(config.rpcUrl);
// #endregion config

// #region verify
/** Check a hold before you hand over the room key, the car or the job. */
export async function checkHold(
  account: string, // the payer's wallet (C...), from the payer
  ruleId: number, // the hold rule, from the payer
  merchant: string, // your own address, from your config
): Promise<VerifiedHold> {
  const r = await verifyHold(reader, {
    account,
    ruleId,
    merchant,
    token: config.token,
    policy: config.policy,
    factory: config.factory,
  });
  if (!r.ok) throw new Error(`Do not trust this hold: ${r.reason} (${r.detail})`);
  return r.hold; // r.hold.remaining: bigint, smallest unit (USDC has 7 decimals)
}
// #endregion verify

// #region simulate
/** Recording-mode simulation: which auth entries does this call need? */
async function simulate(call: Invocation): Promise<string[]> {
  // A placeholder source, so no entry turns into source-account auth (the relay refuses those).
  const tx = new TransactionBuilder(new Account(READ_ONLY_SOURCE, "0"), {
    fee: BASE_FEE,
    networkPassphrase: config.networkPassphrase,
  })
    .addOperation(
      Operation.invokeHostFunction({
        func: xdr.HostFunction.fromXdr(call.hostFunction, "base64"),
        auth: [],
      }),
    )
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    // Keep the diagnostic events: decodeArrhaError needs them to name the error.
    throw new ChainCallError(
      sim.error,
      sim.events.map((e) => e.toXdr("base64")),
    );
  }
  return (sim.result?.auth ?? []).map((a) => a.toXdr("base64"));
}
// #endregion simulate

// #region capture
/** A signed call: base64 host function and auth entries, the relay's request body. */
export interface SignedCall {
  readonly func: string;
  readonly auth: string[];
}

/** Capture `amount` (smallest unit) from the hold, signed by the merchant's key. */
export async function signCapture(
  merchant: Keypair,
  account: string,
  ruleId: number,
  amount: bigint,
): Promise<SignedCall> {
  const call = buildCapture({
    account,
    token: config.token,
    to: merchant.publicKey(),
    amount,
    ruleId,
  });
  const auth = await authorizeForRule({
    entries: await simulate(call),
    expected: call, // signs only exactly this transfer, nothing nested
    account,
    ruleId, // the merchant acts through the hold rule
    signer: merchant,
    latestLedger: await reader.latestLedger(),
    networkPassphrase: config.networkPassphrase,
  });
  return { func: call.hostFunction, auth };
}
// #endregion capture

// #region release
/** Release what is left of the hold. Needs only the merchant's own signature. */
export async function signRelease(
  merchant: Keypair,
  account: string,
  ruleId: number,
): Promise<SignedCall> {
  const call = buildRelease({ policy: config.policy, account, ruleId });
  const entries = await simulate(call);
  if (entries.length !== 1) throw new Error("Release should need exactly one signature");
  const entry = xdr.SorobanAuthorizationEntry.fromXdr(entries[0] ?? "", "base64");
  const creds = addressCredentials(entry.credentials); // V1 or Protocol 30 V2
  const fn = entry.rootInvocation.function;
  if (
    creds === null ||
    Address.fromScAddress(creds.address).toString() !== merchant.publicKey() ||
    fn.type !== "sorobanAuthorizedFunctionTypeContractFn" ||
    fn.contractFn.functionName.toString() !== "release" ||
    entry.rootInvocation.subInvocations.length > 0
  ) {
    throw new Error("Unexpected authorization for release");
  }
  const validUntil = (await reader.latestLedger()) + 60; // about 5 minutes
  const signed = await authorizeEntry(entry, merchant, validUntil, config.networkPassphrase);
  return { func: call.hostFunction, auth: [signed.toXdr("base64")] };
}
// #endregion release

// #region relay
const RelayAnswer = z.union([
  z.object({
    success: z.literal(true),
    data: z.object({ hash: z.string().nullable().optional(), status: z.string() }),
  }),
  z.object({ success: z.literal(false), error: z.string(), reason: z.string().optional() }),
]);

/** Submit through an Arrha relay, which pays the fee: e.g. `/api/relay` of `pnpm demo`. */
export async function submitViaRelay(relayUrl: string, signed: SignedCall): Promise<string> {
  const res = await fetch(relayUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(signed),
  });
  const answer = RelayAnswer.parse(await res.json());
  if (!answer.success) throw new Error(`Relay refused: ${answer.reason ?? answer.error}`);
  if (!answer.data.hash) throw new Error(`Relay answered ${answer.data.status} without a hash`);
  return answer.data.hash; // status PENDING means sent but not confirmed yet
}
// #endregion relay

// #region direct
/** Or submit yourself: `feePayer` is any funded account of yours (the merchant works). */
export async function submitDirect(feePayer: Keypair, signed: SignedCall): Promise<string> {
  const tx = new TransactionBuilder(await server.getAccount(feePayer.publicKey()), {
    fee: BASE_FEE,
    networkPassphrase: config.networkPassphrase,
  })
    .addOperation(
      Operation.invokeHostFunction({
        func: xdr.HostFunction.fromXdr(signed.func, "base64"),
        auth: signed.auth.map((a) => xdr.SorobanAuthorizationEntry.fromXdr(a, "base64")),
      }),
    )
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(tx); // enforcing: the signed auth is checked
  if (rpc.Api.isSimulationError(sim)) {
    throw new ChainCallError(
      sim.error,
      sim.events.map((e) => e.toXdr("base64")),
    );
  }
  const prepared = rpc.assembleTransaction(tx, sim).build();
  prepared.sign(feePayer);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") throw new Error(`Rejected: ${sent.hash}`);
  const done = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    throw new Error(`Transaction ${sent.hash}: ${done.status}`);
  }
  return sent.hash;
}
// #endregion direct

// #region errors
/** Turn any failure above into something a cashier can act on. */
export function explain(e: unknown, account: string): string {
  const d = decodeArrhaError(e, { policy: config.policy, account });
  switch (d.kind) {
    case "arrha":
      if (d.name === "OverCapture") return "That is more than is left on the hold.";
      if (d.name === "HoldClosed") return "The hold has expired, was released or is fully used.";
      return `Arrha refused the call: ${d.name} (#${d.code}).`;
    case "account":
      return `The wallet refused the call: ${d.name} (#${d.code}).`;
    case "auth-rejected":
      return "The wallet rejected the signature (wrong merchant key or rule).";
    case "unknown":
      return `Failed: ${d.message}`;
  }
}
// #endregion errors

// #region flow
/** Check-out: verify, capture what was used, release the rest. */
export async function checkOut(
  merchant: Keypair,
  account: string,
  ruleId: number,
  used: bigint,
  relayUrl: string,
): Promise<void> {
  try {
    const hold = await checkHold(account, ruleId, merchant.publicKey());
    if (used > hold.remaining) throw new Error("Usage is above what the payer approved");
    if (used > 0n)
      await submitViaRelay(relayUrl, await signCapture(merchant, account, ruleId, used));
    if (used < hold.remaining)
      await submitViaRelay(relayUrl, await signRelease(merchant, account, ruleId));
  } catch (e) {
    throw new Error(explain(e, account), { cause: e });
  }
}
// #endregion flow
