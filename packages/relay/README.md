# @arrha/relay

Testnet fee sponsor and test-USDC faucet for Arrha wallets. Built on Stellar. **Testnet only.**

A pure allowlist core plus two framework-agnostic handlers (Web `Request` → `Response`):

```ts
import { handleRelay, handleFaucet } from "@arrha/relay";
export const POST = (req: Request) => handleRelay(req); // e.g. app/api/relay/route.ts
```

`handleRelay` speaks smart-account-kit 0.11.1's `RelayerClient` protocol, so the web app can set
`relayerUrl` to it: `POST {func, auth[]}` (base64 `HostFunction` + auth entries, preferred) or
`POST {xdr}` (a transaction envelope; only its single `invokeHostFunction` is used, the sponsor
rebuilds the transaction). Answers `{success: true, data: {hash, status, action, account, feeStroops}}`
or `{success: false, error, code, reason}`:

- `reason` is stable and specific (`POLICY_COUNT`, `RULE_EXPIRY_RANGE`, `FEE_OVER_CEILING`, …). The
  full catalogue, each with its user message, is `DENY_REASONS` in [`src/errors.ts`](src/errors.ts);
  in code it is the `DenyReason` union.
- `code` is the kit's category (`UNAUTHORIZED`, `INVALID_AUTH`, `RATE_LIMITED`, …), which also picks
  the HTTP status (400 / 403 / 422 / 429 / 502 / 503).
- `error` is a short message for people; never parse it.

## What the sponsor pays for (everything else is denied)

| Action           | Call                                                       | Checked without network                                                                                                                                                                                                        | Checked on chain                                                      |
| ---------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| Create wallet    | `createContractV2`                                         | kit account wasm hash; deployer = kit shared deployer; exactly one `External` passkey signer on the WebAuthn verifier; policies = exactly `{ArrhaPolicy: Guard{token: USDC}}`; one deployer auth entry matching the deployment | —                                                                     |
| Approve hold     | `account.add_context_rule`                                 | `CallContract(USDC)`; expiry set and ≤ 31 days; one `Delegated(merchant)` signer; policies = exactly `{ArrhaPolicy: Hold{amount > 0, merchant = signer, token = USDC}}`                                                        | account runs the kit wasm and `policy.guarded_token(account) == USDC` |
| Merchant capture | `USDC.transfer(account, merchant, amount)`                 | from is a C-address; amount > 0; the account's auth payload names one rule and one `Delegated` signer equal to the recipient                                                                                                   | `policy.get_hold(account, rule)` exists, is USDC, merchant matches    |
| Payer spend      | `account.execute(USDC, "transfer", [account, to, amount])` | target USDC, function `transfer`, from = account, amount > 0                                                                                                                                                                   | Arrha wallet                                                          |
| Void             | `policy.release(account, rule_id)`                         | merchant auth entry present                                                                                                                                                                                                    | hold exists, merchant is a signer                                     |
| Clean up         | `account.remove_context_rule(id)`                          | —                                                                                                                                                                                                                              | Arrha wallet                                                          |

Auth entries, for every action: address credentials only (V1 or Protocol 30 V2; never
source-account auth), never for the sponsor, signature expiry in `(latest, latest + 1000]`
(the kit signs for latest + 720), at most 4 entries, and each entry authorizes exactly the call
(or is a signer's `__check_auth` entry for the wallet).

Then: per-IP and per-wallet rate limits (in memory behind `RateLimitStore`), rebuild with the
sponsor as source, simulate in **enforce** auth mode, refuse if the fee is over the ceiling
(default 0.25 XLM), refuse if the assembled transaction differs from what was checked, sign, submit,
poll. Submissions are serialized so the sponsor's sequence number never races.

## Faucet

`POST {address: C…}`: verifies the address is an Arrha wallet (kit wasm + USDC guard), gives it
`ARRHA_FAUCET_AMOUNT` (default 50) testnet USDC once per wallet, with per-IP and global daily limits.
No browser needed: when the sponsor runs low it buys Circle testnet USDC with friendbot XLM through
a `pathPaymentStrictReceive` on the testnet DEX (`sendMax` capped), then sends it with a SAC
`transfer` (a C-address cannot receive a classic payment).

## How it fails closed

- **Every input is parsed before use.** HTTP bodies with Zod `strictObject`s (unknown keys refused,
  256 KiB cap), env with a Zod schema, XDR by explicit decoding in [`src/xdr.ts`](src/xdr.ts),
  contract return values (`get_hold`, `guarded_token`) by `scValToNative` and a Zod schema
  ([`src/chain.ts`](src/chain.ts)). A shape the relay does not recognise is a refusal.
- **Unknown means deny.** Every `switch` over an XDR union is exhaustive; host functions,
  credential types, contracts and function names not in the table above end in a named reason.
  Only G and C addresses may appear in auth entries.
- **Refusals are values, not exceptions.** The core returns `Allowed | Denied`; only start-up
  config throws (`RelayConfigError`, code `CONFIG_INVALID`), and the handlers then answer every
  request with `NOT_CONFIGURED`. Unexpected exceptions become `INTERNAL` without detail.
- **What was checked is what gets signed.** After simulation the relay compares the assembled
  host function and auth entries byte for byte with the ones it checked (`ASSEMBLY_MISMATCH`).

## Invariants and the tests that prove them

| Invariant                                                                    | Tests                                                                                                                                                      |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every deny reason is reachable and tested                                    | `test/deny-matrix.test.ts` (one case per `DenyReason`, enforced at compile time with `satisfies Record<DenyReason, Case>`; "covers the whole catalogue")   |
| Only the six Arrha actions are sponsored                                     | `allowlist.test.ts` "allow paths" (a)–(f), "calls: more deny variants"; matrix `HOST_FUNCTION_NOT_SPONSORED`, `CONTRACT_UNKNOWN`, `FUNCTION_NOT_SPONSORED` |
| A wallet is sponsored only with exactly the Arrha USDC guard                 | matrix `POLICY_COUNT`, `POLICY_NOT_ARRHA`, `GUARD_TOKEN`, `WALLET_*`; testnet "refuses a signed deployment tampered to add a policy"                       |
| A hold rule installs only the Arrha `Hold` policy, ≤ 31 days, for its signer | matrix `RULE_*`, `HOLD_*`; allowlist "hold rule: more deny variants"                                                                                       |
| A capture is by the hold's own merchant on a real Arrha hold                 | matrix `CAPTURE_SIGNATURE`, `CAPTURE_SIGNER_NOT_RECIPIENT`, `HOLD_NOT_FOUND`, `HOLD_WRONG_MERCHANT`; sponsor "capture and release when the hold belongs…"  |
| The sponsor never authorizes anything itself                                 | matrix `AUTH_SOURCE_ACCOUNT`, `AUTH_FOR_SPONSOR`; sponsor "sponsor is source and only signer…"                                                             |
| Auth entries cannot outlive the cap                                          | matrix `AUTH_EXPIRED`, `AUTH_TOO_LONG`; allowlist "auth expiry checked on every entry"; sponsor "auth expiry is judged against the live ledger"            |
| Fees stay under the ceiling                                                  | matrix `FEE_OVER_CEILING`; sponsor "resource + inclusion fee over the ceiling", "a configured lower ceiling is honoured"                                   |
| The signed call is the checked call                                          | matrix `ASSEMBLY_MISMATCH`; sponsor "the signed envelope round-trips through XDR"                                                                          |
| Rate limits count all-or-none and fail closed                                | rate limit store "hitAll counts all limits or none", "fails closed when the key table is full"; sponsor "a refused rate limit does not consume…"           |
| Refused or failed requests never reach the network or use up allowance       | sponsor "non-allowlisted calls never reach simulation…"; faucet "refuses unverified wallets…", "a failed drip uses up no allowance"                        |
| Misconfiguration refuses everything; secrets are never echoed                | config "is fail-closed…", "never echoes a bad sponsor secret"; matrix `NOT_CONFIGURED`                                                                     |

## Testnet evidence (opt-in test, production `arrha-policy` `CBSNMFRG…OC3Z`, 17 Dec 2026)

- Sponsored wallet deployment: wallet `CDT3VPUOUXRM7LA7TE4AVT4GP5TTLR5NXMSGGLPJH4S44M22HDJZWNCC`,
  tx `9548569d59f8ed38216bb1166e42958ef712193324386e0378649be9c7fd8d18`, fee 1,433,434 stroops
  (the measurement behind the 0.25 XLM default ceiling).
- Same deployment tampered to add a second policy: refused with `POLICY_COUNT`.
- Faucet drip to that wallet after on-chain verification (kit wasm + `guarded_token == USDC`):
  tx `11a71a3c3234d3be4487dc4968d5a94f26cb7916f51bcf849e23275e18e8e9d3`; a second drip is refused
  with `FAUCET_ALREADY_GIVEN`.
- DEX refill (XLM → Circle testnet USDC, earlier run):
  tx `1b57a11d17f661ffc0d8a587cbfd4aef52f7bffa979bb766836734ea8b8262fd`.

## Config

From process env, falling back to `~/.arrha/testnet.env` (outside the repo, chmod 600). Required:
`ARRHA_SPONSOR_SECRET`, `ARRHA_POLICY_ID`. Optional overrides are listed in `/.env.example`.
Missing or malformed config → the handlers answer 503 (fail closed). A non-testnet passphrase is
rejected.

```bash
pnpm --filter @arrha/relay sponsor:init   # fresh friendbot-funded sponsor → ~/.arrha/testnet.env
pnpm --filter @arrha/relay test           # unit tests (no network)
pnpm --filter @arrha/relay test:testnet   # opt-in, hits testnet (defaults to the production policy)
```
