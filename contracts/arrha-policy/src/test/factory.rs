//! Holds on wallets made by `arrha-factory`, and why merchants must ask the factory:
//! a guard added to an existing account (the reviewer's PoC, 17 Dec) passes every
//! per-hold check of the policy while the payer can still drain held funds.
use super::*;
use crate::ArrhaError;
use arrha_factory::ArrhaFactoryClient;

const UNTIL: u32 = START + 1_000;

impl T {
    fn is_arrha_account(&self) -> bool {
        ArrhaFactoryClient::new(&self.e, &self.factory).is_arrha_account(&self.account)
    }
}

#[test]
fn factory_wallet_holds_capture_and_guard() {
    let t = T::wallet(Wallet::Factory);
    assert!(t.is_arrha_account());
    let rule = t.create_hold(&t.merchant, 600, UNTIL);
    assert_eq!(t.pol().held_total(&t.account), 600);

    // The guard protects the hold: the payer cannot spend into it.
    let to = Address::generate(&t.e);
    let over = t.exec_transfer_args(&to, 401);
    assert_eq!(
        t.payer_execute(&t.token, "transfer", over),
        rejected(ArrhaError::BelowHeld)
    );
    let ok = t.exec_transfer_args(&to, 400);
    assert_eq!(t.payer_execute(&t.token, "transfer", ok), Ok(()));

    // The merchant captures in full.
    assert_eq!(t.capture(&t.merchant, rule, &t.merchant, 600), Ok(()));
    assert_eq!(t.balance(), 0);
}

#[test]
fn factory_wallet_has_only_the_guard_rule() {
    let t = T::wallet(Wallet::Factory);
    assert_eq!(t.acct().get_context_rules_count(), 1);
    let rule = t.acct().get_context_rule(&0);
    assert_eq!(rule.context_type, kit::ContextRuleType::Default);
    assert_eq!(rule.policies, vec![&t.e, t.policy.clone()]);
    assert_eq!(t.pol().guarded_token(&t.account), Some(t.token.clone()));
}

#[test]
fn late_guard_account_drains_a_valid_hold_and_is_not_vouched_for() {
    // Reviewer's PoC. 1: kit account with no policy (not from the factory).
    let t = T::wallet(Wallet::Bare);
    let e = &t.e;

    // 2: an unguarded CallContract(token) rule signed by the payer.
    let drain_rule = t
        .try_add_rule(
            kit::ContextRuleType::CallContract(t.token.clone()),
            None,
            vec![e, kit::Signer::Delegated(t.payer.clone())],
            Map::new(e),
        )
        .unwrap_or_else(|err| panic!("unguarded rule: {err}"));

    // 3: the guard is added to rule 0 afterwards; install accepts it (it cannot see rule 1).
    let guard: Val = InstallParams::Guard(GuardParams {
        token: t.token.clone(),
    })
    .into_val(e);
    let args = std::vec![sv(e, 0u32), sv(e, t.policy.clone()), sv(e, guard)];
    assert_eq!(
        t.payer_self_call("add_policy", args, || {
            t.acct().add_policy(&0, &t.policy, &guard);
        }),
        Ok(())
    );

    // 4: a hold the policy accepts, with a proper rule.
    let hold = t.create_hold(&t.merchant, 600, UNTIL);
    let rule = t.acct().get_context_rule(&hold);
    assert_eq!(
        rule.context_type,
        kit::ContextRuleType::CallContract(t.token.clone())
    );
    assert_eq!(t.pol().held_total(&t.account), 600);

    // The payer drains everything through the unguarded rule...
    let to = Address::generate(e);
    t.auth(&t.payer, drain_rule, t.transfer_inv(&t.account, &to, 1_000));
    assert_eq!(
        outcome(|| t.token().transfer(&t.account, &to, &1_000)),
        Ok(())
    );
    // ...and the merchant's capture of a "valid" hold fails at the token: #10 is the
    // Stellar Asset Contract's balance error, the same number as the policy's BelowHeld.
    const SAC_BALANCE_ERROR: u32 = 10;
    assert_eq!(
        t.capture(&t.merchant, hold, &t.merchant, 600),
        Err(SAC_BALANCE_ERROR)
    );

    // What tells a merchant: the factory never deployed this account, and it has a
    // rule that is neither rule 0 nor a hold (packages/sdk `verifyHold` checks both).
    assert!(!t.is_arrha_account());
    assert_eq!(t.acct().get_context_rules_count(), 3);
}
