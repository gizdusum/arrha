# Spike: can a hold live inside the payer's own smart account?

Started 17 Dec 2026. **Go/no-go decision due 19 Dec 2026 evening (Istanbul).**

> **Superseded (17 Dec 2026, later the same day).** The spike prototype and its testnet
> deployments (`CAGMDNFE…6REW`, `CBDVO25C…ULKZ` and the accounts using them) have security
> holes found in later review and must not be used: the guard did not check that the payer's
> own rule was signed, a payer could drain funds held for one merchant by opening a hold to
> itself, and several spends in one auth entry were checked against the same balance. The
> design decision below still stands; the production contract is `contracts/arrha-policy`
> (see `docs/testnet.md` and `docs/threat-model.md`).

Goal: find out, with small experiments on testnet, whether Arrha can hold funds through OpenZeppelin smart-account policies (`arrha-hold` + `arrha-guard`) instead of moving them into an escrow contract. The design it led to: `docs/scf/hold-protocol-spec.md`.

## Decision rule

- Q1–Q3 all **yes** → primary architecture (policies).
- Q2 or Q3 **no** → fallback `arrha-escrow`, and the README explains the findings and limits openly.

## Environment

| Item                                        | Version                         | Note                                                                  |
| ------------------------------------------- | ------------------------------- | --------------------------------------------------------------------- |
| Rust                                        | 1.100.1, target `wasm32v1-none` |                                                                       |
| Stellar CLI                                 | 30.0.1                          |                                                                       |
| soroban-sdk (latest)                        | 30.0.0                          |                                                                       |
| OZ `stellar-accounts` (latest on crates.io) | 0.8.0                           | depends on `soroban-sdk ^28`                                          |
| `smart-account-kit` (npm)                   | 0.11.1                          | uses `@stellar/stellar-sdk ^17.4`, `smart-account-kit-bindings 0.6.0` |
| `@stellar/stellar-sdk`                      | 17.5.0                          |                                                                       |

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

| Question                     | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Evidence                                                                                                                                                                                                                                                                      | Date   |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| S0 toolchain                 | **Yes.** soroban-sdk 28 + stellar-accounts 0.8.0 (matches the kit wasm, built with SDK 28). Kit account accepts a third-party policy at construction and via `add_context_rule`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `s0_*` test; testnet: policy `CAGMDNFEKLMYLG3WPBOURMFKYO2M6QP5DD6OPYSH4ZJLUXKNBGRS6REW`, kit account with guard on its default rule `CDH5Q6LBTJTW5NFNHNK6LWOYBH7CVZ5PG4O55QYPOFC5ZQKYBSJMMHWE` (deploy tx `e34e69351884908170b5580c1abdf7073b7d1f1fa69d2be7e4ff5f01d344d895`) | 17 Dec |
| Q1 merchant capture via rule | **Yes.** Merchant signs only as `Delegated(merchant)` and picks the hold rule id; policy limits recipient, amount, total of partial captures, expiry.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `s1_*` (partial capture, over-capture, sum of partials, expiry, wrong recipient, other merchant, unsigned, zero/negative, replay, release, 5 concurrent holds)                                                                                                                | 17 Dec |
| Q2 guard reads balance       | **Yes, with one constraint.** On a direct `token.transfer` the token is already on the call stack, so `balance()` inside `enforce` fails with _"Contract re-entry is not allowed"_. Through the account's `execute(token, "transfer", …)` the check runs before the token is called and the balance read works. **Design:** while any hold is active the guard rejects direct token outflows and the wallet spends through `execute`. Budget: whole payer transfer attempt with 5 holds ≈ 1.3M CPU instructions (limit 100M).                                                                                                                                                  | `s2_*`, diagnostic test `s2_diag_direct_transfer_reason`                                                                                                                                                                                                                      | 17 Dec |
| Q3 guard blocks rule removal | **Yes.** All self-management calls go through `__check_auth` with context `CallContract(account)`; the payer's only signer sits on the guarded default rule, and hold rules are typed `CallContract(token)`, so the payer cannot pick them. Blocked while held: `remove_context_rule` (hold or guard rule), `update_context_rule_valid_until`, `remove_policy` on the guard, signer changes on hold rules, `upgrade`. Always blocked: `add_context_rule` without the Arrha policy (an unguarded rule would be a bypass). After expiry the payer can clean up. Note: `uninstall` is called with `try_uninstall`, so a policy cannot veto its own removal; the guard must do it. | `s3_*`                                                                                                                                                                                                                                                                        | 17 Dec |
| Q4 other drain paths         | See below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `s4_*`                                                                                                                                                                                                                                                                        | 17 Dec |
| Q5 kit compatibility         | **Yes.** Kit 0.11.1 exposes `kit.rules.add(type, name, signers, policies)`, `kit.policies.add`, `kit.execute` / `kit.executeAndSubmit`, signing with explicit `contextRuleIds`, and constructor policies for new wallets. No custom account wasm needed. TS flow still to be proven on testnet (S6).                                                                                                                                                                                                                                                                                                                                                                           | `smart-account-kit@0.11.1` type definitions                                                                                                                                                                                                                                   | 17 Dec |

### Q4: drain paths

| Path                                                                     | Status                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Direct `token.transfer` / `burn` by payer while held                     | Closed: rejected by guard (and would re-enter anyway).                                                                                                                                                                                                                                                                                    |
| `execute(token, transfer)` below held total                              | Closed: guard reads balance and rejects.                                                                                                                                                                                                                                                                                                  |
| `approve` + `transfer_from`                                              | Closed: `approve` is always rejected for Arrha wallets (an allowance granted with no hold active could be used later without the account's auth).                                                                                                                                                                                         |
| Third-party contract that calls `token.transfer(from = account)`         | Closed: the nested transfer needs the account's auth, guard rejects it. Control test without a hold succeeds, so the rejection comes from the guard.                                                                                                                                                                                      |
| `execute` into a third-party contract that moves the account's tokens    | Closed (fail-closed): the account cannot re-enter itself to authorize.                                                                                                                                                                                                                                                                    |
| **Payer calls the policy's `enforce` directly to fake a capture**        | **Found in this spike and closed.** `enforce` trusts its arguments; via `execute(policy, "enforce", …)` the account is the direct invoker, so the call passed and zeroed the held total. Guard now rejects any payer call to the policy, direct or via `execute`. Regression tests `s4_payer_cannot_fake_capture_*` fail without the fix. |
| Adding an unguarded rule while no hold is active, then using it later    | Closed: `add_context_rule` without the Arrha policy is always rejected; a hold can only be installed while the guard is present.                                                                                                                                                                                                          |
| Token issuer actions (clawback, freeze/deauthorize)                      | **Open, cannot be closed by Arrha.** Depends on the asset issuer (testnet USDC). Documented as a limitation.                                                                                                                                                                                                                              |
| Classic operations (path payment, trustlines)                            | Not applicable: a C-address holds its SAC balance in contract storage and cannot submit classic operations.                                                                                                                                                                                                                               |
| Guard installed on an account that already had allowances or extra rules | Open for accounts not created by Arrha. Mitigation: Arrha wallets install the guard at creation.                                                                                                                                                                                                                                          |

## S6: testnet end-to-end passed (17 Dec 2026)

Script: `scripts/spike-e2e/spike-e2e.ts` (`pnpm --filter @arrha/spike-e2e start`). Fresh friendbot keys, a throwaway test asset `ARRT` in place of USDC, the real kit account wasm, real auth entries built with `@stellar/stellar-sdk` 17.5 (V1 and Protocol 30 V2 address credentials handled). The payer signer is a G-address `Delegated` signer standing in for the passkey; the passkey path is proven in the web app.

| Contract              | ID                                                         |
| --------------------- | ---------------------------------------------------------- |
| Test token SAC (ARRT) | `CBHB3B62OZ4ZIWWFVQJMG64K2T27EYA6SXTEBQ2QB24NZV2RBIMYKA2Q` |
| ArrhaPolicy (spike)   | `CBDVO25CHL5RUQEBRYVBP27GIQBHDUACXDOW5CNODIU6G3ZRZ6TNULKZ` |
| Payer smart account   | `CBQWOJTC7OPHGN4ZWBCXEFT5PTHLPIYW4G3JUVTSSNCAUKZISYKZ5KW3` |

| Step                                              | Result   | Tx hash                                                            |
| ------------------------------------------------- | -------- | ------------------------------------------------------------------ |
| Deploy smart account with guard                   | ok       | `485901a99aa1ce5a88c224b78b53e3a3993d014b6b89eb3adb1c14e6aaa9a430` |
| Mint 1000 ARRT to account                         | ok       | `6ae2b5744c6242d8e8445bc8d368ea73cf387900e94ecb2a977b1270f5bc1dbb` |
| Payer approves 200 ARRT hold (`add_context_rule`) | ok       | `c83bbd43cb1278b8217e8743d18522e5d54922b529bea2f046d8a132a82d4b6f` |
| Merchant captures 140                             | ok       | `60e1b7ec1aa322e8b194199219787fd2903b18c5f121bdd18eb2e32de7cf8d2f` |
| Merchant captures 61 more (60 left)               | rejected | none                                                               |
| Payer `execute` transfer 800 (free balance)       | ok       | `437f7b03f03d7403b033a35a3d080df6eb15d3abc93f9df3d819b999971e809b` |
| Payer `execute` transfer 1 below held             | rejected | none                                                               |
| Payer direct `transfer` while held                | rejected | none                                                               |
| Payer removes active hold rule                    | rejected | none                                                               |
| Merchant releases remaining 60                    | ok       | `7325e50bc050841a68a5a8a1ccca9fe03a77c3e599b32c5bd38faed8d20919ec` |
| Payer `execute` transfer 60 after release         | ok       | `8f904d4c086e1e44eb3003f184d9db16207b6aaf65994c303055f417b7533ace` |
| Payer removes released hold rule                  | ok       | `35a2c11de4948ede88eed4a0e326bf46c0c89e83343ba23b3a87c4a2cc9046de` |

Rejected steps fail in simulation with `Error(Auth, InvalidAction)`; the same signing path succeeds in the positive steps, so the rejections come from the policy. Unit tests pin the exact error per case.

## Decision

**GO for the primary (non-custodial policy) architecture**, 17 Dec 2026 (two days ahead of the 19 Dec deadline). The escrow fallback is not needed.

Constraints that follow:

1. Payer spending from an Arrha wallet goes through `execute` while holds exist.
2. Arrha wallets are created with the guard on the default rule; `approve` is disabled.
3. One policy contract with two roles (hold + guard) instead of two contracts: both roles need the same storage (held total), and it avoids a cross-contract read.
4. Merchant void is `ArrhaPolicy.release(account, rule_id)` signed by the merchant; the payer may delete the rule afterwards.

### Next

Rewrite the prototype as the production contract (`contracts/arrha-policy`) with events, full adversarial tests and the expiry scenario on testnet; wire it into the SDK and web app.
