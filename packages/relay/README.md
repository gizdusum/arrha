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
rebuilds the transaction). Answers `{success: true, data: {hash, status, action, account, feeStroops, registered?}}`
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
| Clean up         | `account.remove_context_rule(id)`                          | id ≠ 0 (the default rule carries the guard)                                                                                                                                                                                    | Arrha wallet                                                          |

Auth entries, for every action: address credentials only (V1 or Protocol 30 V2; never
source-account auth), never for the sponsor, signature expiry in `(latest + 5, latest + 1000]`
(the kit signs for latest + 720; the 5-ledger margin keeps a call from expiring between
simulation and inclusion, which would cost the fee for nothing), at most 4 entries, and each entry authorizes exactly the call
(or is a signer's `__check_auth` entry for the wallet).

Then:

1. **Failure window.** A client with 30 rejected requests in the last minute
   (`RATE_LIMIT_FAILURES`) is refused here, before any lookup.
2. **Limits**, all-or-none, global ones first so a flood of fresh IPs or wallets is stopped
   before it creates per-client keys: sponsored calls per hour (default 120), wallet
   deployments per hour (20), per IP per hour (60), per wallet per hour (30).
3. **On-chain checks** (last column above).
4. **Submit** in the sponsor lane: rebuild with the sponsor as source, simulate in **enforce**
   auth mode, refuse a fee over the action's per-transaction ceiling, refuse if the
   assembled transaction differs from what was checked, charge the daily fee budget (default
   50 XLM), sign, submit, poll.

**Only a submitted transaction uses up quota.** Any refusal after step 2 (not an Arrha
wallet, simulation error, fee over the ceiling, assembly mismatch, rejected submission) gives
every slot back (each hit carries a receipt for the window it was counted in, and a counter
given back to zero is deleted) and counts once in the client's one-minute failure window
instead. Refusals that are our doing (network down, budget used up) give slots back without
counting against the client. A wallet deployment is recorded as the relay's own
(`registered: true`) only once it is confirmed on chain.

The lane serializes submissions and remembers the sequence number of the last transaction it
sent: RPC reports the sponsor's sequence only after inclusion, so the next transaction is
built on top of the one still in flight rather than on the stale number (and trusts the network
again after a rejection or once the in-flight one's time bound passes).

**Client IP.** Clients can forge `X-Forwarded-For`, so it is read only when
`ARRHA_TRUSTED_PROXY_HOPS` says how many of our own proxies sit in front (the client is that
many entries from the right). With the default 0 every client shares one IP bucket. Refusal
details (simulation errors, exception names) go to the server log (`HandlerOptions.log`,
default `console.warn`), never to the client.

## Faucet

`POST {address: C…}`: checks the address is a wallet **this relay deployed** (a local lookup),
then that it is an Arrha wallet on chain (kit wasm + USDC guard), then gives it
`ARRHA_FAUCET_AMOUNT` (default 50) testnet USDC once per wallet, within 5 a day per IP and a
daily total (100 drips). Refused addresses count only in the client's one-minute failure window
(30), never in the daily limits.

No browser needed: when the sponsor runs low it buys Circle testnet USDC with friendbot XLM on
the testnet DEX in batches of up to `ARRHA_FAUCET_REFILL_DRIPS` (4) drips, shrunk so the batch
fits what is left of the daily XLM budget (default 250 XLM) even at the price cap; the config is
refused if the budget cannot buy one drip at the cap. It quotes the order book first (Horizon
strict-receive paths, direct only), refuses above `ARRHA_FAUCET_MAX_XLM_PER_USDC` (default 2;
the book quoted ~0.44 on 17 Dec), and sets `sendMax` to the quote + 1 % (never above the cap).
The budget is charged `sendMax`, and given back only if the network never accepted the
transaction (a refill whose confirmation timed out may still land). Then it sends the USDC with
a SAC `transfer` (a C-address cannot receive a classic payment). A drip that fails on our side
gives every allowance back.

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

| Invariant                                                                         | Tests                                                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every deny reason is reachable and tested                                         | `test/deny-matrix.test.ts` (one case per `DenyReason`, enforced at compile time with `satisfies Record<DenyReason, Case>`; "covers the whole catalogue")                                                                                                                    |
| Only the six Arrha actions are sponsored                                          | `allowlist.test.ts` "allow paths" (a)–(f), "calls: more deny variants"; matrix `HOST_FUNCTION_NOT_SPONSORED`, `CONTRACT_UNKNOWN`, `FUNCTION_NOT_SPONSORED`                                                                                                                  |
| A wallet is sponsored only with exactly the Arrha USDC guard                      | matrix `POLICY_COUNT`, `POLICY_NOT_ARRHA`, `GUARD_TOKEN`, `WALLET_*`; testnet "refuses a signed deployment tampered to add a policy"                                                                                                                                        |
| The guard rule can never be removed through the relay                             | matrix `RULE_PROTECTED`; allowlist "removing the default rule"                                                                                                                                                                                                              |
| A hold rule installs only the Arrha `Hold` policy, ≤ 31 days, for its signer      | matrix `RULE_*`, `HOLD_*`; allowlist "hold rule: more deny variants"                                                                                                                                                                                                        |
| A capture is by the hold's own merchant on a real Arrha hold                      | matrix `CAPTURE_SIGNATURE`, `CAPTURE_SIGNER_NOT_RECIPIENT`, `HOLD_NOT_FOUND`, `HOLD_WRONG_MERCHANT`; sponsor "capture and release when the hold belongs…"                                                                                                                   |
| The sponsor never authorizes anything itself, in any address form                 | matrix `AUTH_SOURCE_ACCOUNT`, `AUTH_FOR_SPONSOR`; allowlist "the sponsor in muxed (M…) form is refused"; sponsor "sponsor is source and only signer…"                                                                                                                       |
| Auth entries live long enough to land and no longer than the cap                  | matrix `AUTH_EXPIRED`, `AUTH_EXPIRES_TOO_SOON`, `AUTH_TOO_LONG`; allowlist "auth expiring just past the minimum margin is allowed", "auth expiry checked on every entry"                                                                                                    |
| Fees stay under each action's ceiling and the daily budget                        | matrix `FEE_OVER_CEILING`, `FEE_BUDGET_EXHAUSTED`; sponsor "charges the sponsor's daily fee budget…", "a configured lower ceiling is honoured"; sponsor "each action has its own fee ceiling…", "default ceilings: hold approval at 0.39 XLM passes, at 0.6 XLM is refused" |
| The signed call is the checked call                                               | matrix `ASSEMBLY_MISMATCH`; sponsor "the signed envelope round-trips through XDR"                                                                                                                                                                                           |
| Concurrent submissions never reuse a sequence number                              | sponsor "back-to-back submissions chain sequence numbers while earlier ones are still in flight", "after a rejected submission the lane trusts the network again" (the fake rejects stale sequences like stellar-core)                                                      |
| A forged `X-Forwarded-For` cannot dodge per-IP limits                             | handlers "a spoofed X-Forwarded-For does not dodge the per-IP limit" (no proxy, one proxy), "trusts only the X-Forwarded-For entries our own proxies appended"                                                                                                              |
| Global caps bound new keys, so a flood cannot lock out real users                 | matrix `RATE_LIMIT_GLOBAL`, `RATE_LIMIT_WALLET_CREATION`; sponsor "a flood of fresh wallets is stopped by the global limit before it creates keys", "refused wallets give back global slots…"; store "keeps serving existing keys when the table is full"                   |
| The faucet pays a bounded price from a bounded budget, only to relay-made wallets | matrix `FAUCET_PRICE_TOO_HIGH`, `FAUCET_XLM_BUDGET`, `FAUCET_WALLET_NOT_SPONSORED`; faucet "sendMax never exceeds the price cap…", "refills count against the daily XLM budget", "refuses unverified wallets without sending, but counts the IP attempt"                    |
| Failed requests use up no allowance                                               | faucet "a failed drip uses up no allowance"; sponsor "a refused rate limit does not consume…"                                                                                                                                                                               |
| Bodies are capped while streaming; details stay server-side                       | handlers "stops reading a body without Content-Length…", "logs refusal details on the server and never sends them to the client"                                                                                                                                            |
| Misconfiguration refuses everything; secrets are never echoed                     | config "is fail-closed…", "never echoes a bad sponsor secret"; matrix `NOT_CONFIGURED`                                                                                                                                                                                      |

## Testnet evidence (opt-in test, 17 Dec 2026)

Current `arrha-policy` `CAT7WEREW…BKHV`:

- Sponsored wallet deployment: wallet `CB45SHNCM4YEZHTTX2NTVGOJUZQ6CGBSZCOCIIQ5IADXMR4Y5V7LJEU3`,
  tx `1e1ae577a835b8ef403e864893e511a52986b15236c1f8ee3c8f9b932cd7f4b2`.
- Same deployment tampered to add a second policy: refused with `POLICY_COUNT`.
- Quoted DEX refill (XLM → Circle testnet USDC, under the price cap):
  tx `4f00e79f2b85bff786956b0375e91e98b760b9f6795baf063c987cb21b1fbc8c`.
- Faucet drip after on-chain verification: tx
  `3b3b4d4bdc07b19c5bdeb2e37c392f93dc5e4c5292dea7a566148092a1ad202a`; a second drip is refused with
  `FAUCET_ALREADY_GIVEN`.

After the DoS fixes (same policy): wallet `CDENIKXO6V37M4CHVJGRLVNEHWUWJAR66H6WCHRQJWFCTQFFLUSPLIOT`,
deploy tx `8cea4c83166c5540260db0f2ed6f43b92c04cfeabcecd98684aad304190dd8b4` (recorded only after
confirmation), drip tx `816b9301dfc4cca39e0ceff59d05fc2d9fdad60bde5454c36c63d1b7ad51272f`.

Earlier `arrha-policy` `CDAH5MCI…ROAN` (same behaviour, superseded): wallet
`CDNRD2YRNYO5BCV6EXSEDLYCUWRIPCXAIQLXU7GYXGUAKM7WBNOJRK2V`, deploy tx
`57ef6459c63080e919becdf1475bfd3a3d0741084f7016d24e0f97df270388ee`, drip tx
`46ddf20c46ebf8c498c59ff9ecad34b9eac9ba81fe6640ed1d6810eebfc02e59`.

Fee ceilings per action (defaults, each ~25 % over its measurement):

| Action                                                 | Ceiling   | Measured                                                              | Env                                       |
| ------------------------------------------------------ | --------- | --------------------------------------------------------------------- | ----------------------------------------- |
| Hold approval (`add_context_rule`)                     | 0.5 XLM   | 0.393 XLM offered, 0.342 charged (web app run)                        | `ARRHA_FEE_CEILING_ADD_HOLD_STROOPS`      |
| Wallet deployment                                      | 0.185 XLM | 1,433,434 and 1,460,364 stroops (tx `9548569d…8d18`, `c6612ee9…d14b`) | `ARRHA_FEE_CEILING_CREATE_WALLET_STROOPS` |
| Capture, spend, release, rule removal, faucet transfer | 0.25 XLM  | not yet measured through the relay                                    | `ARRHA_FEE_CEILING_STROOPS`               |

## Config

From process env, falling back to `~/.arrha/testnet.env` (outside the repo, chmod 600). Required:
`ARRHA_SPONSOR_SECRET`, `ARRHA_POLICY_ID`. Optional overrides are listed in `/.env.example`.
Missing or malformed config → the handlers answer 503 (fail closed). A non-testnet passphrase is
rejected.

```bash
pnpm --filter @arrha/relay sponsor:init   # fresh friendbot-funded sponsor → ~/.arrha/testnet.env
pnpm --filter @arrha/relay test           # unit tests (no network)
pnpm --filter @arrha/relay test:testnet   # opt-in, hits testnet (defaults to the current policy)
```
