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

## Results

| Question | Answer | Evidence (tx hash / test) | Date |
|---|---|---|---|
| Q1 merchant capture via rule | pending | | |
| Q2 guard reads balance | pending | | |
| Q3 guard blocks rule removal | pending | | |
| Q4 other drain paths | pending | | |
| Q5 kit compatibility | pending | | |

## Decision

Pending (due 19 Dec 2026).
