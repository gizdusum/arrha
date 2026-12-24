# @arrha/sdk

Merchant-side TypeScript SDK for Arrha holds. Built on Stellar. **Testnet only.**

XDR crosses the API as base64 strings (stellar-sdk can load twice in a Next.js bundle).
Amounts are `bigint` in the token's smallest unit (USDC: 7 decimals).

## Merchant client

`ArrhaMerchant` is the way in for a hotel system or a payment provider. It asks for a hold, checks
the payer's approval, captures, releases and reads status, all by **your own reservation or payment
id**. Your key, your database and the way transactions are sent are passed in; the SDK never sees a
key. The low-level functions it is built on stay public (see [Low-level calls](#low-level-calls)).

**Status:** unit-tested against a chain in memory, and **run once on testnet** on 24 Dec 2026
(`examples/hotel-testnet.ts`, hashes in `docs/testnet.md`): request, accept from the feed, capture,
the same capture again after a lost answer, release, with `createRpcSubmitter`. Not run there: the
relay submitter, a passkey wallet with this client, USDC and a durable store.

Two examples run offline, with the chain and the payer simulated:

```bash
pnpm --filter @arrha/sdk example:hotel     # check-in, two charges, release, with lost answers
pnpm --filter @arrha/sdk example:provider  # three merchants, one store, one event feed
```

The same hotel stay with real transactions on testnet, about a minute, throwaway keys:

```bash
pnpm --filter @arrha/sdk example:hotel:testnet
```

### Install

The SDK is not on npm. Inside this repository it is the workspace package `@arrha/sdk`, used from
its TypeScript sources. For a plain Node project (22.18 or later), build a package:

```bash
pnpm install
pnpm --filter @arrha/sdk pack --pack-destination /tmp  # JavaScript and type declarations
cd /path/to/your-project && npm install /tmp/arrha-sdk-0.1.0.tgz
```

Use `pnpm pack`, not `npm pack`: only pnpm points the package's `exports` at the built files.

### Connect

<!-- example: setup -->

```ts
import { Networks } from "@stellar/stellar-sdk";
import {
  ArrhaMerchant,
  createRelaySubmitter,
  createRpcChain,
  type MerchantSigner,
  type StateStore,
} from "@arrha/sdk";

/** One client per merchant address. Policy, factory and USDC default to the testnet ones. */
export function connectMerchant(
  signer: MerchantSigner, // your KMS or HSM: { address, sign({ payload, preimage }) }
  store: StateStore, // your database: get and compare-and-set
): ArrhaMerchant {
  return new ArrhaMerchant({
    chain: createRpcChain({
      rpcUrl: "https://soroban-testnet.stellar.org", // use an RPC you trust
      networkPassphrase: Networks.TESTNET,
    }),
    signer,
    store,
    // An Arrha relay pays the fee. To pay it yourself: createRpcSubmitter.
    submitter: createRelaySubmitter({ url: "http://localhost:3100/api/relay" }),
    networkPassphrase: Networks.TESTNET, // anything else is refused
  });
}
```

| You pass in | What it must do                                                                                                                                                                                                         |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `signer`    | Return a 64-byte Ed25519 signature of `payload`. `preimage` holds the exact call, so a signing service can check it first.                                                                                              |
| `store`     | `get` and an atomic compare-and-set in **durable** storage that every process of this merchant shares. The `StateStore` docs show the SQL. `createMemoryStore` is for tests only: a restart would forget open captures. |
| `submitter` | Send a signed call. `createRelaySubmitter` uses an Arrha relay; `createRpcSubmitter` pays from your own account, up to a fee limit you set.                                                                             |

### Check-in: ask for a hold

<!-- example: check-in -->

```ts
/** Check-in: ask for the hold. Show `walletQuery` as a QR code on the guest's phone. */
export function checkIn(hotel: ArrhaMerchant, booking: string, checkOut: Date) {
  return hotel.requestHold({
    reference: booking, // your own reservation id
    amount: usdc(200),
    expiresAt: checkOut,
    merchantName: "Hotel Pera",
  });
}
```

Open `https://<wallet>/wallet?<walletQuery>` on the payer's phone. The hosted wallet at arrha.app is
in closed beta and asks for a code. The payer sees your reference and name, so keep personal data
out of them; only a random request id goes on chain.

When the payer has approved, `acceptHold({ account, ruleId })` verifies the hold on chain, checks
that it has the requested amount and length, and ties it to your reference for good. The ids come
from the event feed below. Call `checkHold(reference)` again right before you hand over the goods.

### Check-out: capture and release

<!-- example: check-out -->

```ts
/** Check-out: charge the room and the minibar, then give the rest back. */
export async function checkOut(hotel: ArrhaMerchant, booking: string) {
  await settle(() => hotel.capture(booking, { id: "room", amount: usdc(120) }));
  await settle(() => hotel.capture(booking, { id: "minibar", amount: usdc(20) }));
  return settle(() => hotel.release(booking));
}
```

### Retries: no second capture

<!-- example: retry -->

```ts
/** Repeat a call until it settles. The same ids make that safe: nothing is captured twice. */
async function settle<T>(call: () => Promise<T>, attempts = 5): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await call();
    } catch (e) {
      if (!(e instanceof ArrhaClientError) || !e.retryable || i === attempts) throw e;
      // In production, put the job back in your queue here with a delay.
    }
  }
}
```

- A signed call has a nonce, so the network accepts it at most once, and an expiry ledger. The
  client stores the signed call before it sends it. A retry **with the same id** first reads the
  hold, then sends the same signed call again.
- It signs a new one only after a read past the expiry ledger (about 5 minutes) shows that the old
  one never landed.
- A hold has one open operation at a time. Until it is settled, others get `OPERATION_IN_PROGRESS`.
- The submitter's word is never enough: a result is reported only once the chain shows it.
- A **new id is a new capture**. Derive ids from your own job (`"checkout"`), never from a retry.
- `OUTCOME_UNKNOWN` means the hold changed in a way the client did not cause: the key captured
  elsewhere, or the payer deleted the used-up hold before the retry. Look the capture up in the
  feed, then call `resolveCapture`.

### Follow holds

`createHoldFeed` reads `created`, `captured` and `released` events for any number of merchants, by
page (`read`) or as a loop (`follow`). Store the cursor **after** the events are handled: after a
crash the last batch comes again, and the client's calls tolerate that.

<!-- example: feed -->

```ts
/** Handle everything new, for all merchants. Returns the cursor to store for the next run. */
export async function handleEvents(
  feed: HoldFeed,
  merchants: ReadonlyMap<string, ArrhaMerchant>,
  from: { cursor: string } | { fromLedger: number },
  onEvent: (merchant: string, what: string) => void,
): Promise<string> {
  for (let at = from; ;) {
    const batch = await feed.read(at);
    for (const e of batch.events) {
      if (e.type !== "created") {
        onEvent(e.merchant, `${e.type} ${e.amount}`);
        continue;
      }
      try {
        // An event proves nothing: acceptHold verifies the hold on chain.
        const accepted = await merchants.get(e.merchant)?.acceptHold(e);
        if (accepted) onEvent(e.merchant, `accepted ${accepted.reference}`);
      } catch (err) {
        // Not a hold to trust: say so and go on. An outage is thrown, and the batch comes again.
        if (!(err instanceof ArrhaClientError) || err.retryable) throw err;
        onEvent(e.merchant, `refused ${err.reason ?? err.code}`);
      }
    }
    if (batch.caughtUp) return batch.cursor; // store it only now, after the work is done
    at = { cursor: batch.cursor };
  }
}
```

Expiry has no event: use `status(reference)`. An RPC keeps about 7 days of events, and an older
cursor throws `EVENTS_GAP` instead of skipping. Then check your open references with `status` and
start again from a recent ledger; an approval whose event is gone needs its ids from the payer.

### Errors

Everything the client and the feed throw is an `ArrhaClientError` with a stable `code`, a
`retryable` flag (repeat the same call with the same ids) and a `reason`.

| `retryable: true`       | Meaning                                                                            |
| ----------------------- | ---------------------------------------------------------------------------------- |
| `OUTCOME_PENDING`       | Sent, or maybe sent, and not on chain yet                                          |
| `SUBMISSION_REFUSED`    | The relay or network refused it; `reason` says why. The signed call may still land |
| `OPERATION_IN_PROGRESS` | Another capture or release on this hold is not settled                             |
| `OPERATION_EXPIRED`     | It never landed and moved nothing; the next call signs a new one                   |
| `CHAIN_READ_FAILED`     | The RPC failed, lagged or sent data that does not decode                           |
| `SIGNING_FAILED`        | Your signer failed, or the RPC asked for a signature on another call               |
| `STORE_FAILED`          | Your store failed. Nothing is sent before it is stored                             |

| `retryable: false`                                                                                     | Meaning                                                                               |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| `HOLD_REFUSED`                                                                                         | `verifyHold` said no; `reason` is its code (`HOLD_EXPIRED`, `NOT_FACTORY_ACCOUNT`, …) |
| `HOLD_DIFFERS`                                                                                         | A real hold, but another amount, too short or already used                            |
| `AMOUNT_ABOVE_REMAINING`                                                                               | More than is left on the hold                                                         |
| `OPERATION_CONFLICT`, `OPERATION_SUPERSEDED`                                                           | The id was used with another amount, or gave way to a later operation                 |
| `REFERENCE_UNKNOWN`, `REFERENCE_CONFLICT`, `REQUEST_EXPIRED`, `HOLD_NOT_LINKED`, `HOLD_ALREADY_LINKED` | The reference and its hold do not fit the call                                        |
| `OUTCOME_UNKNOWN`                                                                                      | A person must look: see above                                                         |
| `EVENTS_GAP`                                                                                           | The cursor is older than the RPC's events                                             |
| `NETWORK_NOT_ALLOWED`, `INVALID_PARAMS`, `STORE_CORRUPT`                                               | Setup or programming error                                                            |

### What is not done

- One run on testnet, not audited, not on npm. The public API may still change.
- **Mainnet is refused**: by the client and the feed (config and the RPC's own answer), and by
  `createRpcReader`, `authorizeForRule` and `authorizeAsMerchant` (the public passphrase).
- The merchant must be a `G...` account with a USDC trustline. The client does not check the
  trustline: without one, captures are refused.
- The protection against a second capture needs the store. Two stores for one key, a restored
  backup, or captures made with the key outside the client are not covered.
- After an unclear outcome a hold can wait about 5 minutes (`authLedgers`) before a capture with
  another amount or a release can be signed.
- `capture` needs a passing `verifyHold`. If the issuer claws funds back, it refuses with
  `BALANCE_BELOW_HELD`; use `buildCapture` to take what is there.
- **Frozen USDC is a known gap.** The issuer can freeze an account (Circle's USDC allows it).
  `verifyHold` and the client do not ask the token about that, so a hold on a frozen wallet
  still verifies, and its capture then fails. A frozen merchant cannot be paid either.
- `txHash` is null when a retry found the result on chain. The feed's event has the hash.
- `createRpcSubmitter` sends one transaction at a time per fee account and does not queue.
- No refunds, no webhooks, and one hold per reference.

## Low-level calls

The same flow built by hand: a merchant server that takes a hold, captures what was used and
releases the rest. Every block on this page is a region of a file in `examples/`, which
`pnpm --filter @arrha/sdk typecheck` compiles and `test/readme-examples.test.ts` compares with
this page, so CI fails if they drift apart. The blocks below come from
[`examples/merchant-quickstart.ts`](examples/merchant-quickstart.ts). They have no protection
against a second capture after a timeout: read the hold before you repeat one. Testnet only.

### 1. Install

As [above](#install).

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
at `http://localhost:3100/api/relay`) pays the fee for allowlisted Arrha calls only and refuses
everything else with a stable `reason`. It does not pay for merchants whose address is a contract
(`C…`): their captures and releases get `CONTRACT_SIGNER_NOT_SPONSORED`, so submit those yourself.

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
| `ArrhaMerchant`                                                                                                             | The merchant client above.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `createHoldFeed`                                                                                                            | The event feed above.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `createRpcChain`, `ArrhaChain`                                                                                              | `ChainReader` plus the network's name, recording simulation and events; what the client and the feed read through.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `createRelaySubmitter`, `createRpcSubmitter`, `Submitter`, `SubmissionRefusedError`                                         | Ways to send a signed call, and the interface for your own.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `createMemoryStore`, `StateStore`                                                                                           | The storage interface, and a version for tests.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `ArrhaClientError`, `CLIENT_ERRORS`                                                                                         | The errors above.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `authorizeAsMerchant`                                                                                                       | Signs a call that needs only the merchant's own authorization (a release), and only if it is exactly the `expected` call.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `verifyHold(reader, params)`                                                                                                | The merchant check of [`docs/threat-model.md`](../../docs/threat-model.md): the factory runs the `arrha-factory` wasm (`factoryWasmHash`, default `FACTORY_WASM_HASH`), is pinned to the kit wasm, policy and token, and deployed the account (`factory` defaults to `TESTNET_FACTORY_ID`; take it from your own config, never from the payer); guard on rule 0; no rule besides the guard and Arrha hold rules; the hold rule is exactly `CallContract(token)` / `Delegated(merchant)` / Arrha policy / same expiry; the policy's record is active with more than `minLedgersLeft` (default 120) ledgers left; all reads within `maxLedgerSpread` (default 3) ledgers; the account's `token` balance is at least the sum of `remaining` over all its active holds (`BALANCE_BELOW_HELD` otherwise; expired, released and fully captured holds do not count). The result also reports `balance` and `heldTotal`. Fail-closed: any read or decode failure is `ok: false` with a stable `reason`. |
| `buildHoldRule`, `buildCapture`, `buildRelease`, `buildSpend`, `buildRemoveRule`, `holdInstallParams`, `guardInstallParams` | Unsigned invocations (`contractId`, `functionName`, base64 `args`, base64 `hostFunction`) with the exact encoding the contracts expect, plus which rule and signer must authorize them. Parameters are checked with Zod; bad input throws `ArrhaSdkError("INVALID_PARAMS")`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `authorizeForRule`                                                                                                          | Signs simulated auth entries for a smart account through one context rule with a `Delegated` (G-address) signer, given as a `Keypair` or a `MerchantSigner`, keeping V1 or V2 (Protocol 30) credentials. Signs only the `expected` invocation (from a builder) with no sub-invocations, for at most 720 ledgers (default 60) after `latestLedger`; anything else throws `UNEXPECTED_AUTH`. Passkey signing stays in smart-account-kit.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `decodeArrhaError`, `ChainCallError`, `ARRHA_ERRORS`, `ACCOUNT_ERRORS`                                                      | Finds the Arrha (1–18) or OZ account (3000–3018) error in whatever an RPC call threw, only when a diagnostic event shows the policy or account named in its context raised it. Otherwise `unknown`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `withNextLedgerRetry`                                                                                                       | The same-ledger rule of [`docs/LIMITATIONS.md`](../../docs/LIMITATIONS.md): one attempt is one transaction with one invocation; after the policy's own `InsufficientFunds` or `BelowHeld` it waits for the next ledger, rebuilds and re-signs (`build()` again), and submits once more. `unknown` errors are never retried.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `buildWalletDeploy`, `buildWalletAddress`, `walletAddress`, `walletStatus`                                                  | Wallet creation through `arrha-factory`: `factory.deploy(salt, signers)` (no auth entries) and its read-only address twin. `walletAddress` computes the address locally (network id, factory, `sha256(xdr(salt) \|\| xdr(signers))`). `walletStatus` gives the address and whether the factory has deployed it, and throws `ADDRESS_MISMATCH` when the RPC's `account_address` differs from `walletAddress`; after a failed deploy (a front-run of the same salt and signers) `deployed: true` means the wallet exists with exactly these signers and the guard: treat it as success.                                                                                                                                                                                                                                                                                                                                                                                                           |
| `createRpcReader`, `ChainReader`                                                                                            | Read-only chain access over Stellar RPC; every read returns the ledger it was served at. Any implementation of the interface works.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `TESTNET_FACTORY_ID`, `TESTNET_POLICY_ID`, `TESTNET_USDC_ID`, `FACTORY_WASM_HASH`                                           | The testnet deployment of [`docs/testnet.md`](../../docs/testnet.md).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

## Commands

```bash
pnpm --filter @arrha/sdk test          # unit tests against a fake chain
pnpm --filter @arrha/sdk lint
pnpm --filter @arrha/sdk build         # JavaScript and declarations into packages/sdk/dist/esm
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
- `verifyHold` does not see a freeze: it never asks the token whether the wallet is authorized.
  A hold can pass every check and its capture still fail if the issuer froze the account.
- `decodeArrhaError` attributes codes from diagnostic events. The public RPC's simulation error
  string has none; they come in `sim.events`. Throw `ChainCallError(sim.error, sim.events)`
  (base64) from your simulate step, as `createRpcReader` does. Without events the result is
  `unknown` (or `auth-rejected`), which is never retried.
- `authorizeForRule` covers `Delegated` signers only (merchant servers, tests). Wallet passkeys
  sign through smart-account-kit.
