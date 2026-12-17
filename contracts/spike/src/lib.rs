//! Spike only (17–19 Dec 2026). Not production code.
//!
//! One policy contract with two roles, installed on an OpenZeppelin smart account:
//! - **Hold role**: installed on a `CallContract(token)` rule whose only signer is the
//!   merchant. Lets the merchant `transfer` from the account to itself, up to the held
//!   amount, until the rule's `valid_until`.
//! - **Guard role**: installed on the payer's `Default` rule. Rejects payer actions that
//!   would break an active hold: moving funds below the held total, approving spenders,
//!   removing/loosening hold rules or the guard, upgrading the account.
#![no_std]

use soroban_sdk::{
    auth::{Context, ContractContext},
    contract, contracterror, contractimpl, contracttype, panic_with_error, symbol_short,
    token::TokenClient,
    Address, Env, Map, Symbol, TryFromVal, Val, Vec,
};
use stellar_accounts::{
    policies::Policy,
    smart_account::{ContextRule, ContextRuleType, Signer},
};

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq)]
#[repr(u32)]
pub enum ArrhaError {
    NotInstalled = 1,
    BadInstall = 2,
    WrongContext = 3,
    MerchantNotSigned = 4,
    OverCapture = 5,
    HoldClosed = 6,
    BadAmount = 7,
    BelowHeld = 8,
    BlockedWhileHeld = 9,
    BadArgs = 10,
}

#[contracttype]
#[derive(Clone, Debug)]
pub struct HoldParams {
    pub token: Address,
    pub merchant: Address,
    pub amount: i128,
}

#[contracttype]
#[derive(Clone, Debug)]
pub struct GuardParams {
    pub token: Address,
}

#[contracttype]
#[derive(Clone, Debug)]
pub enum InstallParams {
    Hold(HoldParams),
    Guard(GuardParams),
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Hold {
    pub token: Address,
    pub merchant: Address,
    pub authorized: i128,
    pub captured: i128,
    pub valid_until: u32,
    pub released: bool,
}

#[contracttype]
#[derive(Clone, Debug)]
pub struct Guard {
    pub token: Address,
    pub rule_id: u32,
}

#[contracttype]
enum Key {
    Hold(Address, u32),
    Holds(Address),
    Guard(Address),
}

#[contract]
pub struct ArrhaPolicy;

fn holds_of(e: &Env, account: &Address) -> Vec<u32> {
    e.storage()
        .persistent()
        .get(&Key::Holds(account.clone()))
        .unwrap_or(Vec::new(e))
}

fn is_active(e: &Env, h: &Hold) -> bool {
    !h.released && h.captured < h.authorized && h.valid_until >= e.ledger().sequence()
}

fn held_total(e: &Env, account: &Address) -> i128 {
    let mut total = 0i128;
    for id in holds_of(e, account).iter() {
        if let Some(h) = e
            .storage()
            .persistent()
            .get::<_, Hold>(&Key::Hold(account.clone(), id))
        {
            if is_active(e, &h) {
                total += h.authorized - h.captured;
            }
        }
    }
    total
}

fn active_hold(e: &Env, account: &Address, rule_id: u32) -> bool {
    e.storage()
        .persistent()
        .get::<_, Hold>(&Key::Hold(account.clone(), rule_id))
        .map(|h| is_active(e, &h))
        .unwrap_or(false)
}

fn arg<T: TryFromVal<Env, Val>>(e: &Env, args: &Vec<Val>, i: u32) -> T {
    let v = args
        .get(i)
        .unwrap_or_else(|| panic_with_error!(e, ArrhaError::BadArgs));
    T::try_from_val(e, &v).unwrap_or_else(|_| panic_with_error!(e, ArrhaError::BadArgs))
}

/// Guard check for a token call made with the payer's authority.
/// `read_balance` is false when the token contract is already on the call stack
/// (direct `token.transfer` path), where a balance read would be contract re-entry.
fn guard_token_call(
    e: &Env,
    account: &Address,
    token: &Address,
    fn_name: &Symbol,
    args: &Vec<Val>,
    read_balance: bool,
) {
    // Allowances are never allowed: an allowance granted while no hold is active could
    // later be used with transfer_from (spender's auth only) to drain held funds.
    if *fn_name == symbol_short!("approve") {
        panic_with_error!(e, ArrhaError::BlockedWhileHeld);
    }
    let held = held_total(e, account);
    if held == 0 {
        return;
    }
    if *fn_name == symbol_short!("transfer") || *fn_name == symbol_short!("burn") {
        let from: Address = arg(e, args, 0);
        if from != *account {
            return;
        }
        if !read_balance {
            // Direct token call: the token is on the call stack, so reading the balance
            // here is contract re-entry. Payers spend through `execute` while holds exist.
            panic_with_error!(e, ArrhaError::BelowHeld);
        }
        let amount: i128 = arg(
            e,
            args,
            if *fn_name == symbol_short!("burn") {
                1
            } else {
                2
            },
        );
        let balance = TokenClient::new(e, token).balance(account);
        if balance - amount < held {
            panic_with_error!(e, ArrhaError::BelowHeld);
        }
    }
}

fn guard_self_call(e: &Env, account: &Address, guard: &Guard, fn_name: &Symbol, args: &Vec<Val>) {
    let any_held = held_total(e, account) > 0;
    let name = fn_name.clone();
    // Calls that target a specific rule id as first argument.
    let rule_targeting = [
        Symbol::new(e, "remove_context_rule"),
        Symbol::new(e, "update_context_rule_valid_until"),
        Symbol::new(e, "remove_policy"),
        Symbol::new(e, "remove_signer"),
        Symbol::new(e, "add_signer"),
        Symbol::new(e, "batch_add_signer"),
    ];
    if rule_targeting.contains(&name) {
        let rule_id: u32 = arg(e, args, 0);
        let touches_guard = rule_id == guard.rule_id
            && name != Symbol::new(e, "add_signer")
            && name != Symbol::new(e, "batch_add_signer");
        if (touches_guard && any_held) || active_hold(e, account, rule_id) {
            panic_with_error!(e, ArrhaError::BlockedWhileHeld);
        }
        return;
    }
    if name == Symbol::new(e, "upgrade") && any_held {
        panic_with_error!(e, ArrhaError::BlockedWhileHeld);
    }
    if name == Symbol::new(e, "add_context_rule") {
        // Only allow new rules that carry this policy (i.e. new holds, validated in install).
        let policies: Map<Address, Val> = arg(e, args, 4);
        if !(policies.len() == 1 && policies.contains_key(e.current_contract_address())) {
            panic_with_error!(e, ArrhaError::BlockedWhileHeld);
        }
    }
    if name == Symbol::new(e, "execute") {
        let target: Address = arg(e, args, 0);
        let target_fn: Symbol = arg(e, args, 1);
        let target_args: Vec<Val> = arg(e, args, 2);
        if target == e.current_contract_address() {
            panic_with_error!(e, ArrhaError::BlockedWhileHeld);
        }
        if target == guard.token {
            guard_token_call(e, account, &guard.token, &target_fn, &target_args, true);
        } else if target == *account {
            guard_self_call(e, account, guard, &target_fn, &target_args);
        }
    }
}

#[contractimpl]
impl Policy for ArrhaPolicy {
    type AccountParams = InstallParams;

    fn enforce(
        e: &Env,
        context: Context,
        authenticated_signers: Vec<Signer>,
        context_rule: ContextRule,
        smart_account: Address,
    ) {
        smart_account.require_auth();
        let key = Key::Hold(smart_account.clone(), context_rule.id);
        if let Some(mut h) = e.storage().persistent().get::<_, Hold>(&key) {
            // ---- Hold role: merchant capture ----
            if !authenticated_signers.contains(Signer::Delegated(h.merchant.clone())) {
                panic_with_error!(e, ArrhaError::MerchantNotSigned);
            }
            if h.released || h.valid_until < e.ledger().sequence() {
                panic_with_error!(e, ArrhaError::HoldClosed);
            }
            let Context::Contract(ContractContext {
                contract,
                fn_name,
                args,
            }) = context
            else {
                panic_with_error!(e, ArrhaError::WrongContext)
            };
            if contract != h.token || fn_name != symbol_short!("transfer") {
                panic_with_error!(e, ArrhaError::WrongContext);
            }
            let from: Address = arg(e, &args, 0);
            let to: Address = arg(e, &args, 1);
            let amount: i128 = arg(e, &args, 2);
            if from != smart_account || to != h.merchant {
                panic_with_error!(e, ArrhaError::WrongContext);
            }
            if amount <= 0 {
                panic_with_error!(e, ArrhaError::BadAmount);
            }
            if h.captured + amount > h.authorized {
                panic_with_error!(e, ArrhaError::OverCapture);
            }
            h.captured += amount;
            e.storage().persistent().set(&key, &h);
            return;
        }

        let guard: Guard = e
            .storage()
            .persistent()
            .get(&Key::Guard(smart_account.clone()))
            .unwrap_or_else(|| panic_with_error!(e, ArrhaError::NotInstalled));
        if guard.rule_id != context_rule.id {
            panic_with_error!(e, ArrhaError::NotInstalled);
        }
        // ---- Guard role: payer's own actions ----
        if let Context::Contract(ContractContext {
            contract,
            fn_name,
            args,
        }) = context
        {
            // The payer must never call this policy directly: `enforce` trusts its
            // arguments (signers, context), so a direct call could fake a capture.
            if contract == e.current_contract_address() {
                panic_with_error!(e, ArrhaError::BlockedWhileHeld);
            }
            if contract == guard.token {
                guard_token_call(e, &smart_account, &guard.token, &fn_name, &args, false);
            } else if contract == smart_account {
                guard_self_call(e, &smart_account, &guard, &fn_name, &args);
            }
        }
    }

    fn install(e: &Env, params: InstallParams, context_rule: ContextRule, smart_account: Address) {
        smart_account.require_auth();
        match params {
            InstallParams::Hold(p) => {
                // A hold is only meaningful while the payer's rule is guarded.
                if !e
                    .storage()
                    .persistent()
                    .has(&Key::Guard(smart_account.clone()))
                {
                    panic_with_error!(e, ArrhaError::BadInstall);
                }
                let only_merchant = context_rule.signers.len() == 1
                    && context_rule.signers.get_unchecked(0)
                        == Signer::Delegated(p.merchant.clone());
                let Some(valid_until) = context_rule.valid_until else {
                    panic_with_error!(e, ArrhaError::BadInstall)
                };
                if context_rule.context_type != ContextRuleType::CallContract(p.token.clone())
                    || !only_merchant
                    || p.amount <= 0
                {
                    panic_with_error!(e, ArrhaError::BadInstall);
                }
                let h = Hold {
                    token: p.token,
                    merchant: p.merchant,
                    authorized: p.amount,
                    captured: 0,
                    valid_until,
                    released: false,
                };
                e.storage()
                    .persistent()
                    .set(&Key::Hold(smart_account.clone(), context_rule.id), &h);
                let mut ids = holds_of(e, &smart_account);
                ids.push_back(context_rule.id);
                e.storage()
                    .persistent()
                    .set(&Key::Holds(smart_account), &ids);
            }
            InstallParams::Guard(p) => {
                if context_rule.context_type != ContextRuleType::Default {
                    panic_with_error!(e, ArrhaError::BadInstall);
                }
                e.storage().persistent().set(
                    &Key::Guard(smart_account),
                    &Guard {
                        token: p.token,
                        rule_id: context_rule.id,
                    },
                );
            }
        }
    }

    fn uninstall(e: &Env, context_rule: ContextRule, smart_account: Address) {
        smart_account.require_auth();
        // Note: the account calls this with try_uninstall, so a panic here cannot block removal.
        let gk = Key::Guard(smart_account.clone());
        if let Some(g) = e.storage().persistent().get::<_, Guard>(&gk) {
            if g.rule_id == context_rule.id {
                e.storage().persistent().remove(&gk);
            }
        }
        e.storage()
            .persistent()
            .remove(&Key::Hold(smart_account, context_rule.id));
    }
}

#[contractimpl]
impl ArrhaPolicy {
    /// Merchant voids the remaining hold.
    pub fn release(e: &Env, smart_account: Address, rule_id: u32) {
        let key = Key::Hold(smart_account, rule_id);
        let mut h: Hold = e
            .storage()
            .persistent()
            .get(&key)
            .unwrap_or_else(|| panic_with_error!(e, ArrhaError::NotInstalled));
        h.merchant.require_auth();
        h.released = true;
        e.storage().persistent().set(&key, &h);
    }

    pub fn get_hold(e: &Env, smart_account: Address, rule_id: u32) -> Option<Hold> {
        e.storage()
            .persistent()
            .get(&Key::Hold(smart_account, rule_id))
    }

    pub fn held_total(e: &Env, smart_account: Address) -> i128 {
        held_total(e, &smart_account)
    }
}

#[cfg(test)]
mod test;
