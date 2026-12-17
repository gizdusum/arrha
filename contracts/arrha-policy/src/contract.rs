use soroban_sdk::{auth::Context, contract, contractimpl, panic_with_error, Address, Env, Vec};
use stellar_accounts::{
    policies::Policy,
    smart_account::{ContextRule, Signer},
};

use crate::{
    error::ArrhaError,
    guard, hold,
    storage::{self, Hold, InstallParams},
};

/// The Arrha smart-account policy: holds on merchant rules, the guard on the payer's
/// default rule. One deployment serves every Arrha wallet.
#[contract]
pub struct ArrhaPolicy;

#[contractimpl]
impl Policy for ArrhaPolicy {
    type AccountParams = InstallParams;

    /// Called by the account inside `__check_auth` for every context authorized through a
    /// rule carrying this policy. On a hold rule it accepts only a merchant capture within
    /// the hold; on the guard rule it accepts only payer actions that keep every active
    /// hold intact. Panics with a named `ArrhaError` to reject. Requires the account's
    /// own authorization, so nobody else can drive it.
    fn enforce(
        e: &Env,
        context: Context,
        authenticated_signers: Vec<Signer>,
        context_rule: ContextRule,
        smart_account: Address,
    ) {
        // Only the account itself (from its __check_auth) may drive enforcement.
        smart_account.require_auth();
        if let Some(h) = storage::get_hold(e, &smart_account, context_rule.id) {
            hold::enforce(e, h, context, &authenticated_signers, &smart_account);
            return;
        }
        match storage::get_guard(e, &smart_account) {
            Some(g) if g.rule_id == context_rule.id => guard::enforce(
                e,
                &g,
                context,
                &authenticated_signers,
                &context_rule,
                &smart_account,
            ),
            _ => panic_with_error!(e, ArrhaError::NotInstalled),
        }
    }

    /// Called by the account when this policy is added to a rule. Validates the rule
    /// against the parameters (see `ArrhaError::InvalidInstall` and friends) and records
    /// the hold or guard. Emits `hold_created` or `guard_installed`.
    fn install(e: &Env, params: InstallParams, context_rule: ContextRule, smart_account: Address) {
        smart_account.require_auth();
        match params {
            InstallParams::Hold(p) => hold::install(e, p, &context_rule, &smart_account),
            InstallParams::Guard(p) => guard::install(e, p, &context_rule, &smart_account),
        }
    }

    /// Called by the account (with `try_uninstall`, so it cannot veto) when the policy
    /// leaves a rule. Deletes the hold or guard record of that rule.
    fn uninstall(e: &Env, context_rule: ContextRule, smart_account: Address) {
        smart_account.require_auth();
        guard::uninstall(e, context_rule.id, &smart_account);
        if storage::get_hold(e, &smart_account, context_rule.id).is_some() {
            storage::remove_hold(e, &smart_account, context_rule.id);
        }
    }
}

#[contractimpl]
impl ArrhaPolicy {
    /// Voids the remaining amount of an active hold, so the payer can spend it at once.
    ///
    /// Requires the hold merchant's authorization. Fails with `NotInstalled` for an
    /// unknown hold and `HoldClosed` if it is already released, captured or expired.
    /// Emits `hold_released`.
    pub fn release(e: &Env, smart_account: Address, rule_id: u32) {
        hold::release(e, &smart_account, rule_id);
    }

    /// The stored hold on `rule_id` of `smart_account`, if any (any status).
    ///
    /// Self-reported by the account: not proof of a hold without the merchant-side
    /// checks in the crate docs.
    pub fn get_hold(e: &Env, smart_account: Address, rule_id: u32) -> Option<Hold> {
        storage::get_hold(e, &smart_account, rule_id)
    }

    /// All holds of an account that are still stored (active or closed, not yet removed).
    ///
    /// Self-reported by the account: not proof of a hold without the merchant-side
    /// checks in the crate docs.
    pub fn get_holds(e: &Env, smart_account: Address) -> Vec<Hold> {
        storage::holds(e, &smart_account)
    }

    /// Sum of remaining amounts of active holds: what the payer cannot spend.
    ///
    /// Self-reported by the account: not proof of a hold without the merchant-side
    /// checks in the crate docs.
    pub fn held_total(e: &Env, smart_account: Address) -> i128 {
        storage::held_total(e, &smart_account)
    }

    /// The token the guard protects, if the account is guarded.
    pub fn guarded_token(e: &Env, smart_account: Address) -> Option<Address> {
        storage::get_guard(e, &smart_account).map(|g| g.token)
    }
}
