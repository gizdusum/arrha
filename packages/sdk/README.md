# @arrha/sdk

Merchant-side TypeScript SDK for Arrha holds. Built on Stellar. **Testnet only.**

```ts
import { createRpcReader, verifyHold, TESTNET_POLICY_ID } from "@arrha/sdk";
import { Networks } from "@stellar/stellar-sdk";

const reader = createRpcReader({
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: Networks.TESTNET,
});
const r = await verifyHold(reader, { account, ruleId, merchant, token, policy: TESTNET_POLICY_ID });
if (!r.ok) throw new Error(r.reason); // e.g. "RULE_SIGNERS_MISMATCH"
r.hold.remaining; // bigint, smallest unit
```

XDR crosses the API as base64 strings (stellar-sdk can load twice in a Next.js bundle).
Amounts are `bigint` in the token's smallest unit (USDC: 7 decimals).

## What is in it

| Export                                                                                                   | What it does                                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `verifyHold(reader, params)`                                                                             | The merchant check of [`docs/threat-model.md`](../../docs/threat-model.md): kit account wasm, guard on rule 0 for the token, hold rule is exactly `CallContract(token)` / `Delegated(merchant)` / Arrha policy / same expiry, and the policy's record is active. Fail-closed: any read or decode failure is `ok: false` with a stable `reason`. |
| `buildHoldRule`, `buildCapture`, `buildRelease`, `buildSpend`, `holdInstallParams`, `guardInstallParams` | Unsigned invocations (`contractId`, `functionName`, base64 `args`, base64 `hostFunction`) with the exact encoding the contracts expect, plus which rule and signer must authorize them. Parameters are checked with Zod; bad input throws `ArrhaSdkError("INVALID_PARAMS")`.                                                                    |
| `authorizeForRule`                                                                                       | Signs simulated auth entries for a smart account through one context rule with a `Delegated` (G-address) signer, keeping V1 or V2 (Protocol 30) credentials. Passkey signing stays in smart-account-kit.                                                                                                                                        |
| `decodeArrhaError`, `ARRHA_ERRORS`, `ACCOUNT_ERRORS`                                                     | Finds the Arrha (1–18) or OZ account (3000–3018) error in whatever an RPC call threw.                                                                                                                                                                                                                                                           |
| `withNextLedgerRetry`                                                                                    | The same-ledger rule of [`docs/LIMITATIONS.md`](../../docs/LIMITATIONS.md): retry once in the next ledger after `InsufficientFunds` or `BelowHeld`.                                                                                                                                                                                             |
| `createRpcReader`, `ChainReader`                                                                         | Read-only chain access over Stellar RPC; any implementation of the interface works.                                                                                                                                                                                                                                                             |

## Commands

```bash
pnpm --filter @arrha/sdk test          # unit tests against a fake chain
pnpm --filter @arrha/sdk test:testnet  # opt-in: real hold on testnet, fresh friendbot keys
pnpm --filter @arrha/sdk docs          # API docs (TypeDoc) into packages/sdk/dist/api
```

The testnet test creates a kit account with the guard, approves a hold through
`buildHoldRule` + `authorizeForRule`, verifies it, rejects tampered variants (other merchant,
missing rule, non-kit account, other token), captures and releases. It uses the deployed policy
of `docs/testnet.md` unless `ARRHA_POLICY_ID` is set.

## Limits

- `verifyHold` is a snapshot. While the hold is active the guard stops the payer from changing
  it, so it can only shrink by the merchant's own captures, or end by release or expiry.
- `decodeArrhaError` reads codes from error text. Contract codes are per contract, so a small
  code raised by another contract would also decode as an Arrha error.
- `authorizeForRule` covers `Delegated` signers only (merchant servers, tests). Wallet passkeys
  sign through smart-account-kit.
