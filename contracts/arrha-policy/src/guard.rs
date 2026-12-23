use soroban_sdk::{
    auth::{Context, ContractContext},
    panic_with_error, symbol_short,
    token::TokenClient,
    Address, Env, Map, Symbol, Val, Vec,
};
use stellar_accounts::smart_account::{ContextRule, ContextRuleType, Signer};

use crate::{
    error::ArrhaError,
    events::{GuardInstalled, GuardRemoved},
    hold::arg,
    storage::{self, Guard, GuardParams, HoldStatus, GUARD_RULE_ID},
};

/// Records the guard on the payer's `Default` rule (one per account).
pub fn install(e: &Env, p: GuardParams, rule: &ContextRule, account: &Address) {
    if rule.context_type != ContextRuleType::Default {
        panic_with_error!(e, ArrhaError::InvalidInstall);
    }
    if storage::get_guard(e, account).is_some() {
        panic_with_error!(e, ArrhaError::GuardExists);
    }
    // The account constructor creates the payer's rule first, as id 0. A guard on any
    // other rule was added later, to an account that may already have unguarded rules
    // or allowances.
    if rule.id != GUARD_RULE_ID {
        panic_with_error!(e, ArrhaError::InvalidInstall);
    }
    storage::set_guard(
        e,
        account,
        &Guard {
            token: p.token.clone(),
            rule_id: rule.id,
        },
    );
    GuardInstalled {
        account: account.clone(),
        rule_id: rule.id,
        token: p.token,
    }
    .publish(e);
}

/// Called with `try_uninstall` by the account, so this cannot veto removal: the veto
/// happens in [`enforce`] when the removal call is authorized.
pub fn uninstall(e: &Env, rule_id: u32, account: &Address) {
    if let Some(g) = storage::get_guard(e, account) {
        if g.rule_id == rule_id {
            storage::remove_guard(e, account);
            GuardRemoved {
                account: account.clone(),
                rule_id,
            }
            .publish(e);
        }
    }
}

/// Payer's own action, authorized through the guarded default rule.
pub fn enforce(
    e: &Env,
    guard: &Guard,
    context: Context,
    authenticated_signers: &Vec<Signer>,
    rule: &ContextRule,
    account: &Address,
) {
    // The OZ account skips its own signer check on rules that carry a policy and leaves
    // it to the policies. Keep the account's normal meaning: every signer of the rule
    // must have authenticated. An empty signer list would authorize anyone.
    if rule.signers.is_empty() || authenticated_signers.len() != rule.signers.len() {
        panic_with_error!(e, ArrhaError::Unauthorized);
    }
    for s in rule.signers.iter() {
        if !authenticated_signers.contains(s) {
            panic_with_error!(e, ArrhaError::Unauthorized);
        }
    }
    let Context::Contract(ContractContext {
        contract,
        fn_name,
        args,
    }) = context
    else {
        // Contract creation by the payer cannot move the held token.
        return;
    };
    check_call(e, guard, rule, account, &contract, &fn_name, &args, false);
}

#[allow(clippy::too_many_arguments)]
fn check_call(
    e: &Env,
    guard: &Guard,
    rule: &ContextRule,
    account: &Address,
    contract: &Address,
    fn_name: &Symbol,
    args: &Vec<Val>,
    via_execute: bool,
) {
    // `enforce` trusts its arguments, so the payer must never reach this policy
    // directly; otherwise a fake "capture" could zero the held total.
    if *contract == e.current_contract_address() {
        panic_with_error!(e, ArrhaError::Forbidden);
    }
    if *contract == guard.token {
        token_call(e, guard, account, fn_name, args, via_execute);
    } else if *contract == *account {
        // Through `execute` this would be contract re-entry and fail anyway; checking
        // it the same way keeps the guard fail-closed if that ever changes.
        self_call(e, guard, rule, account, fn_name, args);
    }
    // Any other contract: it can only move this account's tokens through a nested
    // `token.transfer(from = account)`, which needs the account's auth again and comes
    // back here as a token context.
}

fn token_call(
    e: &Env,
    guard: &Guard,
    account: &Address,
    fn_name: &Symbol,
    args: &Vec<Val>,
    via_execute: bool,
) {
    // An allowance granted at any time could later be spent with `transfer_from`,
    // which needs only the spender's auth.
    if *fn_name == symbol_short!("approve") {
        panic_with_error!(e, ArrhaError::Forbidden);
    }
    let amount_index = if *fn_name == symbol_short!("transfer") {
        2
    } else if *fn_name == symbol_short!("burn") {
        1
    } else {
        // transfer_from / burn_from (account as spender of someone else's allowance),
        // balance, etc. do not move this account's own balance.
        return;
    };
    let from: Address = arg(e, args, 0);
    if from != *account {
        return;
    }
    let amount: i128 = arg(e, args, amount_index);
    if amount < 0 {
        panic_with_error!(e, ArrhaError::InvalidAmount);
    }
    let held = storage::held_total(e, account);
    if held > 0 {
        if !via_execute {
            // Direct token call: the token is on the call stack, so reading the balance
            // here would be contract re-entry. Spend through `execute` while holds exist.
            panic_with_error!(e, ArrhaError::BlockedWhileHeld);
        }
        // Spends approved earlier in this ledger may not have run yet: other contexts
        // of the same auth entry are checked before any of them executes.
        let balance = TokenClient::new(e, &guard.token).balance(account);
        let after = balance
            .checked_sub(storage::pending_outflow(e, account))
            .and_then(|b| b.checked_sub(amount))
            .unwrap_or_else(|| panic_with_error!(e, ArrhaError::Overflow));
        if after < held {
            panic_with_error!(e, ArrhaError::BelowHeld);
        }
    }
    // Recorded even with nothing held, so a hold installed later in the same
    // transaction cannot reserve funds this spend is about to move.
    storage::add_outflow(e, account, amount);
}

fn self_call(
    e: &Env,
    guard: &Guard,
    rule: &ContextRule,
    account: &Address,
    fn_name: &Symbol,
    args: &Vec<Val>,
) {
    let name = fn_name.clone();
    let is = |s: &str| name == Symbol::new(e, s);

    // An allowlist of the kit account's entry points that need its own authorization
    // (OZ stellar-accounts 0.8.0). Whatever is not named below is refused: `upgrade` (new
    // code might not run policies at all), and any function this policy does not know.
    // Read-only getters never ask for the account's authorization, so they never get here.
    if is("add_context_rule") {
        // An extra rule without this policy would be a way around the guard. With it,
        // `install` accepts only a well-formed hold (a second guard is rejected).
        let policies: Map<Address, Val> = arg(e, args, 4);
        if !(policies.len() == 1 && policies.contains_key(e.current_contract_address())) {
            panic_with_error!(e, ArrhaError::Forbidden);
        }
        return;
    }
    if is("execute") {
        let target: Address = arg(e, args, 0);
        let target_fn: Symbol = arg(e, args, 1);
        let target_args: Vec<Val> = arg(e, args, 2);
        check_call(
            e,
            guard,
            rule,
            account,
            &target,
            &target_fn,
            &target_args,
            true,
        );
        return;
    }
    let rename = is("update_context_rule_name");
    let changes_rule = rename
        || is("remove_context_rule")
        || is("update_context_rule_valid_until")
        || is("remove_policy")
        || is("add_policy")
        || is("remove_signer")
        || is("add_signer")
        || is("batch_add_signer");
    if !changes_rule {
        panic_with_error!(e, ArrhaError::Forbidden);
    }
    let rule_id: u32 = arg(e, args, 0);

    if let Some(h) = storage::get_hold(e, account, rule_id) {
        if rename {
            // A name cannot weaken a hold.
            return;
        }
        if h.status(e) == HoldStatus::Active {
            // No changes at all to an active hold rule: an added policy could block
            // capture, a removed signer could lock the merchant out.
            panic_with_error!(e, ArrhaError::BlockedWhileHeld);
        }
        // A closed hold rule may only be deleted. Removing its policy and adding the
        // payer as signer would leave an unguarded `CallContract(token)` rule.
        if !is("remove_context_rule") {
            panic_with_error!(e, ArrhaError::Forbidden);
        }
        return;
    }

    // A rule id that is neither the guard nor a stored hold is refused, even though no
    // such rule exists right now. Every context of an auth entry is checked before any of
    // them runs, and rule ids are predictable: an earlier call of the same entry may be
    // about to create that very rule. Letting it through would strip the policy from a
    // fresh hold rule and leave an unguarded one (audit 4, F1).
    if rule_id != guard.rule_id {
        panic_with_error!(e, ArrhaError::Forbidden);
    }

    // The guard rule is permanent: if the guard could be removed while nothing is held, the
    // payer could add unguarded rules, reinstall the guard and later open holds that a
    // merchant would wrongly trust. It can never get an expiry either, which would lock the
    // payer out once it passes. So `remove_context_rule` and
    // `update_context_rule_valid_until` fall through to the refusal at the end.
    let allowed = if is("remove_policy") {
        is_other_policy(e, rule, arg(e, args, 1))
    } else if is("remove_signer") {
        may_remove_signer(e, rule, account, arg(e, args, 1))
    } else {
        // More signers or policies only make the payer's rule stricter.
        rename || is("add_signer") || is("batch_add_signer") || is("add_policy")
    };
    if !allowed {
        panic_with_error!(e, ArrhaError::Forbidden);
    }
}

/// Whether `policy_id` is on the guard rule now and is not this contract. An id that is not
/// on the rule yet is refused like an unknown rule id. `rule` is the rule being enforced,
/// i.e. the guard rule itself.
fn is_other_policy(e: &Env, rule: &ContextRule, policy_id: u32) -> bool {
    let me = e.current_contract_address();
    let mut policies = rule.policies.iter();
    for id in rule.policy_ids.iter() {
        let policy = policies.next();
        if id == policy_id {
            // A policy id with no matching address is malformed: treat it as the guard.
            return policy.is_some_and(|p| p != me);
        }
    }
    false
}

/// Whether a signer may leave the guard rule. Without a signer the wallet would be locked
/// for good, so the last one stays. `rule` is what the rule looks like before anything in
/// this auth entry runs, so two removals would each see the other's signer still there:
/// only one is approved per ledger, and it needs two signers to start with.
fn may_remove_signer(e: &Env, rule: &ContextRule, account: &Address, signer_id: u32) -> bool {
    rule.signers.len() > 1
        && rule.signer_ids.contains(signer_id)
        && storage::claim_signer_removal(e, account)
}
