# @arrha/sdk

Merchant-side TypeScript SDK for Arrha holds. Built on Stellar. **Testnet only.**

```ts
import { createRpcReader, verifyHold, TESTNET_FACTORY_ID, TESTNET_POLICY_ID } from "@arrha/sdk";
import { Networks } from "@stellar/stellar-sdk";

const reader = createRpcReader({
  rpcUrl: "https://soroban-testnet.stellar.org", // use an RPC you trust
  networkPassphrase: Networks.TESTNET,
});
const r = await verifyHold(reader, {
  account,
  ruleId,
  merchant,
  token,
  policy: TESTNET_POLICY_ID,
  factory: TESTNET_FACTORY_ID, // from your own config, never from the payer
});
if (!r.ok) throw new Error(r.reason); // e.g. "NOT_FACTORY_ACCOUNT", "HOLD_EXPIRES_TOO_SOON"
r.hold.remaining; // bigint, smallest unit
```

XDR crosses the API as base64 strings (stellar-sdk can load twice in a Next.js bundle).
Amounts are `bigint` in the token's smallest unit (USDC: 7 decimals).

## What is in it

| Export                                                                                                                      | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `verifyHold(reader, params)`                                                                                                | The merchant check of [`docs/threat-model.md`](../../docs/threat-model.md): the factory runs the `arrha-factory` wasm (`factoryWasmHash`, default `FACTORY_WASM_HASH`), is pinned to the kit wasm, policy and token, and deployed the account (`factory` defaults to `TESTNET_FACTORY_ID`; take it from your own config, never from the payer); guard on rule 0; no rule besides the guard and Arrha hold rules; the hold rule is exactly `CallContract(token)` / `Delegated(merchant)` / Arrha policy / same expiry; the policy's record is active with more than `minLedgersLeft` (default 120) ledgers left; all reads within `maxLedgerSpread` (default 3) ledgers. Fail-closed: any read or decode failure is `ok: false` with a stable `reason`. |
| `buildHoldRule`, `buildCapture`, `buildRelease`, `buildSpend`, `buildRemoveRule`, `holdInstallParams`, `guardInstallParams` | Unsigned invocations (`contractId`, `functionName`, base64 `args`, base64 `hostFunction`) with the exact encoding the contracts expect, plus which rule and signer must authorize them. Parameters are checked with Zod; bad input throws `ArrhaSdkError("INVALID_PARAMS")`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `authorizeForRule`                                                                                                          | Signs simulated auth entries for a smart account through one context rule with a `Delegated` (G-address) signer, keeping V1 or V2 (Protocol 30) credentials. Signs only the `expected` invocation (from a builder) with no sub-invocations, for at most 720 ledgers (default 60) after `latestLedger`; anything else throws `UNEXPECTED_AUTH`. Passkey signing stays in smart-account-kit.                                                                                                                                                                                                                                                                                                                                                             |
| `decodeArrhaError`, `ChainCallError`, `ARRHA_ERRORS`, `ACCOUNT_ERRORS`                                                      | Finds the Arrha (1–18) or OZ account (3000–3018) error in whatever an RPC call threw, only when a diagnostic event shows the policy or account named in its context raised it. Otherwise `unknown`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `withNextLedgerRetry`                                                                                                       | The same-ledger rule of [`docs/LIMITATIONS.md`](../../docs/LIMITATIONS.md): one attempt is one transaction with one invocation; after the policy's own `InsufficientFunds` or `BelowHeld` it waits for the next ledger, rebuilds and re-signs (`build()` again), and submits once more. `unknown` errors are never retried.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `buildWalletDeploy`, `buildWalletAddress`, `walletStatus`                                                                   | Wallet creation through `arrha-factory`: `factory.deploy(salt, signers)` (no auth entries) and its read-only address twin. `walletStatus` gives the address and whether the factory has deployed it; after a failed deploy (a front-run of the same salt and signers) `deployed: true` means the wallet exists with exactly these signers and the guard: treat it as success.                                                                                                                                                                                                                                                                                                                                                                          |
| `createRpcReader`, `ChainReader`                                                                                            | Read-only chain access over Stellar RPC; every read returns the ledger it was served at. Any implementation of the interface works.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `TESTNET_FACTORY_ID`, `TESTNET_POLICY_ID`, `TESTNET_USDC_ID`, `FACTORY_WASM_HASH`                                           | The testnet deployment of [`docs/testnet.md`](../../docs/testnet.md).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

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
- `decodeArrhaError` attributes codes from diagnostic events. The public RPC's simulation error
  string has none; they come in `sim.events`. Throw `ChainCallError(sim.error, sim.events)`
  (base64) from your simulate step, as `createRpcReader` does. Without events the result is
  `unknown` (or `auth-rejected`), which is never retried.
- `authorizeForRule` covers `Delegated` signers only (merchant servers, tests). Wallet passkeys
  sign through smart-account-kit.
