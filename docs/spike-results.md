# Spike: can a hold live inside the payer's own smart account?

Started 17 Dec 2026. **Go/no-go decision due 19 Dec 2026 evening (Istanbul).**

Goal: find out, with small experiments on testnet, whether Arrha can hold funds through OpenZeppelin smart-account policies (`arrha-hold` + `arrha-guard`) instead of moving them into an escrow contract. Design background: `docs/HANDOFF.md` §4.

## Decision rule

- Q1–Q3 all **yes** → primary architecture (policies).
- Q2 or Q3 **no** → fallback `arrha-escrow`, and the README explains the findings and limits openly.

## Environment

| Item | Version | Note |
|---|---|---|
| Rust | 1.100.1, target `wasm32v1-none` | |
| Stellar CLI | 30.0.1 | |
| soroban-sdk (latest) | 30.0.0 | |
| OZ `stellar-accounts` (latest on crates.io) | 0.8.0 | depends on `soroban-sdk ^28` |
| `smart-account-kit` (npm) | 0.11.1 | uses `@stellar/stellar-sdk ^17.4`, `smart-account-kit-bindings 0.6.0` |
| `@stellar/stellar-sdk` | 17.5.0 | |

**First finding (version):** `stellar-accounts 0.8.0` requires `soroban-sdk ^28`, while the CLI and latest SDK are on 30. Our policy contracts must compile against the same `soroban-sdk` major as the account library they implement traits from. Step S0 settles which version we pin.

## Steps

### S0. Toolchain and versions
- Pin `soroban-sdk` to the version `stellar-accounts 0.8.0` accepts; check whether OZ `main` has a newer release supporting 30.
- Confirm a policy built against that version can be installed on an account deployed from the Smart Account Kit wasm (`c514d35e…b9e1`).
- **Pass:** a minimal no-op policy compiles, deploys to testnet and installs on a kit-created account.

### S1 → Q1. Merchant capture through a delegated-signer rule
- Create a passkey-free test account (ed25519 signer for scripting) from the same wasm, fund with testnet USDC.
- Add context rule `CallContract(USDC_SAC)`, signer = merchant G address, `valid_until` = near ledger, policy = minimal `arrha-hold` (max amount, single recipient).
- Merchant calls `USDC.transfer(account, merchant, x)` signing only as merchant.
- Check: `x ≤ limit` succeeds; `x > limit`, wrong `to`, wrong merchant signer, and after `valid_until` all fail; the remaining amount decreases on partial capture.
- Check rule selection: with the owner's default rule also present, the merchant's call is matched to the hold rule, not the default.
- **Pass:** all of the above behave as expected on testnet.

### S2 → Q2. Guard sees balance during the payer's own transfer
- Install a minimal `arrha-guard` on the payer's default rule. In `enforce`, read `USDC.balance(account)` and the held total (from `arrha-hold` storage or its own).
- Payer transfers an amount that would leave balance < held total → must be rejected; an amount that stays above → accepted.
- Measure CPU/memory budget of `enforce` with 1, 5 and 15 active holds.
- Open point: `enforce` runs inside `__check_auth`, before the transfer executes. Confirm the guard can compute the post-transfer balance from the call arguments (balance − amount) and that a cross-contract read is allowed there.
- **Pass:** rejection works and budget stays well inside limits.

### S3 → Q3. Guard blocks removal of holds or itself
- From the payer's default rule, try: `remove_context_rule(hold)`, `remove_policy(guard)`, `update_context_rule_*`, `add_context_rule` with a looser rule, `upgrade`.
- Find out which context these self-calls run under (`CallContract(self)`?) and whether the guard on the default rule sees them.
- **Pass:** every listed call is rejected while a hold is active, and allowed after expiry.

### S4 → Q4. Other ways to drain
- Try: `USDC.approve` + `transfer_from`, classic path payment / trustline operations (if the account can do classic ops at all), calls through another contract that ends in a USDC transfer, adding a second signer with a new unrestricted rule.
- **Output:** a list of open gaps, each marked closable / not closable within the hackathon.

### S5 → Q5. Kit compatibility
- Can accounts created by Smart Account Kit 0.11.1 accept custom policies (third-party policy contracts), and can the kit build/sign the `add_context_rule` / `add_policy` calls?
- If not: do we deploy our own account wasm (same OZ library) and keep the kit only for passkey signing?
- **Pass:** a written answer with the exact path we take.

## Results (17 Dec 2026)

Prototype: `contracts/spike` (one policy contract `ArrhaPolicy` with two roles: hold and guard). Tests run the **real Smart Account Kit 0.11.1 account wasm** (`contracts/spike/fixtures/sak-0.11.1-account.wasm`, sha256 `c514d35e…b9e1`, fetched from testnet) against a real Stellar Asset Contract with real auth entries (no `mock_all_auths` on the paths under test). Run: `pnpm contracts:test` → **30 passed**.

| Question | Answer | Evidence | Date |
|---|---|---|---|
| S0 toolchain | **Yes.** soroban-sdk 28 + stellar-accounts 0.8.0 (matches the kit wasm, built with SDK 28). Kit account accepts a third-party policy at construction and via `add_context_rule`. | `s0_*` test; testnet: policy `CAGMDNFEKLMYLG3WPBOURMFKYO2M6QP5DD6OPYSH4ZJLUXKNBGRS6REW`, kit account with guard on its default rule `CDH5Q6LBTJTW5NFNHNK6LWOYBH7CVZ5PG4O55QYPOFC5ZQKYBSJMMHWE` (deploy tx `e34e69351884908170b5580c1abdf7073b7d1f1fa69d2be7e4ff5f01d344d895`) | 17 Dec |
| Q1 merchant capture via rule | **Yes.** Merchant signs only as `Delegated(merchant)` and picks the hold rule id; policy limits recipient, amount, total of partial captures, expiry. | `s1_*` (partial capture, over-capture, sum of partials, expiry, wrong recipient, other merchant, unsigned, zero/negative, replay, release, 5 concurrent holds) | 17 Dec |
| Q2 guard reads balance | **Yes, with one constraint.** On a direct `token.transfer` the token is already on the call stack, so `balance()` inside `enforce` fails with *"Contract re-entry is not allowed"*. Through the account's `execute(token, "transfer", …)` the check runs before the token is called and the balance read works. **Design:** while any hold is active the guard rejects direct token outflows and the wallet spends through `execute`. Budget: whole payer transfer attempt with 5 holds ≈ 1.3M CPU instructions (limit 100M). | `s2_*`, diagnostic test `s2_diag_direct_transfer_reason` | 17 Dec |
| Q3 guard blocks rule removal | **Yes.** All self-management calls go through `__check_auth` with context `CallContract(account)`; the payer's only signer sits on the guarded default rule, and hold rules are typed `CallContract(token)`, so the payer cannot pick them. Blocked while held: `remove_context_rule` (hold or guard rule), `update_context_rule_valid_until`, `remove_policy` on the guard, signer changes on hold rules, `upgrade`. Always blocked: `add_context_rule` without the Arrha policy (an unguarded rule would be a bypass). After expiry the payer can clean up. Note: `uninstall` is called with `try_uninstall`, so a policy cannot veto its own removal; the guard must do it. | `s3_*` | 17 Dec |
| Q4 other drain paths | See below. | `s4_*` | 17 Dec |
| Q5 kit compatibility | **Yes.** Kit 0.11.1 exposes `kit.rules.add(type, name, signers, policies)`, `kit.policies.add`, `kit.execute` / `kit.executeAndSubmit`, signing with explicit `contextRuleIds`, and constructor policies for new wallets. No custom account wasm needed. TS flow still to be proven on testnet (S6). | `smart-account-kit@0.11.1` type definitions | 17 Dec |

### Q4: drain paths

| Path | Status |
|---|---|
| Direct `token.transfer` / `burn` by payer while held | Closed: rejected by guard (and would re-enter anyway). |
| `execute(token, transfer)` below held total | Closed: guard reads balance and rejects. |
| `approve` + `transfer_from` | Closed: `approve` is always rejected for Arrha wallets (an allowance granted with no hold active could be used later without the account's auth). |
| Third-party contract that calls `token.transfer(from = account)` | Closed: the nested transfer needs the account's auth, guard rejects it. Control test without a hold succeeds, so the rejection comes from the guard. |
| `execute` into a third-party contract that moves the account's tokens | Closed (fail-closed): the account cannot re-enter itself to authorize. |
| **Payer calls the policy's `enforce` directly to fake a capture** | **Found in this spike and closed.** `enforce` trusts its arguments; via `execute(policy, "enforce", …)` the account is the direct invoker, so the call passed and zeroed the held total. Guard now rejects any payer call to the policy, direct or via `execute`. Regression tests `s4_payer_cannot_fake_capture_*` fail without the fix. |
| Adding an unguarded rule while no hold is active, then using it later | Closed: `add_context_rule` without the Arrha policy is always rejected; a hold can only be installed while the guard is present. |
| Token issuer actions (clawback, freeze/deauthorize) | **Open, cannot be closed by Arrha.** Depends on the asset issuer (testnet USDC). Documented as a limitation. |
| Classic operations (path payment, trustlines) | Not applicable: a C-address holds its SAC balance in contract storage and cannot submit classic operations. |
| Guard installed on an account that already had allowances or extra rules | Open for accounts not created by Arrha. Mitigation: Arrha wallets install the guard at creation. |

## Decision

**Provisional GO for the primary (non-custodial policy) architecture**, 17 Dec 2026. Final confirmation after S6.

Constraints that follow:
1. Payer spending from an Arrha wallet goes through `execute` while holds exist.
2. Arrha wallets are created with the guard on the default rule; `approve` is disabled.
3. One policy contract with two roles (hold + guard) instead of two contracts: both roles need the same storage (held total), and it avoids a cross-contract read.
4. Merchant void is `ArrhaPolicy.release(account, rule_id)` signed by the merchant; the payer may delete the rule afterwards.

### S6 (18 Dec): testnet end-to-end
Script with real auth entries on testnet: create hold → merchant partial capture → payer `execute` transfer within free balance (ok) and below held (rejected) → release → expiry. Record tx hashes here. Then rewrite the prototype as production contracts with full tests.
