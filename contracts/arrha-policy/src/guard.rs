use soroban_sdk::{
    auth::{Context, ContractContext},
    panic_with_error, symbol_short, token::TokenClient, Address, Env, Map, Symbol, Val, Vec,
};
use stellar_accounts::smart_account::{ContextRule, ContextRuleType};

use crate::{
    error::ArrhaError,
    events::{GuardInstalled, GuardRemoved},
    hold::arg,
    storage::{self, Guard, GuardParams, HoldStatus},
};

pub fn install(e: &Env, p: GuardParams, rule: &ContextRule, account: &Address) {
    if rule.context_type != ContextRuleType::Default {
        panic_with_error!(e, ArrhaError::InvalidInstall);
    }
    if storage::get_guard(e, account).is_some() {
        panic_with_error!(e, ArrhaError::GuardExists);
    }
    storage::set_guard(e, account, &Guard { token: p.token.clone(), rule_id: rule.id });
    GuardInstalled { account: account.clone(), rule_id: rule.id, token: p.token }.publish(e);
}

/// Called with `try_uninstall` by the account, so this cannot veto removal: the veto
/// happens in [`enforce`] when the removal call is authorized.
pub fn uninstall(e: &Env, rule_id: u32, account: &Address) {
    if let Some(g) = storage::get_guard(e, account) {
        if g.rule_id == rule_id {
            storage::remove_guard(e, account);
            GuardRemoved { account: account.clone(), rule_id }.publish(e);
        }
    }
}

/// Payer's own action, authorized through the guarded default rule.
pub fn enforce(e: &Env, guard: &Guard, context: Context, account: &Address) {
    let Context::Contract(ContractContext { contract, fn_name, args }) = context else {
        // Contract creation by the payer cannot move the held token.
        return;
    };
    check_call(e, guard, account, &contract, &fn_name, &args, false);
}

fn check_call(
    e: &Env,
    guard: &Guard,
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
        self_call(e, guard, account, fn_name, args);
    }
    // Any other contract: it can only move this account's tokens through a nested
    // `token.transfer(from = account)`, which needs the account's auth again and comes
    // back here as a token context.
}

fn token_call(e: &Env, guard: &Guard, account: &Address, fn_name: &Symbol, args: &Vec<Val>, via_execute: bool) {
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
    let held = storage::held_total(e, account);
    if held == 0 {
        return;
    }
    if !via_execute {
        // Direct token call: the token is on the call stack, so reading the balance
        // here would be contract re-entry. Spend through `execute` while holds exist.
        panic_with_error!(e, ArrhaError::BlockedWhileHeld);
    }
    let amount: i128 = arg(e, args, amount_index);
    if amount < 0 {
        panic_with_error!(e, ArrhaError::InvalidAmount);
    }
    let balance = TokenClient::new(e, &guard.token).balance(account);
    let after = balance.checked_sub(amount).unwrap_or_else(|| panic_with_error!(e, ArrhaError::BelowHeld));
    if after < held {
        panic_with_error!(e, ArrhaError::BelowHeld);
    }
}

fn active_hold(e: &Env, account: &Address, rule_id: u32) -> bool {
    storage::get_hold(e, account, rule_id).map(|h| h.status(e) == HoldStatus::Active).unwrap_or(false)
}

fn self_call(e: &Env, guard: &Guard, account: &Address, fn_name: &Symbol, args: &Vec<Val>) {
    let name = fn_name.clone();
    let is = |s: &str| name == Symbol::new(e, s);

    if is("upgrade") {
        // New account code might not run policies at all.
        panic_with_error!(e, ArrhaError::Forbidden);
    }
    if is("add_context_rule") {
        // An extra rule without this policy would be a way around the guard.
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
        check_call(e, guard, account, &target, &target_fn, &target_args, true);
        return;
    }
    let targets_rule = is("remove_context_rule")
        || is("update_context_rule_valid_until")
        || is("remove_policy")
        || is("add_policy")
        || is("remove_signer")
        || is("add_signer")
        || is("batch_add_signer");
    if targets_rule {
        let rule_id: u32 = arg(e, args, 0);
        if active_hold(e, account, rule_id) {
            // No changes at all to an active hold rule: an added policy could block
            // capture, a removed signer could lock the merchant out.
            panic_with_error!(e, ArrhaError::BlockedWhileHeld);
        }
        let weakens_guard = rule_id == guard.rule_id
            && (is("remove_context_rule") || is("remove_policy") || is("update_context_rule_valid_until"));
        if weakens_guard && storage::held_total(e, account) > 0 {
            panic_with_error!(e, ArrhaError::BlockedWhileHeld);
        }
    }
    // Everything else (rule names, read-only getters, signers on the guarded default
    // rule) cannot weaken a hold.
}
