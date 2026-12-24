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
rebuilds the transaction). Answers `{success: true, data: {hash, status, action, account, feeStroops, registered?}}`,
or, for a wallet deployment answered without a new transaction:

- `{success: true, data: {status: "EXISTS", action, account, registered}}`: the factory already
  vouches for a wallet at the derived address (same salt and signers). If the relay had sent
  that deployment itself (its confirmation was missed), the wallet is recorded now.
- `{success: true, data: {status: "IN_FLIGHT", action, account, hash}}`: the relay already
  submitted this deployment and it may still land (until its 60 s time bound); `hash` is that
  transaction (null while it is being submitted).

Both still count against the client's per-IP limit (only the shared slots are given back), so
repeats cannot turn into unlimited chain lookups. Otherwise `{success: false, error, code, reason}`:

- `reason` is stable and specific (`POLICY_COUNT`, `RULE_EXPIRY_RANGE`, `FEE_OVER_CEILING`, …). The
  full catalogue, each with its user message, is `DENY_REASONS` in [`src/errors.ts`](src/errors.ts);
  in code it is the `DenyReason` union.
- `code` is the kit's category (`UNAUTHORIZED`, `INVALID_AUTH`, `RATE_LIMITED`, …), which also picks
  the HTTP status (400 / 403 / 422 / 429 / 502 / 503).
- `error` is a short message for people; never parse it.

## What the sponsor pays for (everything else is denied)

| Action           | Call                                                       | Checked without network                                                                                                                                                                                                                                                                                                                                             | Checked on chain                                                                                                                                                                                                                                      |
| ---------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Create wallet    | `factory.deploy(salt, signers)` on `ARRHA_FACTORY_ID`      | salt is 32 bytes; exactly one `External` passkey signer on the WebAuthn verifier whose key data is a 65-byte uncompressed P-256 key (`0x04…`) plus a 1–1023 byte credential id; no auth entries (the factory pins the kit wasm, the Arrha policy and the USDC guard). Any `createContractV2` (e.g. the kit's shared deployer) is refused: `WALLET_NOT_FROM_FACTORY` | the factory runs the `arrha-factory` wasm and its `config()` pins the relay's kit wasm, policy and USDC (`FACTORY_UNTRUSTED` otherwise; checked once per process); a wallet the factory already vouches for at that address is answered with `EXISTS` |
| Approve hold     | `account.add_context_rule`                                 | `CallContract(USDC)`; expiry set and ≤ 31 days; one `Delegated(merchant)` signer; policies = exactly `{ArrhaPolicy: Hold{amount > 0, merchant = signer, token = USDC}}`                                                                                                                                                                                             | account runs the kit wasm and `factory.is_arrha_account(account)` (factory wasm checked)                                                                                                                                                              |
| Merchant capture | `USDC.transfer(account, merchant, amount)`                 | from is a C-address; amount > 0; the account's auth payload names one rule and one `Delegated` signer equal to the recipient                                                                                                                                                                                                                                        | Arrha wallet (kit wasm + `factory.is_arrha_account`), then `policy.get_hold(account, rule)` on the pinned policy exists, is USDC, merchant matches                                                                                                    |
| Payer spend      | `account.execute(USDC, "transfer", [account, to, amount])` | target USDC, function `transfer`, from = account, amount > 0                                                                                                                                                                                                                                                                                                        | Arrha wallet                                                                                                                                                                                                                                          |
| Void             | `policy.release(account, rule_id)`                         | merchant auth entry present                                                                                                                                                                                                                                                                                                                                         | Arrha wallet, then the hold exists on the pinned policy and its merchant is a signer                                                                                                                                                                  |
| Clean up         | `account.remove_context_rule(id)`                          | id ≠ 0 (the default rule carries the guard); the rule is a closed hold's                                                                                                                                                                                                                                                                                            | Arrha wallet; `policy.get_hold(account, id)` in USDC is captured, released or expired                                                                                                                                                                 |

Auth entries, for every action: address credentials only (V1 or Protocol 30 V2; never
source-account auth), never for the sponsor, signature expiry in `(latest + 5, latest + 1000]`
(the kit signs for latest + 720; the 5-ledger margin keeps a call from expiring between
simulation and inclusion, which would cost the fee for nothing), at most 4 entries, and each entry authorizes exactly the call
(or is a signer's `__check_auth` entry for the wallet).

**Contract merchants are not sponsored.** A call that needs the signature of a contract other than
the wallet (a `C…` merchant's capture or release, a contract as co-signer) is refused with
`CONTRACT_SIGNER_NOT_SPONSORED`: that contract's `__check_auth` is code we do not know, and it could
spend the sponsor's XLM up to the fee ceiling on every call. `ARRHA_RELAY_CONTRACT_SIGNERS=on`
allows them (default `off`). Such a merchant can always pay its own fee.

Then:

1. **Failure window.** A client with 30 rejected requests in the last minute
   (`RATE_LIMIT_FAILURES`) is refused first of all, before any lookup. For the others one read of
   the latest ledger serves every request of the same second.
2. **Limits**, all-or-none, global ones first so a flood of fresh IPs or wallets is stopped
   before it creates per-client keys: sponsored calls per hour (default 120), wallet
   deployments per hour (20), per IP per hour (60), per wallet per hour (30).
3. **On-chain checks** (last column above).
4. **Submit** in the sponsor lane: rebuild with the sponsor as source, simulate in **enforce**
   auth mode, refuse a fee over the action's per-transaction ceiling, refuse if the
   assembled transaction differs from what was checked, charge the daily fee budget (default
   50 XLM), sign, submit, poll. The hash is known before the send, so when the network's answer
   to it is lost the relay looks that hash up and answers `PENDING` if it still cannot tell.

**Only a submitted transaction uses up quota.** Any refusal after step 2 (not an Arrha
wallet, simulation error, fee over the ceiling, assembly mismatch, rejected submission) gives
every slot back (each hit carries a receipt for the window it was counted in, and a counter
given back to zero is deleted) and counts once in the client's one-minute failure window
instead. Refusals that are our doing (network down, budget used up) give slots back without
counting against the client. A send that got no answer counts as submitted: the network may have
taken it, so its fee and its slots stay counted, and its claim (a deployment, a rule removal) stays
until it settles or can no longer land. A wallet deployment is recorded as the relay's own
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

**Origin.** With `ARRHA_ALLOWED_ORIGINS` set, a request whose `Origin` is outside the list
(`Origin: null` included) is refused with `ORIGIN_NOT_ALLOWED`. A request with no `Origin` passes
on purpose: browsers send `Origin` on every POST, same-origin ones too, so the check stops
cross-site pages, but a script can send any `Origin` it likes. It is not access control. That is
the beta gate in front of the route, the allowlist, the chain checks, the fee ceiling and the
rate limits.

**Why capture and release check the wallet too.** The policy lets any contract that authorizes
itself record a hold for itself, so a hold record alone does not show the account is an Arrha
wallet. Capture and release are therefore sponsored only when the factory vouches for the
account (as for every other wallet call), and the hold is read only from the pinned policy.

## Faucet

`POST {address: C…}`: checks the address is a wallet **this relay deployed** (a local lookup),
then that it is an Arrha wallet on chain (kit wasm + `factory.is_arrha_account`), then gives it
`ARRHA_FAUCET_AMOUNT` (default 250, enough for the 200 demo deposit) testnet USDC once per wallet, within 5 a day per IP and a
daily total (100 drips). Refused addresses count only in the client's one-minute failure window
(30), never in the daily limits.

No browser needed: when the sponsor runs low it buys Circle testnet USDC with friendbot XLM on
the testnet DEX in batches of up to `ARRHA_FAUCET_REFILL_DRIPS` (4) drips, shrunk so the batch
fits what is left of the daily XLM budget (default 1000 XLM) even at the price cap; the config is
refused if the budget cannot buy one drip at the cap. It quotes the order book first (Horizon
strict-receive paths, direct only), refuses above `ARRHA_FAUCET_MAX_XLM_PER_USDC` (default 2;
the book quoted ~0.44 on 17 Dec), and sets `sendMax` to the quote + 1 % (never above the cap).
The budget is charged `sendMax`, and given back only if the network never accepted the
transaction (a refill whose confirmation timed out may still land). Then it sends the USDC with
a SAC `transfer` (a C-address cannot receive a classic payment). A drip that fails on our side
gives every allowance back, except when the transfer was sent and its answer was lost.

## How it fails closed

- **Every input is parsed before use.** HTTP bodies with Zod `strictObject`s (unknown keys refused,
  256 KiB cap), env with a Zod schema, XDR by explicit decoding in [`src/xdr.ts`](src/xdr.ts),
  contract return values (`get_hold`, `is_arrha_account`) by `scValToNative` and a Zod schema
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

| Invariant                                                                                   | Tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every deny reason is reachable and tested                                                   | `test/deny-matrix.test.ts` (one case per `DenyReason`, enforced at compile time with `satisfies Record<DenyReason, Case>`; "covers the whole catalogue")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Only the six Arrha actions are sponsored                                                    | `allowlist.test.ts` "allow paths" (a)–(f), "calls: more deny variants"; matrix `HOST_FUNCTION_NOT_SPONSORED`, `CONTRACT_UNKNOWN`, `FUNCTION_NOT_SPONSORED`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Wallets are created only through the Arrha factory, and only factory wallets are served     | matrix `WALLET_*`, `NOT_ARRHA_WALLET`; allowlist "wallet creation: more deny variants", "(a) wallet creation…"; sponsor "a kit wallet the factory did not deploy is refused…"; testnet "sponsors a wallet deployment through the factory", "refuses the kit shared-deployer path"; matrix `FACTORY_UNTRUSTED`; sponsor "refuses to deploy or vouch through a factory that runs other code", "a wallet that already exists…"; deployments "a flood of EXISTS answers is stopped by the per-IP limit", "PENDING → EXISTS → the faucet serves the wallet", "a second identical deployment in flight is answered IN_FLIGHT, not sent", "a factory whose config() pins another policy is not trusted"; allowlist "passkey key data…" |
| The guard rule can never be removed through the relay                                       | matrix `RULE_PROTECTED`; allowlist "removing the default rule"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Only a closed hold's rule is removed through the relay (never an active hold or the guard)  | matrix `HOLD_ACTIVE`, `RULE_PROTECTED`; sponsor "rule removal: only the rule of a closed hold"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| A hold rule installs only the Arrha `Hold` policy, ≤ 31 days, for its signer                | matrix `RULE_*`, `HOLD_*`; allowlist "hold rule: more deny variants"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| A capture or release is on an Arrha wallet's hold in the pinned policy, by its own merchant | matrix `CAPTURE_SIGNATURE`, `CAPTURE_SIGNER_NOT_RECIPIENT`, `HOLD_NOT_FOUND`, `HOLD_WRONG_MERCHANT`; sponsor "capture and release when the hold belongs…", "capture and release only for Arrha wallets (audit F2)" (a non-Arrha contract that recorded its own hold is refused before any hold is read; a failed factory read refuses)                                                                                                                                                                                                                                                                                                                                                                                          |
| The sponsor never authorizes anything itself, in any address form                           | matrix `AUTH_SOURCE_ACCOUNT`, `AUTH_FOR_SPONSOR`; allowlist "the sponsor in muxed (M…) form is refused"; sponsor "sponsor is source and only signer…"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Auth entries live long enough to land and no longer than the cap                            | matrix `AUTH_EXPIRED`, `AUTH_EXPIRES_TOO_SOON`, `AUTH_TOO_LONG`; allowlist "auth expiring just past the minimum margin is allowed", "auth expiry checked on every entry"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Fees stay under each action's ceiling and the daily budget                                  | matrix `FEE_OVER_CEILING`, `FEE_BUDGET_EXHAUSTED`; sponsor "charges the sponsor's daily fee budget…", "a configured lower ceiling is honoured"; sponsor "each action has its own fee ceiling…", "default ceilings: hold approval at 0.645 XLM passes, at 1.51 XLM is refused"                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| The signed call is the checked call                                                         | matrix `ASSEMBLY_MISMATCH`; sponsor "the signed envelope round-trips through XDR"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Concurrent submissions never reuse a sequence number                                        | sponsor "back-to-back submissions chain sequence numbers while earlier ones are still in flight", "after a rejected submission the lane trusts the network again" (the fake rejects stale sequences like stellar-core)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| A forged `X-Forwarded-For` cannot dodge per-IP limits                                       | handlers "a spoofed X-Forwarded-For does not dodge the per-IP limit" (no proxy, one proxy), "trusts only the X-Forwarded-For entries our own proxies appended"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Global caps bound new keys, so a flood cannot lock out real users                           | matrix `RATE_LIMIT_GLOBAL`, `RATE_LIMIT_WALLET_CREATION`; sponsor "a flood of fresh wallets is stopped by the global limit before it creates keys", "refused wallets give back global slots…"; store "keeps serving existing keys when the table is full"                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| The faucet pays a bounded price from a bounded budget, only to relay-made wallets           | matrix `FAUCET_PRICE_TOO_HIGH`, `FAUCET_XLM_BUDGET`, `FAUCET_WALLET_NOT_SPONSORED`; faucet "sendMax never exceeds the price cap…", "refills count against the daily XLM budget", "refuses unverified wallets without sending, but counts the IP attempt"                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| A lost answer never makes the relay forget what it sent                                     | `lost-answer.test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| No contract but the wallet signs at the sponsor's cost, unless the operator allows it       | matrix `CONTRACT_SIGNER_NOT_SPONSORED`; allowlist "capture, release or a co-signature by a contract…"; sponsor "sealed: contract merchants (S1)"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Failed requests use up no allowance                                                         | faucet "a failed drip uses up no allowance"; sponsor "a refused rate limit does not consume…"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Bodies are capped while streaming; details stay server-side                                 | handlers "stops reading a body without Content-Length…", "logs refusal details on the server and never sends them to the client"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Misconfiguration refuses everything; secrets are never echoed                               | config "is fail-closed…", "never echoes a bad sponsor secret"; matrix `NOT_CONFIGURED`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

## Testnet evidence (opt-in test, 17 Dec 2026)

Through the USDC `arrha-factory` `CCDOAQUI…RH5B` and `arrha-policy` `CAU4OLZJ…II3FY`, current on
17 Dec and superseded on 21 Dec and again on 24 Dec, now policy `CDO56TTN…HST3V` and factory
`CAZIOK6I…PJID` (same factory wasm). The relay's defaults name the current pair; this opt-in run has
not been repeated against it, but the web app's testnet run of 24 Dec went through the relay
(`docs/testnet.md`). The test first checks that the factory's pinned wasm, policy and token match
the relay's config:

- Sponsored `factory.deploy`: wallet `CCFF7PBQKJ4RBJ6G5AWWCHL37NWXR7ZQA6WWXEHKPACOZVUZ7UOKJ54U`, tx
  `9ee143260d4cf6f0f7f71ad3e4d1342ec4a4d3c27e5c257b6e760fd43ef99c10`. The address the relay
  derives offline equals the factory's `account_address`, and `is_arrha_account` is true. The
  same request again is answered `EXISTS` with nothing submitted.
- A deployment through the kit's shared deployer, signed as the kit does: refused with
  `WALLET_NOT_FROM_FACTORY`.
- Faucet drip to the factory wallet: tx
  `b7092233563bb5736f2760c7bc4c33a7592b94a6bdb94a139c06b90a77a2764e` after a quoted DEX refill
  `415e1d40af8eb16dd8f3e0f46fa620e6d158096c1ba90623e772752e1b4cec6d`; a second drip is refused
  with `FAUCET_ALREADY_GIVEN`.

Earlier runs used the kit's shared deployer, which the relay no longer sponsors (policy
`CAT7WEREW…BKHV`: deploy tx `1e1ae577…f4b2`, drip tx `3b3b4d4b…202a`; policy `CDAH5MCI…ROAN`:
deploy tx `57ef6459…88ee`, drip tx `46ddf20c…2e59`).

Fee ceilings per action (defaults). The fee compared is the simulated resource fee plus a fixed
100-stroop inclusion bid, with no fee bump; a refusal is `FEE_OVER_CEILING` ("This step costs more than
the demo covers right now. Nothing was sent. Please try again in a minute; if it keeps happening,
let us know."), and the server log names the
action, the fee and the ceiling.

| Action                                                 | Ceiling | Measured (offered)                                                | Env                                       |
| ------------------------------------------------------ | ------- | ----------------------------------------------------------------- | ----------------------------------------- |
| Hold approval (`add_context_rule`)                     | 1.5 XLM | 0.427 XLM on 17 Dec, 0.466 on 18 Dec, 0.645 on 22 Dec             | `ARRHA_FEE_CEILING_ADD_HOLD_STROOPS`      |
| Wallet deployment (`factory.deploy`)                   | 2 XLM   | 0.417 XLM on 18 Dec; 0.609 on 22 Dec, 1.206 with the TTL catch-up | `ARRHA_FEE_CEILING_CREATE_WALLET_STROOPS` |
| Capture, spend, release, rule removal, faucet transfer | 0.6 XLM | send 0.281 XLM, capture 0.200 (22 Dec); release 0.001; less       | `ARRHA_FEE_CEILING_STROOPS`               |

Testnet rent grows with the network's state size (+9 % between 17 and 18 Dec), so these ceilings
need checking now and then: `pnpm check:fees` (`scripts/testnet-e2e/fee-headroom.ts`) simulates
wallet creation, hold approval, a passkey send, capture and release on testnet and fails when one
uses more than 60 % of its ceiling, or when a contract entry the app needs has less than 14 days
of TTL left. Its setup is paid by throwaway friendbot keys, not the sponsor.
`deploy/app/smoke.sh` runs it after each deploy and only warns. A bigger risk is shared TTL extensions. The factory extends its own
instance and code to the maximum TTL once they are a day below it, and the deployment that finds
them there pays about one day of rent on top (0.575 XLM on 18 Dec; 22 Dec: 1.206 XLM in all
against 0.609 without). Since 22 Dec the 2 XLM ceiling covers that. Under the old 0.6 XLM
ceiling the deployment was refused, and while nobody paid, the bill grew by a day's rent each
day, so every later deployment was refused too (18 Dec). The arrha-policy never extends its own
instance or code and is archived when its TTL runs out. Both are kept up by
`pnpm --filter @arrha/relay ttl:extend` (`scripts/ttl-extend.ts`), run daily (on staging by
`arrha-ttl-extend.timer`, `deploy/app/README.md`): a dry run by default, `--send` to submit; it extends only the two contracts' instance and code entries
(`ExtendFootprintTTL`, checks the factory's wasm hash), keeps them about 180 days ahead and refuses
above `--max-xlm` (default 100). When testnet was reset it says so and exits 3.

`pnpm testnet:recover` (`scripts/testnet-recover.ts`) puts the contracts back after a reset;
`--check` only looks. See [`docs/RUNBOOK.md`](../../docs/RUNBOOK.md).

## Config

From process env, falling back to `~/.arrha/testnet.env` (outside the repo, chmod 600). Required:
`ARRHA_SPONSOR_SECRET` (`pnpm demo` creates it on first run). The contract IDs default to the
deployed testnet contracts. Optional overrides are listed in `/.env.example`.

Client IP: with `ARRHA_TRUSTED_PROXY_HOPS` set, per-IP limits key on the address our proxy saw,
with IPv6 bucketed by /64 and IPv4-mapped IPv6 counted as IPv4 (`ipBucket`). The nginx zone in
`deploy/app` keys on the full address. "Per day" and "per hour" limits are fixed windows that
start at the first hit, not calendar days or clock hours.

State: with `ARRHA_RELAY_DB=<file>` the rate limits, daily budgets, faucet wallet record and pending
deployments are kept in that SQLite file (`src/sqlite.ts`; WAL, immediate transactions, schema
created on first run). Unset, they are in memory. A file that cannot be opened refuses every request
(503). The staging deployment sets it (`deploy/app`).
Missing or malformed config → the handlers answer 503 (fail closed). A non-testnet passphrase is
rejected.

```bash
pnpm --filter @arrha/relay sponsor:init   # fresh friendbot-funded sponsor → ~/.arrha/testnet.env
pnpm --filter @arrha/relay test           # unit tests (no network)
pnpm --filter @arrha/relay test:testnet   # opt-in, hits testnet (defaults to the current policy)
```
