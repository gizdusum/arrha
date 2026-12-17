# Threat model

Scope: the production contract `contracts/arrha-policy` installed on a Smart Account Kit 0.11.1 account (OpenZeppelin `stellar-accounts` 0.8.0). Design background: `docs/spike-results.md`. Known gaps that are not closed: `docs/LIMITATIONS.md`.

Tests live in `contracts/arrha-policy/src/test/`: `unit.rs` (policy called directly with crafted rules and contexts, exact `ArrhaError` per case) and `integration.rs` (real kit account wasm, real Stellar Asset Contract, real auth entries). Run `pnpm contracts:test`.

## Assets

- Payer funds held for a merchant.
- The guarantee a merchant relies on during an active hold.
- Payer funds that are not held (free balance).
- Fee-sponsor account balance (testnet; not part of this contract).

## Actors

- Payer: owner of the smart account; signs through the guarded `Default` rule (passkey in the app, a `Delegated` G-address in tests).
- Merchant: the only signer of a hold rule (`CallContract(token)`); captures with `token.transfer(account, merchant, x)` and voids with `ArrhaPolicy.release`.
- Another merchant, a third-party contract, anyone else.
- Token issuer (out of Arrha's control).

## How the pieces fit

- **Hold** = a context rule `CallContract(token)`, `valid_until` = expiry, single signer `Delegated(merchant)`, single policy `ArrhaPolicy` with `Hold { token, merchant, amount }`.
- **Guard** = `ArrhaPolicy` with `Guard { token }` on the payer's `Default` rule, installed in the account constructor.
- The OZ account runs every policy of the chosen rule inside `__check_auth`. On rules that carry a policy, the account does **not** check the rule's signers itself; the policies must.

## Invariants and the tests that cover them

### Merchant side

| # | Invariant | Enforced by | Tests |
|---|---|---|---|
| M1 | A capture never exceeds the approved amount, in total over partial captures. | `hold::enforce` (`OverCapture`) | unit `capture_over_amount`, `capture_sum_of_partials`; integration `over_capture_and_sum_of_partials_rejected`, `partial_capture_then_rest`; testnet step "captures 61 more" |
| M2 | No capture after expiry (`valid_until` inclusive, same as the OZ rule). | `Hold::status`, OZ rule expiry | unit `capture_after_expiry`; integration `capture_after_expiry_rejected`, `expiry_scenario`; testnet short-hold steps |
| M3 | Only the hold's merchant can capture, only to itself, only from this account, only with `transfer` on the held token, only positive amounts. | `hold::enforce` (`MerchantNotSigned`, `WrongCall`, `InvalidAmount`, `BadArgs`) | unit `capture_merchant_not_signed`, `capture_wrong_recipient`, `capture_wrong_from`, `capture_wrong_token_or_fn`, `capture_zero_or_negative`, `capture_malformed_args`; integration `other_merchant_cannot_use_rule`, `unsigned_capture_rejected`, `capture_to_wrong_recipient_rejected`, `zero_and_negative_capture_rejected` |
| M4 | A signed capture cannot be replayed. | Host nonces on the account's auth entry | integration `replayed_capture_rejected` |
| M5 | Only the merchant can release, and only once. | `hold::release` (`require_auth` of merchant, `HoldClosed`) | unit `release_needs_merchant_auth`, `release_twice`, `release_unknown_hold`; integration `merchant_release_frees_funds`, `non_merchant_cannot_release`, `payer_cannot_release_on_merchant_behalf_through_execute` |
| M6 | While a hold is active, the payer cannot spend below the held total. | `guard::token_call`: direct token calls rejected while anything is held (`BlockedWhileHeld`; a balance read there would be contract re-entry); `execute` checks `balance − amount ≥ held_total` (`BelowHeld`) | unit `guard_direct_transfer_blocked_while_held`, `guard_execute_transfer_against_free_balance`, `guard_execute_burn_against_free_balance`; integration `direct_transfer_blocked_while_held`, `direct_transfer_while_held_panics`, `execute_transfer_respects_held_total`, `execute_burn_respects_held_total`; testnet steps |
| M7 | Holds never reserve the same funds twice: a new hold needs `balance ≥ held_total + amount`. Without this the payer could open a hold to an address they control and capture funds held for another merchant (each hold limits only its own captures). Found in review of the WIP contract, 17 Dec. | `hold::install` (`InsufficientFunds`) | unit `hold_install_only_against_free_balance`; integration `self_hold_cannot_drain_held_funds`, `hold_over_free_balance_rejected`, `merchant_capture_ignores_held_total_of_other_holds`; testnet step "self-hold over held funds" |
| M8 | `approve` is never allowed (an allowance could be spent later with only the spender's auth). | `guard::token_call` (`Forbidden`) | unit `guard_approve_always_forbidden`; integration `approve_blocked_with_and_without_hold` |
| M9 | A third-party contract cannot move held funds on the payer's behalf. | Nested `token.transfer(from = account)` needs the account's auth again and hits the guard as a direct token call; `execute` into another contract cannot re-enter the account. | integration `drain_through_third_party_contract_rejected`, `drain_through_third_party_contract_panics` (diagnostic shows `Error(Contract, #11)`), control `drain_through_third_party_contract_control_without_hold`, `execute_into_third_party_contract_keeps_held_funds` |
| M10 | The payer cannot fake a capture by calling the policy (`enforce` trusts its arguments). | `guard::check_call`: any payer call to the policy, direct or through `execute`, is `Forbidden`; `enforce` also requires the account's own auth | unit `guard_direct_policy_call_forbidden`, `guard_execute_into_policy_forbidden`; integration `payer_cannot_fake_capture_by_calling_policy_directly`, `payer_cannot_fake_capture_through_execute` |
| M11 | No change at all to an active hold rule: no removal, no new expiry, no policy or signer added or removed. | `guard::self_call` (`BlockedWhileHeld`) | unit `guard_every_change_to_active_hold_rule_blocked`; integration `payer_cannot_remove_active_hold_rule`, `payer_cannot_shorten_hold`, `payer_cannot_change_active_hold_rule_signers_or_policies`, `payer_cannot_pick_hold_rule_for_self_calls` |
| M12 | A closed hold rule can only be deleted. Removing its policy and adding the payer as signer would leave an unguarded `CallContract(token)` rule that drains other holds. Found in review, 17 Dec. | `guard::self_call` (`Forbidden`) | unit `guard_closed_hold_rule_can_only_be_removed`; integration `closed_hold_rule_cannot_be_turned_into_unguarded_rule` |
| M13 | Every new rule carries only the Arrha policy, and the policy accepts only a well-formed hold (right type, only the merchant as signer, only this policy, positive amount, expiry within 31 days, guarded token, not the account itself) or rejects a second guard. | `guard::self_call` (`Forbidden`), `hold::install` / `guard::install` | unit `guard_add_rule_only_with_arrha_policy`, `hold_install_*`, `guard_install_twice_rejected`; integration `payer_cannot_add_unguarded_rule`, `malformed_holds_rejected_by_install` |
| M14 | The guard is permanent: its rule and policy cannot be removed, its last signer cannot be removed, and its expiry cannot change while anything is held. If it could be removed while nothing is held, the payer could add unguarded rules, reinstall the guard and later open holds a merchant would wrongly trust. | `guard::self_call` (`Forbidden` / `BlockedWhileHeld`) | unit `guard_rule_is_permanent`, `guard_rule_changes_while_held`; integration `payer_cannot_remove_guard`; testnet step "removes the guard rule" |
| M15 | The account code cannot be replaced (new code might skip policies). | `guard::self_call` (`Forbidden`) | unit `guard_upgrade_forbidden`; integration `payer_cannot_upgrade` |
| M16 | Many concurrent holds stay correct and within budget. Max 14 stored holds per account. Worst case with the release wasm, 14 holds: payer `execute` ≈ 4.3M CPU instructions / 3.9 MB, merchant capture ≈ 2.3M (limit 100M / 40 MB); see `docs/testnet.md`. | `storage::add_hold_id` (`TooManyHolds`) | unit `hold_install_15th_rejected`, `get_holds_and_held_total`; integration `fourteen_concurrent_holds_and_budget`, `fourteen_holds_budget_with_release_wasm` |

### Payer side

| # | Invariant | Enforced by | Tests |
|---|---|---|---|
| P1 | Only the payer's signers can use the payer's rule. The OZ account skips its signer check on rules with policies, so the guard requires every signer of the rule (the same meaning as a rule without policies) and rejects a rule with no signers. **Found in review of the WIP contract, 17 Dec: the spike and the WIP guard did not check signers, so anyone could spend an account's free balance or open holds against it.** The spike deployment is superseded (`docs/testnet.md`). | `guard::enforce` (`Unauthorized`) | unit `guard_requires_payer_signature`; integration `unsigned_payer_rule_rejected` (fails without the fix), `payer_adding_signer_to_default_rule_allowed`; testnet step "unsigned execute through payer rule" |
| P2 | Free funds stay free: payer spends anything above the held total; after release or expiry everything is spendable, directly or through `execute`, and the rule can be removed. | `held_total` counts only active holds | integration `release_then_spend_and_cleanup`, `expiry_scenario`, `direct_transfer_without_hold_ok`; testnet release and expiry steps |
| P3 | The payer may make their own rule stricter (add signers, add policies, remove other policies). | `guard::self_call` | unit `guard_rule_changes_while_held`; integration `payer_adding_signer_to_default_rule_allowed` |
| P4 | Hold and guard entries do not expire before the hold does. Entries are extended to 33 days on every read and write (longest hold: 31 days). Archived entries are restored automatically when touched. | `storage` TTL extension | unit `ttl_extended_on_write_and_read` |
| P5 | Events let merchants and wallets follow holds: `hold_created`, `hold_captured`, `hold_released`, `guard_installed`, `guard_removed` (only reachable if the account bypasses its own policies). | `events.rs` | unit `guard_install_emits_event`, `hold_install_valid_emits_event`, `capture_partial_emits_event`, `release_emits_event_and_frees`, `uninstall_guard_removes_record_and_emits_event`; integration `hold_created_event_from_real_account` |
| P6 | Every rejection is a named error, and every error code is raised by at least one test. | `error.rs`; `panic_with_error!` only | unit `every_error_variant_is_covered` (lists each variant with the tests that raise it) |

## Not closed (see `docs/LIMITATIONS.md`)

- Token issuer clawback or freeze.
- Accounts where the guard was added after creation (pre-existing allowances or rules). Merchants must check that the account is an Arrha wallet: kit wasm hash, guard on rule 0, no other rules than holds.
- Fee sponsor (fail-closed signing, fee ceiling, rate limit) is not part of this contract and not built yet.
- No external audit.
