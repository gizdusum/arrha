use soroban_sdk::{
    auth::{Context, ContractContext},
    panic_with_error, symbol_short, Address, Env, TryFromVal, Val, Vec,
};
use stellar_accounts::smart_account::{ContextRule, ContextRuleType, Signer};

use crate::{
    error::ArrhaError,
    events::{HoldCaptured, HoldCreated, HoldReleased},
    storage::{self, Hold, HoldParams, HoldStatus, MAX_HOLD_LEDGERS},
};

pub(crate) fn arg<T: TryFromVal<Env, Val>>(e: &Env, args: &Vec<Val>, i: u32) -> T {
    let v = args.get(i).unwrap_or_else(|| panic_with_error!(e, ArrhaError::BadArgs));
    T::try_from_val(e, &v).unwrap_or_else(|_| panic_with_error!(e, ArrhaError::BadArgs))
}

pub fn install(e: &Env, p: HoldParams, rule: &ContextRule, account: &Address) {
    // A hold without the guard gives the merchant no guarantee.
    if storage::get_guard(e, account).is_none() {
        panic_with_error!(e, ArrhaError::GuardMissing);
    }
    if rule.context_type != ContextRuleType::CallContract(p.token.clone()) {
        panic_with_error!(e, ArrhaError::InvalidInstall);
    }
    let only_merchant =
        rule.signers.len() == 1 && rule.signers.get_unchecked(0) == Signer::Delegated(p.merchant.clone());
    if !only_merchant || p.merchant == *account || p.token == *account {
        panic_with_error!(e, ArrhaError::InvalidInstall);
    }
    // The hold policy must be the only policy on the rule, so nothing else can loosen it.
    if rule.policies.len() != 1 {
        panic_with_error!(e, ArrhaError::InvalidInstall);
    }
    if p.amount <= 0 {
        panic_with_error!(e, ArrhaError::InvalidAmount);
    }
    let now = e.ledger().sequence();
    let valid_until = rule.valid_until.unwrap_or_else(|| panic_with_error!(e, ArrhaError::InvalidDuration));
    if valid_until <= now || valid_until - now > MAX_HOLD_LEDGERS {
        panic_with_error!(e, ArrhaError::InvalidDuration);
    }
    if storage::get_hold(e, account, rule.id).is_some() {
        panic_with_error!(e, ArrhaError::InvalidInstall);
    }
    let hold = Hold {
        rule_id: rule.id,
        token: p.token.clone(),
        merchant: p.merchant.clone(),
        authorized: p.amount,
        captured: 0,
        valid_until,
        released: false,
    };
    storage::set_hold(e, account, &hold);
    storage::add_hold_id(e, account, rule.id);
    HoldCreated {
        account: account.clone(),
        merchant: p.merchant,
        rule_id: rule.id,
        token: p.token,
        amount: p.amount,
        valid_until,
    }
    .publish(e);
}

/// Merchant capture: `token.transfer(account, merchant, amount)` authorized through
/// the hold rule.
pub fn enforce(
    e: &Env,
    mut hold: Hold,
    context: Context,
    authenticated_signers: &Vec<Signer>,
    account: &Address,
) {
    if !authenticated_signers.contains(Signer::Delegated(hold.merchant.clone())) {
        panic_with_error!(e, ArrhaError::MerchantNotSigned);
    }
    if hold.status(e) != HoldStatus::Active {
        panic_with_error!(e, ArrhaError::HoldClosed);
    }
    let Context::Contract(ContractContext { contract, fn_name, args }) = context else {
        panic_with_error!(e, ArrhaError::WrongCall)
    };
    if contract != hold.token || fn_name != symbol_short!("transfer") || args.len() != 3 {
        panic_with_error!(e, ArrhaError::WrongCall);
    }
    let from: Address = arg(e, &args, 0);
    let to: Address = arg(e, &args, 1);
    let amount: i128 = arg(e, &args, 2);
    if from != *account || to != hold.merchant {
        panic_with_error!(e, ArrhaError::WrongCall);
    }
    if amount <= 0 {
        panic_with_error!(e, ArrhaError::InvalidAmount);
    }
    if amount > hold.remaining() {
        panic_with_error!(e, ArrhaError::OverCapture);
    }
    hold.captured += amount;
    storage::set_hold(e, account, &hold);
    HoldCaptured {
        account: account.clone(),
        merchant: hold.merchant.clone(),
        rule_id: hold.rule_id,
        amount,
        captured_total: hold.captured,
        remaining: hold.remaining(),
    }
    .publish(e);
}

pub fn release(e: &Env, account: &Address, rule_id: u32) {
    let mut hold =
        storage::get_hold(e, account, rule_id).unwrap_or_else(|| panic_with_error!(e, ArrhaError::NotInstalled));
    hold.merchant.require_auth();
    if hold.status(e) != HoldStatus::Active {
        panic_with_error!(e, ArrhaError::HoldClosed);
    }
    let released = hold.remaining();
    hold.released = true;
    storage::set_hold(e, account, &hold);
    HoldReleased { account: account.clone(), merchant: hold.merchant.clone(), rule_id, released }.publish(e);
}
