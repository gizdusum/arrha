# @arrha/sdk

Merchant-side TypeScript SDK for Arrha holds. Built on Stellar. **Testnet only.**

XDR crosses the API as base64 strings (stellar-sdk can load twice in a Next.js bundle).
Amounts are `bigint` in the token's smallest unit (USDC: 7 decimals).

## Quickstart

A merchant server that takes a hold, captures what was used and releases the rest. Every block
below is a region of [`examples/merchant-quickstart.ts`](examples/merchant-quickstart.ts), which
`pnpm --filter @arrha/sdk typecheck` compiles and `test/readme-examples.test.ts` compares with
this page, so CI fails if they drift apart. Testnet only.

### 1. Install

The SDK is not on npm yet. Inside this repository it is the workspace package `@arrha/sdk`:

```bash
pnpm install
```

From another project, add the folder as a dependency (`@stellar/stellar-sdk` 17.5.0 and `zod`
come with it). It ships TypeScript sources (`exports` points at `src/index.ts`), so a bundler that
compiles TypeScript in dependencies must load it (Next.js with `transpilePackages`, Vite,
esbuild). Node's own type stripping does not apply inside `node_modules`.

```bash
pnpm add /path/to/arrha/packages/sdk
```

### 2. Configure with the testnet IDs

The IDs are exported constants for the deployment in [`docs/testnet.md`](../../docs/testnet.md).
They come from your config, never from the payer: a payer who could pick the factory or the
policy could show you a hold that guards nothing.

<!-- example: config -->

```ts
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
```

### 3. Verify before you trust a hold

The payer gives you two things: their wallet address and the hold's rule id. `verifyHold`
checks everything else on chain: the factory runs the real `arrha-factory` wasm and deployed this
wallet, the guard sits on rule 0 and no other kind of rule exists, the hold rule names your
address, this token and the Arrha policy, the hold is active with enough ledgers left, and the
wallet's token balance covers the remaining amounts of all its active holds (yours and any
others), not only this one.

It is **fail-closed**: any read that fails, any value that does not decode, any reads that come
from ledgers too far apart give `ok: false` with a stable `reason` (for example
`NOT_FACTORY_ACCOUNT`, `HOLD_EXPIRES_TOO_SOON`, `HOLD_RELEASED`, `BALANCE_BELOW_HELD`). There is no "probably fine"
answer, because a hold you trust by mistake is money you hand over without a guarantee. Run it
right before you deliver; it is a snapshot, but while the hold is active the guard stops the payer
from changing it.

<!-- example: verify -->

```ts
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
```

### 4. Build and sign capture and release

`buildCapture` and `buildRelease` return the unsigned call (base64 XDR, so it survives a second
copy of stellar-sdk in a bundle). A simulation in recording mode lists the authorizations the call
needs:

<!-- example: simulate -->

```ts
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
```

A capture is a token `transfer` from the payer's wallet to you, authorized by the wallet through
the hold rule, with your key as the rule's `Delegated` signer. `authorizeForRule` fills in both
entries (V1 or Protocol 30 V2 credentials) and refuses to sign anything but exactly the call you
built (`UNEXPECTED_AUTH`):

<!-- example: capture -->

```ts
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
```

A release is a call on the policy that needs only your own signature:

<!-- example: release -->

```ts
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
```

### 5. Submit through the relay, or directly

The relay (`packages/relay`, mounted at `/api/relay` in the web app, so `pnpm demo` serves one
at `http://localhost:3000/api/relay`) pays the fee for allowlisted Arrha calls only and refuses
everything else with a stable `reason`:

<!-- example: relay -->

```ts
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
```

Without a relay, any funded account of yours pays the fee. The enforcing simulation checks your
signatures before anything is sent:

<!-- example: direct -->

```ts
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
```

### 6. Handle errors

Contract errors are numbers per contract, so the policy's `#10` (`BelowHeld`) and the token's
`#10` (insufficient balance) look alike in an error string. `decodeArrhaError` names a code only
when a diagnostic event shows the policy or the wallet raised it, which is why the simulation
above throws a `ChainCallError` with the events. Anything else is `unknown` and should not be
retried blindly.

<!-- example: errors -->

```ts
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
```

### 7. Put together

<!-- example: flow -->

```ts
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
```

## What is in it

| Export                                                                                                                      | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `verifyHold(reader, params)`                                                                                                | The merchant check of [`docs/threat-model.md`](../../docs/threat-model.md): the factory runs the `arrha-factory` wasm (`factoryWasmHash`, default `FACTORY_WASM_HASH`), is pinned to the kit wasm, policy and token, and deployed the account (`factory` defaults to `TESTNET_FACTORY_ID`; take it from your own config, never from the payer); guard on rule 0; no rule besides the guard and Arrha hold rules; the hold rule is exactly `CallContract(token)` / `Delegated(merchant)` / Arrha policy / same expiry; the policy's record is active with more than `minLedgersLeft` (default 120) ledgers left; all reads within `maxLedgerSpread` (default 3) ledgers; the account's `token` balance is at least the sum of `remaining` over all its active holds (`BALANCE_BELOW_HELD` otherwise; expired, released and fully captured holds do not count). The result also reports `balance` and `heldTotal`. Fail-closed: any read or decode failure is `ok: false` with a stable `reason`. |
| `buildHoldRule`, `buildCapture`, `buildRelease`, `buildSpend`, `buildRemoveRule`, `holdInstallParams`, `guardInstallParams` | Unsigned invocations (`contractId`, `functionName`, base64 `args`, base64 `hostFunction`) with the exact encoding the contracts expect, plus which rule and signer must authorize them. Parameters are checked with Zod; bad input throws `ArrhaSdkError("INVALID_PARAMS")`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `authorizeForRule`                                                                                                          | Signs simulated auth entries for a smart account through one context rule with a `Delegated` (G-address) signer, keeping V1 or V2 (Protocol 30) credentials. Signs only the `expected` invocation (from a builder) with no sub-invocations, for at most 720 ledgers (default 60) after `latestLedger`; anything else throws `UNEXPECTED_AUTH`. Passkey signing stays in smart-account-kit.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `decodeArrhaError`, `ChainCallError`, `ARRHA_ERRORS`, `ACCOUNT_ERRORS`                                                      | Finds the Arrha (1–18) or OZ account (3000–3018) error in whatever an RPC call threw, only when a diagnostic event shows the policy or account named in its context raised it. Otherwise `unknown`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `withNextLedgerRetry`                                                                                                       | The same-ledger rule of [`docs/LIMITATIONS.md`](../../docs/LIMITATIONS.md): one attempt is one transaction with one invocation; after the policy's own `InsufficientFunds` or `BelowHeld` it waits for the next ledger, rebuilds and re-signs (`build()` again), and submits once more. `unknown` errors are never retried.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `buildWalletDeploy`, `buildWalletAddress`, `walletAddress`, `walletStatus`                                                  | Wallet creation through `arrha-factory`: `factory.deploy(salt, signers)` (no auth entries) and its read-only address twin. `walletAddress` computes the address locally (network id, factory, `sha256(xdr(salt) \|\| xdr(signers))`). `walletStatus` gives the address and whether the factory has deployed it, and throws `ADDRESS_MISMATCH` when the RPC's `account_address` differs from `walletAddress`; after a failed deploy (a front-run of the same salt and signers) `deployed: true` means the wallet exists with exactly these signers and the guard: treat it as success.                                                                                                                                                                                                                                                                                                                                                                                                           |
| `createRpcReader`, `ChainReader`                                                                                            | Read-only chain access over Stellar RPC; every read returns the ledger it was served at. Any implementation of the interface works.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `TESTNET_FACTORY_ID`, `TESTNET_POLICY_ID`, `TESTNET_USDC_ID`, `FACTORY_WASM_HASH`                                           | The testnet deployment of [`docs/testnet.md`](../../docs/testnet.md).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

## Commands

```bash
pnpm --filter @arrha/sdk test          # unit tests against a fake chain
pnpm --filter @arrha/sdk lint
pnpm --filter @arrha/sdk test:testnet  # opt-in: real hold on testnet, fresh friendbot keys
pnpm --filter @arrha/sdk docs          # API docs (TypeDoc) into packages/sdk/dist/api
```

The testnet test deploys a factory for a fresh test token, makes a wallet through it, approves
a hold through `buildHoldRule` + `authorizeForRule`, verifies it, rejects tampered variants
(other merchant, missing rule, non-kit account, other token, other factory), captures and
releases. It then runs the reviewer's late-guard PoC (a kit account not from the factory, with
an unguarded rule and a guard added later): `verifyHold` says `NOT_FACTORY_ACCOUNT`, and the payer
drains the "held" funds so the merchant's capture fails. It uses the deployed policy of
`docs/testnet.md` unless `ARRHA_POLICY_ID` is set.

## Limits

- `verifyHold` trusts the RPC it reads through: run your own node or use a provider you
  contract with. It checks that the reads agree on the ledger, not that they are true.
- `verifyHold` is a snapshot. While the hold is active the guard stops the payer from changing
  it, so it can only shrink by the merchant's own captures, or end by release or expiry.
- The balance check is a check of the moment: the balance can change after the read. Keeping it
  at or above the held total is the contract's job; the SDK check is defense in depth.
- `decodeArrhaError` attributes codes from diagnostic events. The public RPC's simulation error
  string has none; they come in `sim.events`. Throw `ChainCallError(sim.error, sim.events)`
  (base64) from your simulate step, as `createRpcReader` does. Without events the result is
  `unknown` (or `auth-rejected`), which is never retried.
- `authorizeForRule` covers `Delegated` signers only (merchant servers, tests). Wallet passkeys
  sign through smart-account-kit.
