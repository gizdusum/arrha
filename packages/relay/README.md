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
rebuilds the transaction). Answers `{success: true, data: {hash, status}}` or
`{success: false, error, code}`.

## What the sponsor pays for (everything else is denied)

| Action | Call | Checked without network | Checked on chain |
|---|---|---|---|
| Create wallet | `createContractV2` | kit account wasm hash; deployer = kit shared deployer; exactly one `External` passkey signer on the WebAuthn verifier; policies = exactly `{ArrhaPolicy: Guard{token: USDC}}`; one deployer auth entry matching the deployment | — |
| Approve hold | `account.add_context_rule` | `CallContract(USDC)`; expiry set and ≤ 31 days; one `Delegated(merchant)` signer; policies = exactly `{ArrhaPolicy: Hold{amount > 0, merchant = signer, token = USDC}}` | account runs the kit wasm and `policy.guarded_token(account) == USDC` |
| Merchant capture | `USDC.transfer(account, merchant, amount)` | from is a C-address; amount > 0; the account's auth payload names one rule and one `Delegated` signer equal to the recipient | `policy.get_hold(account, rule)` exists, is USDC, merchant matches |
| Payer spend | `account.execute(USDC, "transfer", [account, to, amount])` | target USDC, function `transfer`, from = account, amount > 0 | Arrha wallet |
| Void | `policy.release(account, rule_id)` | merchant auth entry present | hold exists, merchant is a signer |
| Clean up | `account.remove_context_rule(id)` | — | Arrha wallet |

Auth entries, for every action: address credentials only (V1 or Protocol 30 V2; never
source-account auth), never for the sponsor, signature expiry in `(latest, latest + 1000]`
(the kit signs for latest + 720), at most 4 entries, and each entry authorizes exactly the call
(or is a signer's `__check_auth` entry for the wallet).

Then: per-IP and per-wallet rate limits (in memory behind `RateLimitStore`), rebuild with the
sponsor as source, simulate in **enforce** auth mode, refuse if the fee is over the ceiling
(default 0.1 XLM), refuse if the assembled transaction differs from what was checked, sign, submit,
poll. Submissions are serialized so the sponsor's sequence number never races.

## Faucet

`POST {address: C…}`: verifies the address is an Arrha wallet (kit wasm + USDC guard), gives it
`ARRHA_FAUCET_AMOUNT` (default 50) testnet USDC once per wallet, with per-IP and global daily limits.
No browser needed: when the sponsor runs low it buys Circle testnet USDC with friendbot XLM through
a `pathPaymentStrictReceive` on the testnet DEX (`sendMax` capped), then sends it with a SAC
`transfer` (a C-address cannot receive a classic payment).

## Config

From process env, falling back to `~/.arrha/testnet.env` (outside the repo, chmod 600). Required:
`ARRHA_SPONSOR_SECRET`, `ARRHA_POLICY_ID`. Optional overrides are listed in `/.env.example`.
Missing or malformed config → the handlers answer 503 (fail closed). A non-testnet passphrase is
rejected.

```bash
pnpm --filter @arrha/relay sponsor:init   # fresh friendbot-funded sponsor → ~/.arrha/testnet.env
pnpm --filter @arrha/relay test           # unit tests (no network)
pnpm --filter @arrha/relay test:testnet   # opt-in, hits testnet
```
