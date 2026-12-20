//! Integration tests: the real Smart Account Kit 0.11.1 account wasm, a real Stellar
//! Asset Contract and real auth entries (no `mock_all_auths` on the paths under test),
//! so host rules such as contract re-entry apply.
//!
//! Every rejection is asserted by its exact contract error code (see [`outcome`]): an
//! `ArrhaError` from the policy, or an OpenZeppelin account error where the account
//! rejects before the policy runs. Where the host rejects without any contract error
//! (replay, a missing auth entry) the test pairs the failure with a control that
//! differs only in the property under test.
use super::*;
use crate::{ArrhaError, MAX_HOLD_LEDGERS};
use soroban_sdk::{testutils::Events as _, Event};
use stellar_accounts::smart_account::ContextRuleType;

const UNTIL: u32 = START + 1_000;

fn install_err(code: ArrhaError) -> std::string::String {
    std::format!("Err(Ok(Error(Contract, #{})))", code as u32)
}

fn shop(t: &T) -> Address {
    Address::generate(&t.e)
}

impl T {
    pub(super) fn remove_rule(&self, rule: u32) -> Outcome {
        let e = &self.e;
        self.payer_self_call("remove_context_rule", std::vec![sv(e, rule)], || {
            self.acct().remove_context_rule(&rule)
        })
    }

    pub(super) fn exec_transfer(&self, to: &Address, amount: i128) -> Outcome {
        self.payer_execute(&self.token, "transfer", self.exec_transfer_args(to, amount))
    }

    fn exec_inv(&self, target: &Address, f: &str, args: &Vec<Val>) -> SorobanAuthorizedInvocation {
        let e = &self.e;
        inv(
            &self.account,
            "execute",
            std::vec![
                sv(e, target.clone()),
                sv(e, Symbol::new(e, f)),
                sv(e, args.clone())
            ],
        )
    }

    /// Authorize `root` on the account with several signers on rule `rule_id`.
    fn auth_many(&self, signers: &[&Address], rule_id: u32, root: SorobanAuthorizedInvocation) {
        let e = &self.e;
        self.next_ledger();
        let n = self.next_nonce();
        let mut map = Map::new(e);
        for s in signers {
            map.set(Signer::Delegated((*s).clone()), Bytes::new(e));
        }
        let payload = AuthPayload {
            signers: map,
            context_rule_ids: vec![e, rule_id],
        };
        let pre = AuthDigestPreimage {
            account: self.account.clone(),
            signature_payload: payload_hash(e, n, &root),
            context_rule_ids: vec![e, rule_id],
        };
        let mut entries = std::vec![entry(&self.account, n, sv(e, payload), root)];
        for (i, s) in signers.iter().enumerate() {
            let nn = n
                .saturating_mul(10)
                .saturating_add(50_000)
                .saturating_add(i64::from(small(i)));
            let check = inv(&self.account, "__check_auth", std::vec![sv(e, pre.clone())]);
            entries.push(entry(s, nn, ScVal::Void, check));
        }
        e.set_auths(&entries);
    }
}

// ---------------------------------------------------------------- setup (spike S0/S5)

#[test]
fn kit_account_accepts_policy_at_construction_and_add_rule() {
    let t = T::new();
    assert_eq!(t.balance(), 1_000);
    assert_eq!(t.pol().guarded_token(&t.account), Some(t.token.clone()));
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    assert_eq!(t.pol().held_total(&t.account), 200);
    let r = t.acct().get_context_rule(&rule);
    assert_eq!(r.policies, vec![&t.e, t.policy.clone()]);
    assert_eq!(r.valid_until, Some(UNTIL));
}

#[test]
fn hold_created_event_from_real_account() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    let expected = crate::HoldCreated {
        account: t.account.clone(),
        merchant: t.merchant.clone(),
        rule_id: rule,
        token: t.token.clone(),
        amount: 200,
        valid_until: UNTIL,
    }
    .to_xdr(&t.e, &t.policy);
    assert_eq!(t.e.events().all().filter_by_contract(&t.policy), [expected]);
}

#[test]
fn oz_rule_type_parity() {
    // The kit's ContextRuleType and the OZ crate's must encode the same way.
    let t = T::new();
    let e = &t.e;
    let kit_v: Val = kit::ContextRuleType::CallContract(t.token.clone()).into_val(e);
    let oz: ContextRuleType = kit_v.into_val(e);
    assert_eq!(oz, ContextRuleType::CallContract(t.token.clone()));
}

// ---------------------------------------------------------------- capture (spike S1)

#[test]
fn partial_capture_then_rest() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    assert_eq!(t.capture(&t.merchant, rule, &t.merchant, 140), Ok(()));
    assert_eq!(t.token().balance(&t.merchant), 140);
    assert_eq!(t.pol().get_hold(&t.account, &rule).unwrap().captured, 140);
    assert_eq!(t.pol().held_total(&t.account), 60);
    assert_eq!(t.capture(&t.merchant, rule, &t.merchant, 60), Ok(()));
    assert_eq!(t.pol().held_total(&t.account), 0);
    assert_eq!(t.balance(), 800);
}

#[test]
fn over_capture_and_sum_of_partials_rejected() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    let over = rejected(ArrhaError::OverCapture);
    assert_eq!(t.capture(&t.merchant, rule, &t.merchant, 201), over);
    assert_eq!(t.capture(&t.merchant, rule, &t.merchant, 150), Ok(()));
    assert_eq!(
        t.capture(&t.merchant, rule, &t.merchant, 51),
        over,
        "sum of partials"
    );
    assert_eq!(t.token().balance(&t.merchant), 150);
    // Fully captured: closed.
    assert_eq!(t.capture(&t.merchant, rule, &t.merchant, 50), Ok(()));
    assert_eq!(
        t.capture(&t.merchant, rule, &t.merchant, 1),
        rejected(ArrhaError::HoldClosed)
    );
}

#[test]
fn capture_after_expiry_rejected() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    // The capture transaction lands at UNTIL: still inside the hold (inclusive).
    t.e.ledger().set_sequence_number(UNTIL - 1);
    assert_eq!(t.capture(&t.merchant, rule, &t.merchant, 10), Ok(()));
    // The OZ account rejects the expired rule before the policy runs; the policy's
    // own expiry check (HoldClosed) is pinned in unit::capture_after_expiry.
    t.e.ledger().set_sequence_number(UNTIL);
    assert_eq!(
        t.capture(&t.merchant, rule, &t.merchant, 10),
        Err(OZ_UNVALIDATED_CONTEXT)
    );
    assert_eq!(t.balance(), 990);
}

#[test]
fn capture_to_wrong_recipient_rejected() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    let thief = shop(&t);
    assert_eq!(
        t.capture(&t.merchant, rule, &thief, 10),
        rejected(ArrhaError::WrongCall)
    );
    assert_eq!(t.token().balance(&thief), 0);
}

#[test]
fn other_merchant_cannot_use_rule() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    // The account rejects a signer that is not on the chosen rule.
    let other = &t.other_merchant;
    assert_eq!(
        t.capture(other, rule, &t.merchant, 10),
        Err(OZ_UNAUTHORIZED_SIGNER)
    );
    assert_eq!(
        t.capture(other, rule, other, 10),
        Err(OZ_UNAUTHORIZED_SIGNER)
    );
}

#[test]
fn unsigned_capture_rejected() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    t.auth_unsigned(rule, t.transfer_inv(&t.account, &t.merchant, 10));
    fails_with(ArrhaError::MerchantNotSigned, || {
        t.token().transfer(&t.account, &t.merchant, &10)
    });
}

#[test]
fn zero_capture_rejected() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    assert_eq!(
        t.capture(&t.merchant, rule, &t.merchant, 0),
        rejected(ArrhaError::InvalidAmount)
    );
    // A negative amount is refused by the token itself before any auth check;
    // the policy's own check is pinned in unit::capture_zero_or_negative.
    assert!(t.capture(&t.merchant, rule, &t.merchant, -5).is_err());
    assert_eq!(t.pol().get_hold(&t.account, &rule).unwrap().captured, 0);
}

#[test]
fn replayed_capture_rejected() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    let e = &t.e;
    let n = 9_001;
    let root = t.transfer_inv(&t.account, &t.merchant, 10);
    let payload = AuthPayload {
        signers: map![e, (Signer::Delegated(t.merchant.clone()), Bytes::new(e))],
        context_rule_ids: vec![e, rule],
    };
    let pre = AuthDigestPreimage {
        account: t.account.clone(),
        signature_payload: payload_hash(e, n, &root),
        context_rule_ids: vec![e, rule],
    };
    let check = inv(&t.account, "__check_auth", std::vec![sv(e, pre)]);
    let entries = [
        entry(&t.account, n, sv(e, payload), root),
        entry(&t.merchant, signer_nonce(n), ScVal::Void, check),
    ];
    // Control and replay differ only in the nonce having been used.
    e.set_auths(&entries);
    assert_eq!(
        outcome(|| t.token().transfer(&t.account, &t.merchant, &10)),
        Ok(())
    );
    e.set_auths(&entries);
    assert!(outcome(|| t.token().transfer(&t.account, &t.merchant, &10)).is_err());
    assert_eq!(t.pol().get_hold(&t.account, &rule).unwrap().captured, 10);
}

#[test]
fn merchant_capture_ignores_held_total_of_other_holds() {
    // Each merchant can capture its own hold even when all funds are held.
    let t = T::new();
    let a = t.create_hold(&t.merchant, 600, UNTIL);
    let b = t.create_hold(&t.other_merchant, 400, UNTIL);
    assert_eq!(t.capture(&t.merchant, a, &t.merchant, 600), Ok(()));
    assert_eq!(
        t.capture(&t.other_merchant, b, &t.other_merchant, 400),
        Ok(())
    );
    assert_eq!(t.balance(), 0);
}

// ---------------------------------------------------------------- release

#[test]
fn merchant_release_frees_funds() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    assert_eq!(t.release(rule), Ok(()));
    assert_eq!(t.pol().held_total(&t.account), 0);
    let closed = rejected(ArrhaError::HoldClosed);
    assert_eq!(t.capture(&t.merchant, rule, &t.merchant, 10), closed);
    assert_eq!(t.release(rule), closed, "release twice");
}

#[test]
fn non_merchant_cannot_release() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    let e = &t.e;
    let root = inv(
        &t.policy,
        "release",
        std::vec![sv(e, t.account.clone()), sv(e, rule)],
    );
    // Same call, signed by someone other than the merchant: the host finds no
    // authorization for the merchant (no contract error), so state is unchanged.
    for who in [&t.other_merchant, &t.payer] {
        e.set_auths(&[entry(who, t.next_nonce(), ScVal::Void, root.clone())]);
        assert_eq!(outcome(|| t.pol().release(&t.account, &rule)), Err(0));
    }
    assert_eq!(t.pol().held_total(&t.account), 200);
    // Control: the merchant's own signature on the same invocation works.
    assert_eq!(t.release(rule), Ok(()));
}

#[test]
fn release_then_spend_and_cleanup() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    assert_eq!(t.capture(&t.merchant, rule, &t.merchant, 140), Ok(()));
    assert_eq!(t.release(rule), Ok(()));
    let to = shop(&t);
    assert_eq!(t.exec_transfer(&to, 60), Ok(()));
    assert_eq!(t.remove_rule(rule), Ok(()));
    assert_eq!(t.pol().get_hold(&t.account, &rule), None);
    assert_eq!(t.pol().get_holds(&t.account).len(), 0);
    assert_eq!(t.payer_transfer(&to, 800), Ok(()));
    assert_eq!(t.balance(), 0);
}

#[test]
fn fully_captured_hold_rule_can_be_removed() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    assert_eq!(t.capture(&t.merchant, rule, &t.merchant, 150), Ok(()));
    assert_eq!(t.remove_rule(rule), rejected(ArrhaError::BlockedWhileHeld));
    assert_eq!(t.capture(&t.merchant, rule, &t.merchant, 50), Ok(()));
    // Captured in full before its expiry: closed, so the payer may delete it.
    assert_eq!(t.remove_rule(rule), Ok(()));
    assert_eq!(t.pol().get_hold(&t.account, &rule), None);
}

// ---------------------------------------------------------------- expiry

#[test]
fn expiry_scenario() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 300, START + 10);
    let to = shop(&t);
    // While active: 700 free, the rest locked, rule cannot be removed.
    assert_eq!(t.exec_transfer(&to, 701), rejected(ArrhaError::BelowHeld));
    assert_eq!(t.remove_rule(rule), rejected(ArrhaError::BlockedWhileHeld));
    // Hold expires unused.
    t.e.ledger().set_sequence_number(START + 11);
    assert_eq!(t.pol().held_total(&t.account), 0);
    assert_eq!(
        t.capture(&t.merchant, rule, &t.merchant, 1),
        Err(OZ_UNVALIDATED_CONTEXT)
    );
    // Payer spends freely, even with a direct transfer, then removes the rule.
    assert_eq!(t.payer_transfer(&to, 500), Ok(()));
    assert_eq!(t.exec_transfer(&to, 500), Ok(()));
    assert_eq!(t.remove_rule(rule), Ok(()));
    assert!(t.acct().try_get_context_rule(&rule).is_err());
    assert_eq!(t.pol().get_hold(&t.account, &rule), None);
    assert_eq!(t.token().balance(&to), 1_000);
}

// ---------------------------------------------------------------- guard: spending (spike S2)

#[test]
fn direct_transfer_blocked_while_held() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    let to = shop(&t);
    assert_eq!(
        t.payer_transfer(&to, 1),
        rejected(ArrhaError::BlockedWhileHeld)
    );
    assert_eq!(t.balance(), 1_000);
    // Control: the same direct transfer works once nothing is held.
    assert_eq!(t.release(rule), Ok(()));
    assert_eq!(t.payer_transfer(&to, 1), Ok(()));
}

#[test]
fn direct_transfer_without_hold_ok() {
    let t = T::new();
    assert_eq!(t.payer_transfer(&shop(&t), 1_000), Ok(()));
}

#[test]
fn execute_transfer_respects_held_total() {
    let t = T::new();
    t.create_hold(&t.merchant, 200, UNTIL);
    let to = shop(&t);
    assert_eq!(t.exec_transfer(&to, 801), rejected(ArrhaError::BelowHeld));
    assert_eq!(t.exec_transfer(&to, 800), Ok(()));
    assert_eq!(t.exec_transfer(&to, 1), rejected(ArrhaError::BelowHeld));
    assert_eq!(t.balance(), 200);
    // Incoming funds become spendable.
    t.e.mock_all_auths_allowing_non_root_auth();
    StellarAssetClient::new(&t.e, &t.token).mint(&t.account, &50);
    t.e.set_auths(&[]);
    assert_eq!(t.exec_transfer(&to, 50), Ok(()));
}

#[test]
fn execute_burn_respects_held_total() {
    let t = T::new();
    t.create_hold(&t.merchant, 200, UNTIL);
    let e = &t.e;
    let burn = |a: i128| {
        t.payer_execute(
            &t.token,
            "burn",
            vec![e, t.account.into_val(e), a.into_val(e)],
        )
    };
    assert_eq!(burn(801), rejected(ArrhaError::BelowHeld));
    assert_eq!(burn(800), Ok(()));
    assert_eq!(t.balance(), 200);
    assert_eq!(burn(1), rejected(ArrhaError::BelowHeld));
}

#[test]
fn unsigned_payer_rule_rejected() {
    // The OZ account leaves the signer check of a rule with policies to the
    // policies, so without the guard's signer check anyone could spend the free
    // balance through the payer's rule.
    let t = T::new();
    let to = shop(&t);
    let args = t.exec_transfer_args(&to, 10);
    let sym = Symbol::new(&t.e, "transfer");
    t.auth_unsigned(0, t.exec_inv(&t.token, "transfer", &args));
    fails_with(ArrhaError::Unauthorized, || {
        t.acct().execute(&t.token, &sym, &args)
    });
    t.auth_unsigned(0, t.transfer_inv(&t.account, &to, 10));
    fails_with(ArrhaError::Unauthorized, || {
        t.token().transfer(&t.account, &to, &10)
    });
    assert_eq!(t.balance(), 1_000);
    // Control: the same call signed by the payer passes.
    assert_eq!(t.payer_execute(&t.token, "transfer", args), Ok(()));
}

#[test]
fn payer_adding_signer_to_default_rule_allowed() {
    let t = T::new();
    t.create_hold(&t.merchant, 200, UNTIL);
    let e = &t.e;
    let second = e.register(Approver, ());
    let s = kit::Signer::Delegated(second.clone());
    let add = t.payer_self_call(
        "add_signer",
        std::vec![sv(e, 0u32), sv(e, s.clone())],
        || {
            t.acct().add_signer(&0, &s);
        },
    );
    assert_eq!(add, Ok(()));
    assert_eq!(t.acct().get_context_rule(&0).signers.len(), 2);
    // From now on the payer's rule needs both signers, as without a policy.
    let to = shop(&t);
    assert_eq!(t.exec_transfer(&to, 10), rejected(ArrhaError::Unauthorized));
    let args = t.exec_transfer_args(&to, 10);
    let sym = Symbol::new(e, "transfer");
    t.auth_many(
        &[&t.payer, &second],
        0,
        t.exec_inv(&t.token, "transfer", &args),
    );
    assert_eq!(outcome(|| t.acct().execute(&t.token, &sym, &args)), Ok(()));
    assert_eq!(t.balance(), 990);
}

// ---------------------------------------------------------------- concurrent holds

#[test]
fn fourteen_concurrent_holds_and_budget() {
    let t = T::new();
    let merchant = |i: usize| {
        if i.is_multiple_of(2) {
            &t.merchant
        } else {
            &t.other_merchant
        }
    };
    let mut rules = std::vec::Vec::new();
    for i in 0..14 {
        rules.push(t.create_hold(merchant(i), 50, UNTIL.saturating_add(small(i))));
    }
    assert_eq!(t.pol().held_total(&t.account), 700);
    assert_eq!(t.pol().get_holds(&t.account).len(), 14);

    // 15th hold: rejected by install with TooManyHolds.
    let r = t.try_add_rule(
        kit::ContextRuleType::CallContract(t.token.clone()),
        Some(UNTIL),
        t.merchant_signers(&t.merchant),
        t.hold_policies(&t.merchant, 10),
    );
    assert_eq!(r.unwrap_err(), install_err(ArrhaError::TooManyHolds));

    let to = shop(&t);
    assert_eq!(t.exec_transfer(&to, 300), Ok(()));
    assert_eq!(t.exec_transfer(&to, 1), rejected(ArrhaError::BelowHeld));

    // Each merchant captures its own hold in any order.
    for (i, rule) in rules.iter().enumerate().rev() {
        let m = merchant(i);
        assert_eq!(t.capture(m, *rule, m, 50), Ok(()), "hold {i}");
    }
    assert_eq!(t.pol().held_total(&t.account), 0);
    assert_eq!(t.balance(), 0);
}

/// Worst case with the release wasm of the policy (not native Rust), as on chain.
/// Skipped with a note when the wasm has not been built
/// (`stellar contract build --package arrha-policy`).
#[test]
fn fourteen_holds_budget_with_release_wasm() {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../target/wasm32v1-none/release/arrha_policy.wasm"
    );
    let Ok(wasm) = std::fs::read(path) else {
        std::println!("BUDGET wasm: skipped, {path} not built");
        return;
    };
    let t = T::with_policy_wasm(&wasm);
    let mut rules = std::vec::Vec::new();
    for i in 0..14 {
        rules.push(t.create_hold(&t.merchant, 50, UNTIL + i));
    }
    let to = shop(&t);
    let mut budget = t.e.cost_estimate().budget();
    let mut measure = |f: &dyn Fn() -> Outcome| {
        budget.reset_unlimited();
        let r = f();
        (r, budget.cpu_instruction_cost(), budget.memory_bytes_cost())
    };
    let spend = measure(&|| t.exec_transfer(&to, 300));
    let reject = measure(&|| t.exec_transfer(&to, 1));
    let capture = measure(&|| t.capture(&t.merchant, rules[0], &t.merchant, 50));
    std::println!(
        "BUDGET wasm 14 holds: payer execute spend cpu={} mem={}; rejected spend cpu={} mem={}; capture cpu={} mem={}",
        spend.1, spend.2, reject.1, reject.2, capture.1, capture.2
    );
    assert_eq!(spend.0, Ok(()));
    assert_eq!(reject.0, rejected(ArrhaError::BelowHeld));
    assert_eq!(capture.0, Ok(()));
    // Soroban per-transaction limits: 100M CPU instructions, 40 MB memory.
    assert!(spend.1 < 100_000_000 && reject.1 < 100_000_000 && capture.1 < 100_000_000);
    assert!(spend.2 < 40 * 1024 * 1024);
}

// ---------------------------------------------------------------- install through the account

#[test]
fn hold_over_free_balance_rejected() {
    let t = T::new();
    t.create_hold(&t.merchant, 700, UNTIL);
    let ct = kit::ContextRuleType::CallContract(t.token.clone());
    let signers = t.merchant_signers(&t.other_merchant);
    let r = t.try_add_rule(
        ct.clone(),
        Some(UNTIL),
        signers.clone(),
        t.hold_policies(&t.other_merchant, 301),
    );
    assert_eq!(r.unwrap_err(), install_err(ArrhaError::InsufficientFunds));
    // Control: exactly the free 300 fits.
    assert!(t
        .try_add_rule(
            ct,
            Some(UNTIL),
            signers,
            t.hold_policies(&t.other_merchant, 300)
        )
        .is_ok());
}

#[test]
fn self_hold_cannot_drain_held_funds() {
    // Attack: payer opens a hold to an address it controls for funds already held
    // for a merchant, then "captures" them.
    let t = T::new();
    t.create_hold(&t.merchant, 600, UNTIL);
    let own = t.e.register(Approver, ());
    let ct = kit::ContextRuleType::CallContract(t.token.clone());
    let r = t.try_add_rule(
        ct.clone(),
        Some(UNTIL),
        t.merchant_signers(&own),
        t.hold_policies(&own, 1_000),
    );
    assert_eq!(r.unwrap_err(), install_err(ArrhaError::InsufficientFunds));
    // A self-hold within the free 400 is just the payer spending free funds.
    let rule = t
        .try_add_rule(
            ct,
            Some(UNTIL),
            t.merchant_signers(&own),
            t.hold_policies(&own, 400),
        )
        .unwrap();
    assert_eq!(t.capture(&own, rule, &own, 400), Ok(()));
    assert_eq!(t.balance(), 600);
    assert_eq!(t.pol().held_total(&t.account), 600);
}

#[test]
fn malformed_holds_rejected_by_install() {
    let t = T::new();
    let ct = kit::ContextRuleType::CallContract(t.token.clone());
    let m = t.merchant_signers(&t.merchant);
    let p = |a: i128| t.hold_policies(&t.merchant, a);
    let two = vec![
        &t.e,
        kit::Signer::Delegated(t.merchant.clone()),
        kit::Signer::Delegated(t.payer.clone()),
    ];
    let r = t.try_add_rule(kit::ContextRuleType::Default, Some(UNTIL), m.clone(), p(10));
    assert_eq!(r.unwrap_err(), install_err(ArrhaError::InvalidInstall));
    let r = t.try_add_rule(ct.clone(), None, m.clone(), p(10));
    assert_eq!(r.unwrap_err(), install_err(ArrhaError::InvalidDuration));
    // The add_context_rule call lands one ledger later; one more is past the limit.
    let too_long = Some(t.e.ledger().sequence() + 2 + MAX_HOLD_LEDGERS);
    let r = t.try_add_rule(ct.clone(), too_long, m.clone(), p(10));
    assert_eq!(r.unwrap_err(), install_err(ArrhaError::InvalidDuration));
    let r = t.try_add_rule(ct.clone(), Some(UNTIL), two, p(10));
    assert_eq!(r.unwrap_err(), install_err(ArrhaError::InvalidInstall));
    let r = t.try_add_rule(ct.clone(), Some(UNTIL), m.clone(), p(0));
    assert_eq!(r.unwrap_err(), install_err(ArrhaError::InvalidAmount));
    // Control: the well-formed hold installs.
    assert!(t.try_add_rule(ct, Some(UNTIL), m, p(10)).is_ok());
}

// ---------------------------------------------------------------- guard: management (spike S3)

#[test]
fn payer_cannot_remove_active_hold_rule() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    assert_eq!(t.remove_rule(rule), rejected(ArrhaError::BlockedWhileHeld));
}

#[test]
fn payer_cannot_shorten_hold() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    let e = &t.e;
    let v = Some(START + 50);
    let r = t.payer_self_call(
        "update_context_rule_valid_until",
        std::vec![sv(e, rule), sv(e, v)],
        || {
            t.acct().update_context_rule_valid_until(&rule, &v);
        },
    );
    assert_eq!(r, rejected(ArrhaError::BlockedWhileHeld));
}

#[test]
fn payer_cannot_change_active_hold_rule_signers_or_policies() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    let e = &t.e;
    let blocked = rejected(ArrhaError::BlockedWhileHeld);
    let pid = t.acct().get_policy_id(&t.policy);
    let r = t.payer_self_call("remove_policy", std::vec![sv(e, rule), sv(e, pid)], || {
        t.acct().remove_policy(&rule, &pid)
    });
    assert_eq!(r, blocked);
    let s = kit::Signer::Delegated(t.payer.clone());
    let r = t.payer_self_call(
        "add_signer",
        std::vec![sv(e, rule), sv(e, s.clone())],
        || {
            t.acct().add_signer(&rule, &s);
        },
    );
    assert_eq!(r, blocked);
    let sid = t
        .acct()
        .get_signer_id(&kit::Signer::Delegated(t.merchant.clone()));
    let r = t.payer_self_call("remove_signer", std::vec![sv(e, rule), sv(e, sid)], || {
        t.acct().remove_signer(&rule, &sid)
    });
    assert_eq!(r, blocked);
    let blocker = e.register(Approver, ());
    let p: Val = ().into_val(e);
    let r = t.payer_self_call(
        "add_policy",
        std::vec![sv(e, rule), sv(e, blocker.clone()), sv(e, p)],
        || {
            t.acct().add_policy(&rule, &blocker, &p);
        },
    );
    assert_eq!(r, blocked);
    assert_eq!(
        t.capture(&t.merchant, rule, &t.merchant, 200),
        Ok(()),
        "merchant still captures"
    );
}

#[test]
fn closed_hold_rule_cannot_be_turned_into_unguarded_rule() {
    // Attack: after hold A expires, remove its policy and add the payer as signer,
    // leaving an unguarded CallContract(token) rule to drain hold B.
    let t = T::new();
    let a = t.create_hold(&t.merchant, 100, START + 10);
    t.create_hold(&t.other_merchant, 500, UNTIL);
    t.e.ledger().set_sequence_number(START + 11);
    let e = &t.e;
    let forbidden = rejected(ArrhaError::Forbidden);
    let pid = t.acct().get_policy_id(&t.policy);
    let r = t.payer_self_call("remove_policy", std::vec![sv(e, a), sv(e, pid)], || {
        t.acct().remove_policy(&a, &pid)
    });
    assert_eq!(r, forbidden);
    let s = kit::Signer::Delegated(t.payer.clone());
    let r = t.payer_self_call("add_signer", std::vec![sv(e, a), sv(e, s.clone())], || {
        t.acct().add_signer(&a, &s);
    });
    assert_eq!(r, forbidden);
    // Rule A has expired, so the account no longer accepts it for anything.
    let to = shop(&t);
    t.auth(&t.payer, a, t.transfer_inv(&t.account, &to, 900));
    let r = outcome(|| t.token().transfer(&t.account, &to, &900));
    assert_eq!(r, Err(OZ_UNVALIDATED_CONTEXT));
    assert_eq!(t.remove_rule(a), Ok(()), "deleting the closed rule is fine");
    assert_eq!(t.balance(), 1_000);
}

#[test]
fn payer_cannot_remove_guard() {
    let t = T::new();
    let e = &t.e;
    let forbidden = rejected(ArrhaError::Forbidden);
    let pid = t.acct().get_policy_id(&t.policy);
    let remove_guard = || {
        t.payer_self_call("remove_policy", std::vec![sv(e, 0u32), sv(e, pid)], || {
            t.acct().remove_policy(&0, &pid)
        })
    };
    let set_expiry = || {
        let v = Some(START + 50);
        t.payer_self_call(
            "update_context_rule_valid_until",
            std::vec![sv(e, 0u32), sv(e, v)],
            || {
                t.acct().update_context_rule_valid_until(&0, &v);
            },
        )
    };
    // Forbidden even with nothing held: the guard is permanent, and an expiry on the
    // payer's rule would lock the account once it passes (audit 3, F9).
    assert_eq!(remove_guard(), forbidden);
    assert_eq!(t.remove_rule(0), forbidden);
    assert_eq!(set_expiry(), forbidden);
    t.create_hold(&t.merchant, 200, UNTIL);
    assert_eq!(remove_guard(), forbidden);
    assert_eq!(t.remove_rule(0), forbidden);
    let sid = t
        .acct()
        .get_signer_id(&kit::Signer::Delegated(t.payer.clone()));
    let r = t.payer_self_call("remove_signer", std::vec![sv(e, 0u32), sv(e, sid)], || {
        t.acct().remove_signer(&0, &sid)
    });
    assert_eq!(r, forbidden, "last signer");
    assert_eq!(set_expiry(), forbidden);
    assert_eq!(t.pol().guarded_token(&t.account), Some(t.token.clone()));
}

#[test]
fn payer_cannot_add_unguarded_rule() {
    let t = T::new();
    let e = &t.e;
    let signers = vec![e, kit::Signer::Delegated(t.payer.clone())];
    let add = |ctype: kit::ContextRuleType, policies: Map<Address, Val>| {
        let name = String::from_str(e, "rule");
        let none: Option<u32> = None;
        let args = std::vec![
            sv(e, ctype.clone()),
            sv(e, name.clone()),
            sv(e, none),
            sv(e, signers.clone()),
            sv(e, policies.clone())
        ];
        t.payer_self_call("add_context_rule", args, || {
            t.acct()
                .add_context_rule(&ctype, &name, &none, &signers, &policies);
        })
    };
    let forbidden = rejected(ArrhaError::Forbidden);
    // Without any hold too: an unguarded rule added now would bypass later holds.
    assert_eq!(add(kit::ContextRuleType::Default, Map::new(e)), forbidden);
    t.create_hold(&t.merchant, 200, UNTIL);
    let ct = kit::ContextRuleType::CallContract(t.token.clone());
    assert_eq!(add(ct, Map::new(e)), forbidden);
    // A second guard with the payer as signer.
    let g = InstallParams::Guard(GuardParams {
        token: t.token.clone(),
    });
    let guard = map![e, (t.policy.clone(), g.into_val(e))];
    assert_eq!(
        add(kit::ContextRuleType::Default, guard),
        rejected(ArrhaError::GuardExists)
    );
    assert_eq!(t.acct().get_context_rules_count(), 2);
}

#[test]
fn payer_cannot_upgrade() {
    let t = T::new();
    let e = &t.e;
    let hash = BytesN::from_array(e, &[7u8; 32]);
    let op = t.payer.clone();
    let r = t.payer_self_call(
        "upgrade",
        std::vec![sv(e, hash.clone()), sv(e, op.clone())],
        || t.acct().upgrade(&hash, &op),
    );
    assert_eq!(r, rejected(ArrhaError::Forbidden));
}

#[test]
fn payer_cannot_pick_hold_rule_for_self_calls() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    let e = &t.e;
    // A hold rule is typed CallContract(token): it does not match a call to the account.
    t.auth(
        &t.payer,
        rule,
        inv(&t.account, "remove_context_rule", std::vec![sv(e, rule)]),
    );
    let r = outcome(|| t.acct().remove_context_rule(&rule));
    assert_eq!(r, Err(OZ_UNVALIDATED_CONTEXT));
    // Nor for a transfer: the payer is not the hold's signer.
    let to = shop(&t);
    t.auth(&t.payer, rule, t.transfer_inv(&t.account, &to, 10));
    let r = outcome(|| t.token().transfer(&t.account, &to, &10));
    assert_eq!(r, Err(OZ_UNAUTHORIZED_SIGNER));
}

// ---------------------------------------------------------------- other drains (spike S4)

#[test]
fn approve_blocked_with_and_without_hold() {
    let t = T::new();
    let e = &t.e;
    let spender = Address::generate(e);
    let root = inv(
        &t.token,
        "approve",
        std::vec![
            sv(e, t.account.clone()),
            sv(e, spender.clone()),
            sv(e, 1i128),
            sv(e, 500u32)
        ],
    );
    t.auth(&t.payer, 0, root.clone());
    fails_with(ArrhaError::Forbidden, || {
        t.token().approve(&t.account, &spender, &1, &500)
    });
    t.create_hold(&t.merchant, 200, UNTIL);
    t.auth(&t.payer, 0, root);
    fails_with(ArrhaError::Forbidden, || {
        t.token().approve(&t.account, &spender, &1, &500)
    });
    let args = vec![
        e,
        t.account.into_val(e),
        spender.into_val(e),
        1i128.into_val(e),
        500u32.into_val(e),
    ];
    assert_eq!(
        t.payer_execute(&t.token, "approve", args),
        rejected(ArrhaError::Forbidden)
    );
    assert_eq!(t.token().allowance(&t.account, &spender), 0);
}

#[test]
fn drain_through_third_party_contract_rejected() {
    let t = T::new();
    t.create_hold(&t.merchant, 200, UNTIL);
    let e = &t.e;
    let drainer = e.register(Drainer, ());
    let to = shop(&t);
    t.auth(&t.payer, 0, t.transfer_inv(&t.account, &to, 900));
    fails_with(ArrhaError::BlockedWhileHeld, || {
        DrainerClient::new(e, &drainer).drain(&t.token, &t.account, &to, &900)
    });
    assert_eq!(t.balance(), 1_000);
}

#[test]
fn drain_through_third_party_contract_control_without_hold() {
    // Same nested-auth path succeeds when nothing is held, so the rejection above
    // comes from the guard and not from a malformed auth entry.
    let t = T::new();
    let e = &t.e;
    let drainer = e.register(Drainer, ());
    let to = shop(&t);
    t.auth(&t.payer, 0, t.transfer_inv(&t.account, &to, 900));
    let r = outcome(|| DrainerClient::new(e, &drainer).drain(&t.token, &t.account, &to, &900));
    assert_eq!(r, Ok(()));
}

#[test]
fn execute_into_third_party_contract_keeps_held_funds() {
    // The nested token.transfer(from = account) would need the account's auth again,
    // which this single execute entry does not carry: the host rejects it without a
    // contract error. Held funds stay put either way.
    let t = T::new();
    t.create_hold(&t.merchant, 200, UNTIL);
    let e = &t.e;
    let drainer = e.register(Drainer, ());
    let to = shop(&t);
    let args: Vec<Val> = vec![
        e,
        t.token.into_val(e),
        t.account.into_val(e),
        to.into_val(e),
        900i128.into_val(e),
    ];
    assert!(t.payer_execute(&drainer, "drain", args).is_err());
    assert_eq!(t.balance(), 1_000);
}

fn fake_capture_args(
    t: &T,
    rule: u32,
) -> (
    Val,
    Vec<Signer>,
    stellar_accounts::smart_account::ContextRule,
) {
    let e = &t.e;
    let ctx = Context::Contract(soroban_sdk::auth::ContractContext {
        contract: t.token.clone(),
        fn_name: Symbol::new(e, "transfer"),
        args: vec![
            e,
            t.account.into_val(e),
            t.merchant.into_val(e),
            200i128.into_val(e),
        ],
    });
    let signers = vec![e, Signer::Delegated(t.merchant.clone())];
    let rule_raw: Val = t.acct().get_context_rule(&rule).into_val(e);
    let rule_oz: stellar_accounts::smart_account::ContextRule = rule_raw.into_val(e);
    (ctx.into_val(e), signers, rule_oz)
}

#[test]
fn payer_cannot_fake_capture_by_calling_policy_directly() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    let e = &t.e;
    let (ctx, signers, rule_oz) = fake_capture_args(&t, rule);
    let root = inv(
        &t.policy,
        "enforce",
        std::vec![
            ScVal::try_from_val(e, &ctx).unwrap(),
            sv(e, signers.clone()),
            sv(e, rule_oz.clone()),
            sv(e, t.account.clone())
        ],
    );
    t.auth(&t.payer, 0, root);
    let ctx_typed: Context = ctx.into_val(e);
    // The account's __check_auth would have to call back into the policy that is
    // already on the stack: the host stops it as contract re-entry (no contract
    // error). The guard's own Forbidden is the second line, pinned by
    // payer_cannot_fake_capture_through_execute and unit::guard_direct_policy_call_forbidden.
    let r = outcome(|| t.pol().enforce(&ctx_typed, &signers, &rule_oz, &t.account));
    assert_eq!(r, Err(0));
    assert_eq!(t.pol().held_total(&t.account), 200);
}

#[test]
fn payer_cannot_fake_capture_through_execute() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    let e = &t.e;
    let (ctx, signers, rule_oz) = fake_capture_args(&t, rule);
    let args: Vec<Val> = vec![
        e,
        ctx,
        signers.into_val(e),
        rule_oz.into_val(e),
        t.account.into_val(e),
    ];
    assert_eq!(
        t.payer_execute(&t.policy, "enforce", args),
        rejected(ArrhaError::Forbidden)
    );
    assert_eq!(t.pol().held_total(&t.account), 200);
}

#[test]
fn payer_cannot_release_on_merchant_behalf_through_execute() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    let e = &t.e;
    let args: Vec<Val> = vec![e, t.account.into_val(e), rule.into_val(e)];
    assert_eq!(
        t.payer_execute(&t.policy, "release", args),
        rejected(ArrhaError::Forbidden)
    );
    assert_eq!(t.pol().held_total(&t.account), 200);
}
