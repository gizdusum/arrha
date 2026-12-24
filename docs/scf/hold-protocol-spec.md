# Arrha Hold Protocol (draft specification)

Status: draft, checked on 25 Dec 2026 against the code on `main` at commit `cd58f53` and the testnet contracts of 24 Dec 2026 ([`DEPLOYMENT.md`](../../DEPLOYMENT.md)). Testnet only, not audited. Built on Stellar. Each statement below is taken from `contracts/arrha-policy`, `contracts/arrha-factory` or `packages/sdk`; where the text says **not implemented**, no code exists. Known gaps are in [`docs/LIMITATIONS.md`](../LIMITATIONS.md) and the attack cases in [`docs/threat-model.md`](../threat-model.md); this file links them and does not repeat them.

The keywords MUST and MUST NOT are used in the RFC 2119 sense.

## 1. Roles

| Role                 | Who                                                                                                     | What it does                                                                                          |
| -------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| **Payer**            | Owner of a guarded smart account (OpenZeppelin `stellar-accounts` 0.8.0, Smart Account Kit 0.11.1 wasm) | Approves a hold by signing `add_context_rule` on rule 0. Spends only free funds.                      |
| **Merchant**         | A `G` or `C` address named in the hold                                                                  | The only party that can capture or release that hold. Signs as a `Delegated` signer of the hold rule. |
| **Relay** (optional) | A fee sponsor                                                                                           | Pays network fees. It holds no funds and has no authority over a hold. See section 7.                 |

The policy contract (`ArrhaPolicy`) is one deployment shared by all wallets. The factory (`ArrhaFactory`) deploys wallets with the guard already installed.

## 2. Lifecycle

### 2.1 Objects

- **Guard**: the policy installed on the payer's `Default` rule, which MUST be rule id `0`, with `GuardParams { token }`. One per account. Created by the factory in the account constructor.
- **Hold**: a context rule on the account of type `CallContract(token)`, with `valid_until = Some(ledger)`, exactly one signer `Delegated(merchant)`, and exactly one policy (`ArrhaPolicy`) carrying `HoldParams { token, merchant, amount }`.

### 2.2 States

`HoldStatus` is derived at read time from the stored record; it is not a stored field.

| Status     | Condition (checked in this order) |
| ---------- | --------------------------------- |
| `Released` | `released == true`                |
| `Captured` | `captured >= authorized`          |
| `Expired`  | `valid_until < current ledger`    |
| `Active`   | none of the above                 |

```
authorize ──> Active ──capture(partial)──> Active
                │ ──capture(rest)────────> Captured
                │ ──release (merchant)───> Released
                └ ──ledger > valid_until─> Expired
Captured / Released / Expired ──payer removes the rule──> (record deleted)
```

- **Authorize**: the payer signs `add_context_rule`; the account calls the policy's `install`, which validates and stores the hold and emits `hold_created`.
- **Capture**: the merchant calls `token.transfer(account, merchant, amount)`, authorized through the hold rule. The policy's `enforce` runs inside the account's `__check_auth`. Partial captures are allowed; the sum is bounded by `authorized`.
- **Release**: the merchant calls `policy.release(account, rule_id)`; the remaining amount is no longer held.
- **Expiry**: no call is needed. After ledger `valid_until` (inclusive last ledger for capture), `enforce` rejects with `HoldClosed` and `held_total` stops counting the hold.
- **Rule removal**: only the payer can remove a hold rule, and only once the hold is closed (see invariant 6). The account's uninstall hook deletes the stored record.

### 2.3 Invariants

1. **No over-capture.** For every hold, `0 <= captured <= authorized`. A capture with `amount > authorized - captured` fails with `OverCapture`. A zero or negative amount fails with `InvalidAmount`.
2. **Nothing after expiry.** A hold that is not `Active` rejects every capture (`HoldClosed`). `valid_until` is at most `MAX_HOLD_LEDGERS` (31 days at 17,280 ledgers a day) after the install ledger and strictly after it.
3. **Only the merchant, only to the merchant.** A capture needs `Delegated(merchant)` among the authenticated signers (`MerchantNotSigned`) and MUST be exactly `token.transfer(from = account, to = merchant, amount)` on the hold's token (`WrongCall`). `release` requires the merchant's own authorization.
4. **Held funds are not spendable by the payer.** While any hold is active, the guard rejects a payer spend that would leave the balance below the sum of remaining amounts of active holds (`BelowHeld`). While anything is held, payer spends MUST go through `account.execute(token, "transfer", ...)`; a direct token call is rejected (`BlockedWhileHeld`) because the guard cannot read the balance during contract re-entry. `approve` is always rejected (`Forbidden`).
5. **New holds reserve only free funds.** `install` fails with `InsufficientFunds` unless `balance - spends already approved in this ledger >= held_total + amount`.
6. **Hold rules are immutable while active.** The guard rejects any change to an active hold's rule (`BlockedWhileHeld`); only its name can change. A closed hold rule can only be deleted (`remove_context_rule`) or renamed; other edits return `Forbidden`. A call that names a rule id which is neither the guard rule nor a stored hold MUST be rejected (`Forbidden`), even though no such rule exists yet: every context of an auth entry is checked before any runs, so an earlier call of the same entry may be about to create it. The policy deployed before 24 Dec 2026 did not do this, and invariants 4, 6 and 7 could be broken through it (`docs/threat-model.md`, M11b).
7. **The guard is permanent.** The guard rule cannot be removed, the policy cannot be removed from it, its last signer cannot be removed (at most one signer removal is approved per ledger), `upgrade` and every account function the guard does not know are always `Forbidden`, and `add_context_rule` is allowed only with the Arrha policy as the single policy. `update_context_rule_valid_until` on the guard rule is always `Forbidden`, so the payer cannot lock their own account with an expiry.
8. **One hold per rule, bounded.** At most `MAX_HOLDS_PER_ACCOUNT = 14` stored holds per account, closed ones included until their rule is removed (`TooManyHolds`).
9. **All signers of rule 0 sign.** The guard requires every signer of the payer's rule to have authenticated (`Unauthorized`), because the OZ account leaves signer checks to the policies on rules that carry one.

The invariants are exercised by the tests in `contracts/arrha-policy/src/test/`.

## 3. Contract interfaces

Types use Soroban names. All errors are `contracterror` codes and are stable.

### 3.1 `ArrhaPolicy`

Implements the OpenZeppelin `Policy` trait with `AccountParams = InstallParams`.

```rust
enum InstallParams { Hold(HoldParams), Guard(GuardParams) }
struct HoldParams  { token: Address, merchant: Address, amount: i128 }
struct GuardParams { token: Address }
enum HoldStatus { Active, Captured, Released, Expired }
struct Hold {
  rule_id: u32, token: Address, merchant: Address,
  authorized: i128, captured: i128, valid_until: u32, released: bool,
}

// Policy trait. All three call smart_account.require_auth().
fn install(e, params: InstallParams, context_rule: ContextRule, smart_account: Address)
fn enforce(e, context: Context, authenticated_signers: Vec<Signer>,
           context_rule: ContextRule, smart_account: Address)
fn uninstall(e, context_rule: ContextRule, smart_account: Address)

// Arrha functions
fn release(e, smart_account: Address, rule_id: u32)             // merchant auth
fn get_hold(e, smart_account: Address, rule_id: u32) -> Option<Hold>
fn get_holds(e, smart_account: Address) -> Vec<Hold>
fn held_total(e, smart_account: Address) -> i128
fn guarded_token(e, smart_account: Address) -> Option<Address>
```

`install` for a hold fails with `GuardMissing` (no guard), `InvalidInstall` (token differs from the guard's token or the rule is not `CallContract(token)`; signers are not exactly `[Delegated(merchant)]`; merchant or token equals the account; rule does not carry exactly one policy; a hold already stored for that rule id), `InvalidAmount` (amount `<= 0`), `InvalidDuration` (no `valid_until`, not after the current ledger, or more than `MAX_HOLD_LEDGERS` ahead), `InsufficientFunds`, `TooManyHolds`, or `Overflow`. `install` for the guard fails with `InvalidInstall` (rule is not `Default` or its id is not 0) or `GuardExists`.

`uninstall` cannot veto: the account calls it with `try_uninstall`. The veto happens earlier, in `enforce`, when the removal call is authorized.

**Error codes** (`ArrhaError`): `NotInstalled 1`, `InvalidInstall 2`, `GuardMissing 3`, `InvalidDuration 4`, `InvalidAmount 5`, `WrongCall 6`, `MerchantNotSigned 7`, `OverCapture 8`, `HoldClosed 9`, `BelowHeld 10`, `BlockedWhileHeld 11`, `Forbidden 12`, `BadArgs 13`, `GuardExists 14`, `Unauthorized 15`, `InsufficientFunds 16`, `TooManyHolds 17`, `Overflow 18`.

Rejections inside `__check_auth` reach a client as `Error(Auth, InvalidAction)`; the specific `ArrhaError` is visible only in diagnostic events. Errors from `install` and `release` keep their code (`docs/LIMITATIONS.md`).

### 3.2 `ArrhaFactory`

```rust
struct Config { account_wasm_hash: BytesN<32>, policy: Address, token: Address }

fn __constructor(e, account_wasm_hash: BytesN<32>, policy: Address, token: Address)
fn deploy(e, salt: BytesN<32>, signers: Vec<Signer>) -> Address
fn account_address(e, salt: BytesN<32>, signers: Vec<Signer>) -> Address
fn is_arrha_account(e, account: Address) -> bool
fn config(e) -> Config
```

- The constructor pins the account wasm, policy and token. They cannot be changed.
- `deploy` is callable by anyone. It deploys the account with `signers` on rule 0 and the Arrha policy as the only policy, installed with `Guard { token }`, records the account, and emits `account_deployed`. The address derives from `sha256(xdr(salt) || xdr(signers))`. Errors: `FactoryError::NoSigners 1` (empty `signers`), `NotConfigured 2`.
- `is_arrha_account` is `false` for any address the factory did not deploy.

### 3.3 Calls a client builds

The SDK (`packages/sdk/src/builders.ts`) builds these unsigned calls:

| Action      | Call                                                                                                                                       | Authorized by          |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- |
| Authorize   | `account.add_context_rule(CallContract(token), name, Some(valid_until), [Delegated(merchant)], { policy: Hold{amount, merchant, token} })` | Payer, rule 0          |
| Capture     | `token.transfer(account, merchant, amount)`                                                                                                | Merchant, hold rule id |
| Release     | `policy.release(account, rule_id)`                                                                                                         | Merchant               |
| Payer spend | `account.execute(token, "transfer", [account, to, amount])`                                                                                | Payer, rule 0          |

The rule name is at most 20 bytes (OZ 0.8). Amounts are in the token's smallest unit.

## 4. Events

Topics are `["arrha", <name>, <indexed addresses>]`; the other fields are in the event data. Indexers can follow every hold without reading storage, but see section 6: events are self-reported.

| Name               | Emitted by         | Indexed topics        | Data                                                        |
| ------------------ | ------------------ | --------------------- | ----------------------------------------------------------- |
| `hold_created`     | policy `install`   | `account`, `merchant` | `rule_id: u32`, `token`, `amount: i128`, `valid_until: u32` |
| `hold_captured`    | policy `enforce`   | `account`, `merchant` | `rule_id`, `amount`, `captured_total`, `remaining`          |
| `hold_released`    | policy `release`   | `account`, `merchant` | `rule_id`, `released: i128`                                 |
| `guard_installed`  | policy `install`   | `account`             | `rule_id`, `token`                                          |
| `guard_removed`    | policy `uninstall` | `account`             | `rule_id`                                                   |
| `account_deployed` | factory `deploy`   | `account`             | `signers: u32`                                              |

There is no `hold_expired` event: expiry is the passage of a ledger, not a transaction. `guard_removed` fires only if the account bypasses its own policies, since the guard rejects its own removal.

## 5. Merchant verification procedure

Before shipping goods or accepting a booking, a merchant MUST verify the hold against chain state. The policy's records are written when an account calls `install`, and `install` cannot read the account's rules, so any contract that authorizes itself can create a record, an event and a `held_total`. They prove nothing alone.

`verifyHold(reader, params)` in `packages/sdk/src/verify.ts` implements the procedure. It is fail-closed: it never throws, and any read failure, decode failure or mismatch returns `{ ok: false, reason, detail }`. The merchant supplies `account`, `ruleId`, `merchant`, `token`, `policy`, and the `factory`. The factory MUST come from the merchant's own configuration, never from the payer or the request.

Seven checks, with the failure reasons they return:

1. **Factory and account.** The factory runs the `arrha-factory` wasm (`FACTORY_NOT_ARRHA`); its `config()` is pinned to the kit wasm, this policy and this token (`FACTORY_MISMATCH`); the account runs the kit account wasm (`ACCOUNT_NOT_KIT`); `is_arrha_account(account)` is true (`NOT_FACTORY_ACCOUNT`).
2. **Guard.** Rule 0 is `Default` and carries the policy (`GUARD_MISSING`); `guarded_token(account)` equals the token (`GUARD_TOKEN_MISMATCH`).
3. **No other rules.** The account's rule count equals one plus the number of the policy's hold records (`UNEXPECTED_RULE`, also for a record that repeats an id or claims rule 0: `HOLD_MISMATCH`). Every such rule has the hold shape, closed holds included (`UNEXPECTED_RULE`).
4. **The hold rule.** Rule `ruleId` is `CallContract(token)` (`RULE_WRONG_TYPE`), with only `Delegated(merchant)` (`RULE_SIGNERS_MISMATCH`), only the Arrha policy (`RULE_POLICIES_MISMATCH`), and a `valid_until` (`RULE_EXPIRY_MISMATCH`). A missing rule is `RULE_NOT_FOUND`.
5. **The record.** `get_hold` exists (`HOLD_NOT_FOUND`); names the same rule, token and merchant (`HOLD_MISMATCH`); has the same `valid_until` as the rule and the policy's list (`RULE_EXPIRY_MISMATCH`); has consistent amounts (`HOLD_MISMATCH`); is not released (`HOLD_RELEASED`) or fully captured (`HOLD_CAPTURED`).
6. **Consistency and margin.** All reads lie within `maxLedgerSpread` ledgers (default 3; else `INCONSISTENT_READS`); the hold has not expired (`HOLD_EXPIRED`) and has more than `minLedgersLeft` ledgers left (default 120, about 10 minutes; else `HOLD_EXPIRES_TOO_SOON`).
7. **Cover.** The account's token balance is at least the sum still held by all its active holds, this one included (`BALANCE_BELOW_HELD`).

Other reasons: `INVALID_PARAMS`, `READ_FAILED`. On success it returns `amount`, `captured`, `remaining`, `validUntilLedger`, the newest ledger read, the balance and the total held.

Limits of the procedure: it is a snapshot through one RPC (use a node you trust); any read that fails counts as not verified (archived entries do not fail: since Protocol 23 a simulation reads them, and the capture restores them); and it does not defend against issuer clawback or freeze of the token.

## 6. Security assumptions and known limits

Assumptions:

- The Stellar network, Soroban's `require_auth` and the OZ `stellar-accounts` 0.8.0 account behave as documented.
- Wallets are made by the Arrha factory, so the guard sits on rule 0 from construction. The guard protects no other kind of account.
- The token is a Stellar Asset Contract. The issuer can freeze balances and, where the asset has clawback enabled, take them back; Arrha cannot prevent that. Circle's USDC has freeze on and clawback off today, on testnet and mainnet (issuer flags read on 25 Dec 2026), and Circle can change that for balances created later. `verifyHold` does not read whether an account is frozen.
- Time is counted in ledgers at about 5 seconds each. Wall-clock expiry drifts with the ledger close time.

Known limits, stated in full in [`docs/LIMITATIONS.md`](../LIMITATIONS.md): spending is `execute`-only while anything is held; `approve` is always disabled; same-ledger spends are counted conservatively and may be rejected, then pass in the next ledger; hold records are not proof on their own; one guarded token per account; storage entries are extended to 33 days and the guard entry of a long-idle account can be archived; `__check_auth` rejections are opaque on chain. Attack cases and their tests: [`docs/threat-model.md`](../threat-model.md). **No audit has been done.**

## 7. Fees and sponsorship

The protocol does not require a sponsor. Any party can submit the transactions and pay fees. The reference relay (`packages/relay`, mounted in `apps/web`) is fail-closed: it signs only the expected Arrha calls (factory `deploy` for a single passkey, hold approval, spend, capture, release, removal of a closed hold's rule), applies a fee ceiling per action and rate limits. It holds no funds of the payer and cannot change a hold; a hold needs the payer's own signature. Current ceilings, rate limits and their gaps (state is in memory unless a database file is set, per-IP limits need the proxy count) are in `docs/LIMITATIONS.md`. The relay is testnet-only.

## 8. Versioning

- **No on-chain version field exists.** A deployment is identified by its wasm hash: `KIT_ACCOUNT_WASM_HASH` and `FACTORY_WASM_HASH` are constants in `packages/sdk/src/constants.ts`, and the testnet addresses are in `docs/testnet.md`. Treat this draft as `v0 (unversioned)`.
- Error codes and event topic names are stable within a deployment. The factory pins the policy and token at construction, so a new policy means a new factory and new wallets; existing accounts do not migrate. The guard forbids `upgrade`, so an account's own code does not change either.
- **Not implemented:** a version constant in the contracts, a migration path, a deprecation policy.
- Candidate rule once stable: additive changes (new events, new read functions) keep the major version; any change to `InstallParams`, error codes, or hold semantics bumps it.

## 9. Toward a SEP

This is a design note, not a proposal. No SEP has been drafted or discussed with the ecosystem.

What other wallets would need:

1. **The guard, which is the hard part.** A merchant's guarantee comes from the payer's account refusing to spend held funds. Another wallet must enforce the same rules in its own authorization logic. Today that is a policy for one account implementation (OZ `stellar-accounts` 0.8.0 on the Smart Account Kit wasm); nothing here is wallet-neutral.
2. **A wallet-neutral verification interface.** `verifyHold` reads the OZ rule layout (`get_context_rule`, `get_context_rules_count`) and trusts one factory. A standard would need a read interface any compliant account exposes: held total, active holds, and proof that no unguarded path exists. Defining that proof without a factory is **an open problem**.
3. **Token generality.** One guarded token per account today; a standard would need several, and tokens that are not SACs.
4. **Time.** Ledger-based expiry is exact on chain and approximate in wall-clock terms; a standard should say so and fix a minimum safety margin for merchants.
5. **Refunds and disputes** are **not implemented** and out of scope.
6. **Review.** Any standard needs an audit of the reference implementation first, and review by wallet teams, which has not started.

If escrow were used instead, funds would move into a contract and verification would be simpler. That path is not part of this spec; what each choice guarantees is compared in [`docs/threat-model.md`](../threat-model.md), "In-wallet hold, escrow or allowance".
