//! Integration tests: the real Smart Account Kit 0.11.1 account wasm, a real Stellar
//! Asset Contract and real auth entries (no `mock_all_auths` on the paths under test),
//! so host rules such as contract re-entry apply.
//!
//! A policy panic inside `__check_auth` reaches the caller as
//! `Error(Context, InvalidAction)`; the exact `ArrhaError` per case is pinned in
//! `unit.rs`. Errors from `install` keep their contract error code.
use super::*;
use crate::{ArrhaError, MAX_HOLD_LEDGERS};
use soroban_sdk::{testutils::Events as _, Event};
use stellar_accounts::smart_account::ContextRuleType;

const UNTIL: u32 = START + 1_000;

fn install_err(code: ArrhaError) -> std::string::String {
    std::format!("Err(Ok(Error(Contract, #{})))", code as u32)
}

fn expect_auth_fail<T: core::fmt::Debug, E: core::fmt::Debug>(r: Result<T, E>) {
    let s = std::format!("{r:?}");
    assert!(r.is_err(), "expected failure, got {s}");
    assert!(
        s.contains("InvalidAction") || s.contains("Auth"),
        "unexpected error {s}"
    );
}

fn shop(t: &T) -> Address {
    Address::generate(&t.e)
}

impl T {
    fn remove_rule(&self, rule: u32) -> bool {
        let e = &self.e;
        self.payer_self_call("remove_context_rule", std::vec![sv(e, rule)], || {
            self.acct().try_remove_context_rule(&rule).is_ok()
        })
    }

    /// Authorize `root` on the account with several signers on rule `rule_id`.
    fn auth_many(&self, signers: &[&Address], rule_id: u32, root: SorobanAuthorizedInvocation) {
        let e = &self.e;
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
            let nn = 50_000 + n * 10 + i as i64;
            entries.push(entry(
                s,
                nn,
                ScVal::Void,
                inv(&self.account, "__check_auth", std::vec![sv(e, pre.clone())]),
            ));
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
    let ev = HoldCreatedProbe::expected(&t, rule);
    let emitted = t.e.events().all().filter_by_contract(&t.policy);
    assert_eq!(emitted, [ev]);
}

struct HoldCreatedProbe;
impl HoldCreatedProbe {
    fn expected(t: &T, rule: u32) -> soroban_sdk::xdr::ContractEvent {
        crate::HoldCreated {
            account: t.account.clone(),
            merchant: t.merchant.clone(),
            rule_id: rule,
            token: t.token.clone(),
            amount: 200,
            valid_until: UNTIL,
        }
        .to_xdr(&t.e, &t.policy)
    }
}

// ---------------------------------------------------------------- capture (spike S1)

#[test]
fn partial_capture_then_rest() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    assert!(t.capture(&t.merchant, rule, &t.merchant, 140));
    assert_eq!(t.token().balance(&t.merchant), 140);
    assert_eq!(t.pol().get_hold(&t.account, &rule).unwrap().captured, 140);
    assert_eq!(t.pol().held_total(&t.account), 60);
    assert!(t.capture(&t.merchant, rule, &t.merchant, 60));
    assert_eq!(t.pol().held_total(&t.account), 0);
    assert_eq!(t.balance(), 800);
}

#[test]
fn over_capture_and_sum_of_partials_rejected() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    assert!(!t.capture(&t.merchant, rule, &t.merchant, 201));
    assert!(t.capture(&t.merchant, rule, &t.merchant, 150));
    assert!(
        !t.capture(&t.merchant, rule, &t.merchant, 51),
        "sum of partial captures over limit"
    );
    assert_eq!(t.token().balance(&t.merchant), 150);
}

#[test]
fn capture_after_expiry_rejected() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    t.e.ledger().set_sequence_number(UNTIL + 1);
    assert!(!t.capture(&t.merchant, rule, &t.merchant, 10));
    assert_eq!(t.balance(), 1_000);
}

#[test]
fn capture_to_wrong_recipient_rejected() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    let thief = shop(&t);
    assert!(!t.capture(&t.merchant, rule, &thief, 10));
    assert_eq!(t.token().balance(&thief), 0);
}

#[test]
fn other_merchant_cannot_use_rule() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    assert!(!t.capture(&t.other_merchant, rule, &t.merchant, 10));
    assert!(!t.capture(&t.other_merchant, rule, &t.other_merchant, 10));
}

#[test]
fn unsigned_capture_rejected() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    t.auth_unsigned(rule, t.transfer_inv(&t.account, &t.merchant, 10));
    expect_auth_fail(t.token().try_transfer(&t.account, &t.merchant, &10));
}

#[test]
fn zero_and_negative_capture_rejected() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    assert!(!t.capture(&t.merchant, rule, &t.merchant, 0));
    assert!(!t.capture(&t.merchant, rule, &t.merchant, -5));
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
    let entries = [
        entry(&t.account, n, sv(e, payload), root),
        entry(
            &t.merchant,
            n + 1,
            ScVal::Void,
            inv(&t.account, "__check_auth", std::vec![sv(e, pre)]),
        ),
    ];
    e.set_auths(&entries);
    assert!(t.token().try_transfer(&t.account, &t.merchant, &10).is_ok());
    e.set_auths(&entries);
    assert!(t
        .token()
        .try_transfer(&t.account, &t.merchant, &10)
        .is_err());
    assert_eq!(t.pol().get_hold(&t.account, &rule).unwrap().captured, 10);
}

#[test]
fn merchant_capture_ignores_held_total_of_other_holds() {
    // Each merchant can capture its own hold even when all funds are held.
    let t = T::new();
    let a = t.create_hold(&t.merchant, 600, UNTIL);
    let b = t.create_hold(&t.other_merchant, 400, UNTIL);
    assert!(t.capture(&t.merchant, a, &t.merchant, 600));
    assert!(t.capture(&t.other_merchant, b, &t.other_merchant, 400));
    assert_eq!(t.balance(), 0);
}

// ---------------------------------------------------------------- release

#[test]
fn merchant_release_frees_funds() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    assert!(t.release(rule));
    assert_eq!(t.pol().held_total(&t.account), 0);
    assert!(!t.capture(&t.merchant, rule, &t.merchant, 10));
    assert!(!t.release(rule), "release twice");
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
    e.set_auths(&[entry(
        &t.other_merchant,
        t.next_nonce(),
        ScVal::Void,
        root.clone(),
    )]);
    assert!(t.pol().try_release(&t.account, &rule).is_err());
    e.set_auths(&[entry(&t.payer, t.next_nonce(), ScVal::Void, root)]);
    assert!(t.pol().try_release(&t.account, &rule).is_err());
    assert_eq!(t.pol().held_total(&t.account), 200);
}

#[test]
fn release_then_spend_and_cleanup() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    assert!(t.capture(&t.merchant, rule, &t.merchant, 140));
    assert!(t.release(rule));
    // Free again: 860 spendable through execute and directly.
    let to = shop(&t);
    assert_eq!(
        t.payer_execute(&t.token, "transfer", t.exec_transfer_args(&to, 60)),
        "ok"
    );
    assert!(t.remove_rule(rule));
    assert_eq!(t.pol().get_hold(&t.account, &rule), None);
    assert_eq!(t.pol().get_holds(&t.account).len(), 0);
    assert_eq!(t.payer_transfer(&to, 800), "ok");
    assert_eq!(t.balance(), 0);
}

// ---------------------------------------------------------------- expiry

#[test]
fn expiry_scenario() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 300, START + 10);
    let to = shop(&t);
    // While active: 700 free, the rest locked, rule cannot be removed.
    assert_ne!(
        t.payer_execute(&t.token, "transfer", t.exec_transfer_args(&to, 701)),
        "ok"
    );
    assert!(!t.remove_rule(rule));
    // Hold expires unused.
    t.e.ledger().set_sequence_number(START + 11);
    assert_eq!(t.pol().held_total(&t.account), 0);
    assert!(
        !t.capture(&t.merchant, rule, &t.merchant, 1),
        "capture after expiry"
    );
    // Payer spends freely, even with a direct transfer, then removes the rule.
    assert_eq!(t.payer_transfer(&to, 500), "ok");
    assert_eq!(
        t.payer_execute(&t.token, "transfer", t.exec_transfer_args(&to, 500)),
        "ok"
    );
    assert!(t.remove_rule(rule));
    assert!(t.acct().try_get_context_rule(&rule).is_err());
    assert_eq!(t.pol().get_hold(&t.account, &rule), None);
    assert_eq!(t.token().balance(&to), 1_000);
}

// ---------------------------------------------------------------- guard: spending (spike S2)

#[test]
fn direct_transfer_blocked_while_held() {
    let t = T::new();
    t.create_hold(&t.merchant, 200, UNTIL);
    let to = shop(&t);
    assert_ne!(
        t.payer_transfer(&to, 1),
        "ok",
        "direct token calls are blocked while anything is held"
    );
    assert_eq!(t.balance(), 1_000);
}

#[test]
#[should_panic]
fn direct_transfer_while_held_panics() {
    let t = T::new();
    t.create_hold(&t.merchant, 200, UNTIL);
    let to = shop(&t);
    t.auth(&t.payer, 0, t.transfer_inv(&t.account, &to, 10));
    t.token().transfer(&t.account, &to, &10);
}

#[test]
fn direct_transfer_without_hold_ok() {
    let t = T::new();
    assert_eq!(t.payer_transfer(&shop(&t), 1_000), "ok");
}

#[test]
fn execute_transfer_respects_held_total() {
    let t = T::new();
    t.create_hold(&t.merchant, 200, UNTIL);
    let to = shop(&t);
    assert_eq!(
        t.payer_execute(&t.token, "transfer", t.exec_transfer_args(&to, 800)),
        "ok"
    );
    assert_ne!(
        t.payer_execute(&t.token, "transfer", t.exec_transfer_args(&to, 1)),
        "ok"
    );
    assert_eq!(t.balance(), 200);
    // Incoming funds become spendable.
    t.e.mock_all_auths_allowing_non_root_auth();
    StellarAssetClient::new(&t.e, &t.token).mint(&t.account, &50);
    t.e.set_auths(&[]);
    assert_eq!(
        t.payer_execute(&t.token, "transfer", t.exec_transfer_args(&to, 50)),
        "ok"
    );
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
    assert_ne!(burn(801), "ok");
    assert_eq!(burn(800), "ok");
    assert_eq!(t.balance(), 200);
    assert_ne!(burn(1), "ok");
}

#[test]
fn unsigned_payer_rule_rejected() {
    // The OZ account leaves the signer check of a rule with policies to the
    // policies, so without the guard's signer check anyone could spend the free
    // balance through the payer's rule.
    let t = T::new();
    let to = shop(&t);
    let args = t.exec_transfer_args(&to, 10);
    let e = &t.e;
    let sym = Symbol::new(e, "transfer");
    t.auth_unsigned(
        0,
        inv(
            &t.account,
            "execute",
            std::vec![
                sv(e, t.token.clone()),
                sv(e, sym.clone()),
                sv(e, args.clone())
            ],
        ),
    );
    expect_auth_fail(t.acct().try_execute(&t.token, &sym, &args));
    t.auth_unsigned(0, t.transfer_inv(&t.account, &to, 10));
    expect_auth_fail(t.token().try_transfer(&t.account, &to, &10));
    assert_eq!(t.balance(), 1_000);
    // Control: the same call signed by the payer passes.
    assert_eq!(t.payer_execute(&t.token, "transfer", args), "ok");
}

#[test]
fn payer_adding_signer_to_default_rule_allowed() {
    let t = T::new();
    t.create_hold(&t.merchant, 200, UNTIL);
    let e = &t.e;
    let second = e.register(Approver, ());
    let s = kit::Signer::Delegated(second.clone());
    assert!(t.payer_self_call(
        "add_signer",
        std::vec![sv(e, 0u32), sv(e, s.clone())],
        || t.acct().try_add_signer(&0, &s).is_ok()
    ));
    assert_eq!(t.acct().get_context_rule(&0).signers.len(), 2);
    // From now on the payer's rule needs both signers, as without a policy.
    let to = shop(&t);
    assert_ne!(
        t.payer_execute(&t.token, "transfer", t.exec_transfer_args(&to, 10)),
        "ok"
    );
    let args = t.exec_transfer_args(&to, 10);
    let sym = Symbol::new(e, "transfer");
    let root = inv(
        &t.account,
        "execute",
        std::vec![
            sv(e, t.token.clone()),
            sv(e, sym.clone()),
            sv(e, args.clone())
        ],
    );
    t.auth_many(&[&t.payer, &second], 0, root);
    assert!(t.acct().try_execute(&t.token, &sym, &args).is_ok());
    assert_eq!(t.balance(), 990);
}

// ---------------------------------------------------------------- concurrent holds

#[test]
fn fourteen_concurrent_holds_and_budget() {
    let t = T::new();
    let mut rules = std::vec::Vec::new();
    for i in 0..14 {
        let m = if i % 2 == 0 {
            &t.merchant
        } else {
            &t.other_merchant
        };
        rules.push(t.create_hold(m, 50, UNTIL + i));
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
    let mut budget = t.e.cost_estimate().budget();
    budget.reset_unlimited();
    let ok = t.payer_execute(&t.token, "transfer", t.exec_transfer_args(&to, 300));
    let cpu_ok = budget.cpu_instruction_cost();
    let mem_ok = budget.memory_bytes_cost();
    budget.reset_unlimited();
    let bad = t.payer_execute(&t.token, "transfer", t.exec_transfer_args(&to, 1));
    let cpu_bad = budget.cpu_instruction_cost();
    budget.reset_unlimited();
    assert!(t.capture(&t.merchant, rules[0], &t.merchant, 50));
    let cpu_capture = budget.cpu_instruction_cost();
    std::println!(
        "BUDGET 14 holds: payer execute transfer ok cpu={cpu_ok} mem={mem_ok}; rejected attempt cpu={cpu_bad}; capture cpu={cpu_capture} (tx limit 100M cpu)"
    );
    assert_eq!(ok, "ok");
    assert_ne!(bad, "ok");
    assert!(cpu_ok < 100_000_000 && cpu_capture < 100_000_000);

    // Each merchant captures its own hold in any order.
    for (i, rule) in rules.iter().enumerate().skip(1) {
        let m = if i % 2 == 0 {
            &t.merchant
        } else {
            &t.other_merchant
        };
        assert!(t.capture(m, *rule, m, 50), "hold {i}");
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
    let mut measure = |f: &dyn Fn() -> bool| {
        budget.reset_unlimited();
        let ok = f();
        (
            ok,
            budget.cpu_instruction_cost(),
            budget.memory_bytes_cost(),
        )
    };
    let spend =
        measure(&|| t.payer_execute(&t.token, "transfer", t.exec_transfer_args(&to, 300)) == "ok");
    let reject =
        measure(&|| t.payer_execute(&t.token, "transfer", t.exec_transfer_args(&to, 1)) == "ok");
    let capture = measure(&|| t.capture(&t.merchant, rules[0], &t.merchant, 50));
    std::println!(
        "BUDGET wasm 14 holds: payer execute spend cpu={} mem={}; rejected spend cpu={} mem={}; capture cpu={} mem={}",
        spend.1, spend.2, reject.1, reject.2, capture.1, capture.2
    );
    assert!(spend.0 && !reject.0 && capture.0);
    // Soroban per-transaction limits: 100M CPU instructions, 40 MB memory.
    assert!(spend.1 < 100_000_000 && reject.1 < 100_000_000 && capture.1 < 100_000_000);
    assert!(spend.2 < 40 * 1024 * 1024);
}

// ---------------------------------------------------------------- install through the account

#[test]
fn hold_over_free_balance_rejected() {
    let t = T::new();
    t.create_hold(&t.merchant, 700, UNTIL);
    let r = t.try_add_rule(
        kit::ContextRuleType::CallContract(t.token.clone()),
        Some(UNTIL),
        t.merchant_signers(&t.other_merchant),
        t.hold_policies(&t.other_merchant, 301),
    );
    assert_eq!(r.unwrap_err(), install_err(ArrhaError::InsufficientFunds));
}

#[test]
fn self_hold_cannot_drain_held_funds() {
    // Attack: payer opens a hold to an address it controls for funds already held
    // for a merchant, then "captures" them.
    let t = T::new();
    t.create_hold(&t.merchant, 600, UNTIL);
    let own = t.e.register(Approver, ());
    let r = t.try_add_rule(
        kit::ContextRuleType::CallContract(t.token.clone()),
        Some(UNTIL),
        t.merchant_signers(&own),
        t.hold_policies(&own, 1_000),
    );
    assert_eq!(r.unwrap_err(), install_err(ArrhaError::InsufficientFunds));
    // A self-hold within the free 400 is just the payer spending free funds.
    let rule = t
        .try_add_rule(
            kit::ContextRuleType::CallContract(t.token.clone()),
            Some(UNTIL),
            t.merchant_signers(&own),
            t.hold_policies(&own, 400),
        )
        .unwrap();
    assert!(t.capture(&own, rule, &own, 400));
    assert_eq!(t.balance(), 600);
    assert_eq!(t.pol().held_total(&t.account), 600);
}

#[test]
fn malformed_holds_rejected_by_install() {
    let t = T::new();
    let ct = kit::ContextRuleType::CallContract(t.token.clone());
    let none: Option<u32> = None;
    let cases = [
        (
            kit::ContextRuleType::Default,
            Some(UNTIL),
            t.merchant_signers(&t.merchant),
            ArrhaError::InvalidInstall,
        ),
        (
            ct.clone(),
            none,
            t.merchant_signers(&t.merchant),
            ArrhaError::InvalidDuration,
        ),
        (
            ct.clone(),
            Some(UNTIL),
            vec![
                &t.e,
                kit::Signer::Delegated(t.merchant.clone()),
                kit::Signer::Delegated(t.payer.clone()),
            ],
            ArrhaError::InvalidInstall,
        ),
    ];
    // The add_context_rule call lands one ledger later; one more is past the limit.
    let too_long = Some(t.e.ledger().sequence() + 2 + MAX_HOLD_LEDGERS);
    let r = t.try_add_rule(
        ct.clone(),
        too_long,
        t.merchant_signers(&t.merchant),
        t.hold_policies(&t.merchant, 10),
    );
    assert_eq!(r.unwrap_err(), install_err(ArrhaError::InvalidDuration));
    for (ctype, until, signers, code) in cases {
        let r = t.try_add_rule(ctype, until, signers, t.hold_policies(&t.merchant, 10));
        assert_eq!(r.unwrap_err(), install_err(code));
    }
    let r = t.try_add_rule(
        ct,
        Some(UNTIL),
        t.merchant_signers(&t.merchant),
        t.hold_policies(&t.merchant, 0),
    );
    assert_eq!(r.unwrap_err(), install_err(ArrhaError::InvalidAmount));
}

// ---------------------------------------------------------------- guard: management (spike S3)

#[test]
fn payer_cannot_remove_active_hold_rule() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    assert!(!t.remove_rule(rule));
}

#[test]
fn payer_cannot_shorten_hold() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    let e = &t.e;
    let v = Some(START + 1);
    assert!(!t.payer_self_call(
        "update_context_rule_valid_until",
        std::vec![sv(e, rule), sv(e, v)],
        || t.acct()
            .try_update_context_rule_valid_until(&rule, &v)
            .is_ok()
    ));
}

#[test]
fn payer_cannot_change_active_hold_rule_signers_or_policies() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    let e = &t.e;
    let pid = t.acct().get_policy_id(&t.policy);
    assert!(
        !t.payer_self_call("remove_policy", std::vec![sv(e, rule), sv(e, pid)], || t
            .acct()
            .try_remove_policy(&rule, &pid)
            .is_ok())
    );
    let s = kit::Signer::Delegated(t.payer.clone());
    assert!(!t.payer_self_call(
        "add_signer",
        std::vec![sv(e, rule), sv(e, s.clone())],
        || t.acct().try_add_signer(&rule, &s).is_ok()
    ));
    let sid = t
        .acct()
        .get_signer_id(&kit::Signer::Delegated(t.merchant.clone()));
    assert!(
        !t.payer_self_call("remove_signer", std::vec![sv(e, rule), sv(e, sid)], || t
            .acct()
            .try_remove_signer(&rule, &sid)
            .is_ok())
    );
    let blocker = e.register(Approver, ());
    let p: Val = ().into_val(e);
    assert!(!t.payer_self_call(
        "add_policy",
        std::vec![sv(e, rule), sv(e, blocker.clone()), sv(e, p)],
        || t.acct().try_add_policy(&rule, &blocker, &p).is_ok()
    ));
    assert!(
        t.capture(&t.merchant, rule, &t.merchant, 200),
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
    let pid = t.acct().get_policy_id(&t.policy);
    assert!(
        !t.payer_self_call("remove_policy", std::vec![sv(e, a), sv(e, pid)], || t
            .acct()
            .try_remove_policy(&a, &pid)
            .is_ok())
    );
    let s = kit::Signer::Delegated(t.payer.clone());
    assert!(
        !t.payer_self_call("add_signer", std::vec![sv(e, a), sv(e, s.clone())], || t
            .acct()
            .try_add_signer(&a, &s)
            .is_ok())
    );
    // Even with the payer picking hold rule A, the closed hold rejects.
    let to = shop(&t);
    t.auth(&t.payer, a, t.transfer_inv(&t.account, &to, 900));
    assert!(t.token().try_transfer(&t.account, &to, &900).is_err());
    assert!(t.remove_rule(a), "deleting the closed rule is fine");
    assert_eq!(t.balance(), 1_000);
}

#[test]
fn payer_cannot_remove_guard() {
    let t = T::new();
    let e = &t.e;
    let pid = t.acct().get_policy_id(&t.policy);
    // Forbidden even with nothing held: the guard is permanent.
    assert!(
        !t.payer_self_call("remove_policy", std::vec![sv(e, 0u32), sv(e, pid)], || t
            .acct()
            .try_remove_policy(&0, &pid)
            .is_ok())
    );
    assert!(!t.remove_rule(0));
    t.create_hold(&t.merchant, 200, UNTIL);
    assert!(
        !t.payer_self_call("remove_policy", std::vec![sv(e, 0u32), sv(e, pid)], || t
            .acct()
            .try_remove_policy(&0, &pid)
            .is_ok())
    );
    assert!(!t.remove_rule(0));
    let sid = t
        .acct()
        .get_signer_id(&kit::Signer::Delegated(t.payer.clone()));
    assert!(
        !t.payer_self_call("remove_signer", std::vec![sv(e, 0u32), sv(e, sid)], || t
            .acct()
            .try_remove_signer(&0, &sid)
            .is_ok())
    );
    let v = Some(START + 5);
    assert!(!t.payer_self_call(
        "update_context_rule_valid_until",
        std::vec![sv(e, 0u32), sv(e, v)],
        || t.acct().try_update_context_rule_valid_until(&0, &v).is_ok()
    ));
    assert_eq!(t.pol().guarded_token(&t.account), Some(t.token.clone()));
}

#[test]
fn payer_cannot_add_unguarded_rule() {
    let t = T::new();
    let e = &t.e;
    let signers = vec![e, kit::Signer::Delegated(t.payer.clone())];
    // Without any hold too: an unguarded rule added now would bypass later holds.
    let r = t.try_add_rule(
        kit::ContextRuleType::Default,
        None,
        signers.clone(),
        Map::new(e),
    );
    assert!(r.is_err());
    t.create_hold(&t.merchant, 200, UNTIL);
    let r = t.try_add_rule(
        kit::ContextRuleType::CallContract(t.token.clone()),
        None,
        signers.clone(),
        Map::new(e),
    );
    assert!(r.is_err());
    // A second guard with the payer as signer.
    let g = InstallParams::Guard(GuardParams {
        token: t.token.clone(),
    });
    let r = t.try_add_rule(
        kit::ContextRuleType::Default,
        None,
        signers,
        map![e, (t.policy.clone(), g.into_val(e))],
    );
    assert_eq!(r.unwrap_err(), install_err(ArrhaError::GuardExists));
    assert_eq!(t.acct().get_context_rules_count(), 2);
}

#[test]
fn payer_cannot_upgrade() {
    let t = T::new();
    let e = &t.e;
    let hash = BytesN::from_array(e, &[7u8; 32]);
    let op = t.payer.clone();
    t.auth(
        &t.payer,
        0,
        inv(
            &t.account,
            "upgrade",
            std::vec![sv(e, hash.clone()), sv(e, op.clone())],
        ),
    );
    expect_auth_fail(t.acct().try_upgrade(&hash, &op));
}

#[test]
fn payer_cannot_pick_hold_rule_for_self_calls() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    let e = &t.e;
    t.auth(
        &t.payer,
        rule,
        inv(&t.account, "remove_context_rule", std::vec![sv(e, rule)]),
    );
    assert!(t.acct().try_remove_context_rule(&rule).is_err());
    // Nor for a transfer: the payer is not the hold's signer.
    let to = shop(&t);
    t.auth(&t.payer, rule, t.transfer_inv(&t.account, &to, 10));
    assert!(t.token().try_transfer(&t.account, &to, &10).is_err());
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
    expect_auth_fail(t.token().try_approve(&t.account, &spender, &1, &500));
    t.create_hold(&t.merchant, 200, UNTIL);
    t.auth(&t.payer, 0, root);
    expect_auth_fail(t.token().try_approve(&t.account, &spender, &1, &500));
    let args = vec![
        e,
        t.account.into_val(e),
        spender.into_val(e),
        1i128.into_val(e),
        500u32.into_val(e),
    ];
    assert_ne!(t.payer_execute(&t.token, "approve", args), "ok");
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
    let r = DrainerClient::new(e, &drainer).try_drain(&t.token, &t.account, &to, &900);
    assert!(r.is_err());
    assert_eq!(t.balance(), 1_000);
}

#[test]
#[should_panic]
fn drain_through_third_party_contract_panics() {
    let t = T::new();
    t.create_hold(&t.merchant, 200, UNTIL);
    let e = &t.e;
    let drainer = e.register(Drainer, ());
    let to = shop(&t);
    t.auth(&t.payer, 0, t.transfer_inv(&t.account, &to, 10));
    DrainerClient::new(e, &drainer).drain(&t.token, &t.account, &to, &10);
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
    let r = DrainerClient::new(e, &drainer).try_drain(&t.token, &t.account, &to, &900);
    assert!(r.is_ok(), "{r:?}");
}

#[test]
fn execute_into_third_party_contract_keeps_held_funds() {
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
    let r = t.payer_execute(&drainer, "drain", args);
    assert_ne!(r, "ok");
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
    assert!(t
        .pol()
        .try_enforce(&ctx_typed, &signers, &rule_oz, &t.account)
        .is_err());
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
    assert_ne!(t.payer_execute(&t.policy, "enforce", args), "ok");
    assert_eq!(t.pol().held_total(&t.account), 200);
}

#[test]
fn payer_cannot_release_on_merchant_behalf_through_execute() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    let e = &t.e;
    let args: Vec<Val> = vec![e, t.account.into_val(e), rule.into_val(e)];
    assert_ne!(t.payer_execute(&t.policy, "release", args), "ok");
    assert_eq!(t.pol().held_total(&t.account), 200);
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
