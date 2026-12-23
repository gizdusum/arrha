//! Rule changes that arrive together with the call that creates the rule (audit 4, 24 Dec).
//!
//! The account checks every context of an auth entry before any of them runs, and rule ids
//! come from a counter. Until 24 Dec the guard let a change through when the rule id had no
//! hold record, so one signature could add a hold and strip the policy from its rule. That
//! left an unguarded `CallContract(token)` rule that drained other merchants' holds. Every
//! attack here is refused; the honest flows that share an entry keep working.
use super::batch::{to_list, Batcher, BatcherClient, Call};
use super::*;
use crate::ArrhaError;
use arrha_factory::ArrhaFactoryClient;

const UNTIL: u32 = START + 1_000;

/// A factory wallet and a contract that batches calls under one auth entry.
fn setup() -> (T, Address) {
    let t = T::wallet(Wallet::Factory);
    let b = t.e.register(Batcher, ());
    (t, b)
}

fn call(t: &T, f: &'static str, args: Vec<Val>) -> Call {
    (t.account.clone(), f, args)
}

fn remove_policy(t: &T, rule: u32, policy_id: u32) -> Call {
    let e = &t.e;
    call(
        t,
        "remove_policy",
        vec![e, rule.into_val(e), policy_id.into_val(e)],
    )
}

fn delegated(a: &Address) -> kit::Signer {
    kit::Signer::Delegated(a.clone())
}

/// The audit's worst case: the merchant's checks have passed, then the payer tries to plant
/// an unguarded rule through a one-unit hold for an address they control.
fn back_door_is_refused(t: &T) {
    let b = t.e.register(Batcher, ());
    let hold = t.create_hold(&t.merchant, 600, UNTIL);
    t.next_ledger();
    let next = hold.checked_add(1).unwrap();
    let pid = t.acct().get_policy_id(&t.policy);
    let calls = [
        t.add_hold(&t.other_merchant, 1),
        remove_policy(t, next, pid),
    ];
    fails_with(ArrhaError::Forbidden, || t.batch(&b, &calls));

    // Nothing was added, and the merchant still gets the full hold.
    assert_eq!(t.acct().get_context_rules_count(), 2);
    assert_eq!(t.pol().held_total(&t.account), 600);
    assert_eq!(t.capture(&t.merchant, hold, &t.merchant, 600), Ok(()));
    assert_eq!(t.balance(), 400);
}

#[test]
fn back_door_next_to_an_active_hold_is_refused() {
    back_door_is_refused(&T::wallet(Wallet::Factory));
}

#[test]
fn back_door_is_refused_by_the_release_wasm() {
    back_door_is_refused(&T::build(Some(&release_wasm()), Wallet::Factory));
}

/// Before any hold, and in the same signature as the honest hold.
#[test]
fn back_door_before_or_with_the_honest_hold_is_refused() {
    let (t, b) = setup();
    t.next_ledger();
    let pid = t.acct().get_policy_id(&t.policy);
    let accomplice = &t.other_merchant;
    fails_with(ArrhaError::Forbidden, || {
        t.batch(&b, &[t.add_hold(accomplice, 1), remove_policy(&t, 1, pid)])
    });
    let calls = [
        t.add_hold(&t.merchant, 600),
        t.add_hold(accomplice, 1),
        remove_policy(&t, 2, pid),
    ];
    fails_with(ArrhaError::Forbidden, || t.batch(&b, &calls));
    // Order does not matter: the check runs before either call.
    let calls = [remove_policy(&t, 1, pid), t.add_hold(accomplice, 1)];
    fails_with(ArrhaError::Forbidden, || t.batch(&b, &calls));
    assert_eq!(t.acct().get_context_rules_count(), 1);
}

/// No change of any kind to a hold rule in the entry that creates it.
#[test]
fn every_change_to_a_fresh_hold_rule_is_refused() {
    let (t, b) = setup();
    let e = &t.e;
    let id: Val = 1u32.into_val(e);
    let extra = delegated(&t.other_merchant);
    let pid = t.acct().get_policy_id(&t.policy);
    let changes: [(&str, Vec<Val>); 8] = [
        ("remove_context_rule", vec![e, id]),
        (
            "update_context_rule_valid_until",
            vec![e, id, Some(START + 10).into_val(e)],
        ),
        ("remove_policy", vec![e, id, pid.into_val(e)]),
        ("add_policy", vec![e, id, b.into_val(e), 0u32.into_val(e)]),
        ("remove_signer", vec![e, id, 1u32.into_val(e)]),
        ("add_signer", vec![e, id, extra.into_val(e)]),
        (
            "batch_add_signer",
            vec![e, id, vec![e, extra.clone()].into_val(e)],
        ),
        (
            "update_context_rule_name",
            vec![e, id, String::from_str(e, "n").into_val(e)],
        ),
    ];
    for (f, args) in changes {
        t.next_ledger();
        let calls = [t.add_hold(&t.merchant, 600), call(&t, f, args)];
        assert_eq!(
            outcome(|| t.batch(&b, &calls)),
            rejected(ArrhaError::Forbidden),
            "{f}"
        );
        assert_eq!(t.acct().get_context_rules_count(), 1, "{f}");
    }
}

/// Control: with one auth entry per call the hold exists when the change is checked.
#[test]
fn change_in_its_own_entry_sees_the_active_hold() {
    let (t, b) = setup();
    t.next_ledger();
    let pid = t.acct().get_policy_id(&t.policy);
    let calls = [t.add_hold(&t.other_merchant, 1), remove_policy(&t, 1, pid)];
    fails_with(ArrhaError::BlockedWhileHeld, || t.each(&b, &calls));
}

// ------------------------------------------------------------- the payer's own rule

/// The payer's rule with a second signer; returns both signer ids.
fn two_signers(t: &T) -> (u32, u32) {
    let e = &t.e;
    let second = delegated(&t.other_merchant);
    let args = std::vec![sv(e, 0u32), sv(e, second.clone())];
    let r = t.payer_self_call("add_signer", args, || {
        t.acct().add_signer(&0, &second);
    });
    assert_eq!(r, Ok(()));
    (
        t.acct().get_signer_id(&delegated(&t.payer)),
        t.acct().get_signer_id(&second),
    )
}

fn remove_signer(t: &T, id: u32) -> Call {
    let e = &t.e;
    call(
        t,
        "remove_signer",
        vec![e, 0u32.into_val(e), id.into_val(e)],
    )
}

/// Audit 4, F2: each removal used to see two signers, so both passed and the wallet was
/// locked for good.
#[test]
fn both_signers_cannot_leave_in_one_entry() {
    let (t, b) = setup();
    let (payer, second) = two_signers(&t);
    t.next_ledger();
    let both = [remove_signer(&t, payer), remove_signer(&t, second)];
    let other = t.other_merchant.clone();
    fails_with(ArrhaError::Forbidden, || {
        t.batch_with(&b, &both, &[0, 0, 0], &other)
    });
    assert_eq!(t.acct().get_context_rule(&0).signers.len(), 2);

    // One at a time works, down to the last signer, who stays.
    t.next_ledger();
    t.batch_with(&b, &[remove_signer(&t, second)], &[0, 0], &other);
    assert_eq!(
        t.acct().get_context_rule(&0).signers,
        vec![&t.e, delegated(&t.payer)]
    );
    t.next_ledger();
    fails_with(ArrhaError::Forbidden, || {
        t.batch(&b, &[remove_signer(&t, payer)])
    });
    let to = Address::generate(&t.e);
    assert_eq!(t.payer_transfer(&to, 1), Ok(()), "the wallet still works");
}

/// The same across two transactions of one ledger is strict; the next ledger is free again.
#[test]
fn one_signer_removal_per_ledger() {
    let (t, b) = setup();
    let e = &t.e;
    let (_, second) = two_signers(&t);
    let third = delegated(&t.merchant);
    let add = call(
        &t,
        "add_signer",
        vec![e, 0u32.into_val(e), third.into_val(e)],
    );
    let other = t.other_merchant.clone();
    t.next_ledger();
    t.batch_with(&b, &[add], &[0, 0], &other);
    let third = t.acct().get_signer_id(&third);

    // Three signers now; the rule needs all of them, so sign as all three.
    let remove = |id: u32| {
        let args = std::vec![sv(e, 0u32), sv(e, id)];
        let root = inv(&t.account, "remove_signer", args);
        let signers = if id == third {
            std::vec![&t.payer, &t.other_merchant, &t.merchant]
        } else {
            std::vec![&t.payer, &t.other_merchant]
        };
        t.auth_many(&signers, 0, root);
        outcome(|| t.acct().remove_signer(&0, &id))
    };
    let (first, again) = t.same_ledger(|| (remove(third), remove(second)));
    assert_eq!(first, Ok(()));
    assert_eq!(again, rejected(ArrhaError::Forbidden));
    t.next_ledger();
    assert_eq!(remove(second), Ok(()));
    assert_eq!(t.acct().get_context_rule(&0).signers.len(), 1);
}

/// Signer and policy ids are counters too: a removal may name only what is on the rule
/// before the entry runs.
#[test]
fn predicted_signer_and_policy_ids_are_refused() {
    let (t, b) = setup();
    let e = &t.e;
    let payer = t.acct().get_signer_id(&delegated(&t.payer));
    let add = |a: &Address| {
        call(
            &t,
            "add_signer",
            vec![e, 0u32.into_val(e), delegated(a).into_val(e)],
        )
    };
    // One signer now: adding another in the same entry does not free the first to leave.
    t.next_ledger();
    let swap = [add(&t.merchant), remove_signer(&t, payer)];
    fails_with(ArrhaError::Forbidden, || t.batch(&b, &swap));

    // Two signers: the id the next signer will get is not removable yet.
    let (_, second) = two_signers(&t);
    t.next_ledger();
    let predicted = second.checked_add(1).unwrap();
    let calls = [add(&t.merchant), remove_signer(&t, predicted)];
    let other = t.other_merchant.clone();
    fails_with(ArrhaError::Forbidden, || {
        t.batch_with(&b, &calls, &[0, 0, 0], &other)
    });

    let (t, b) = setup();
    let e = &t.e;
    let blocker = e.register(Blocker, ());
    let add_policy = call(
        &t,
        "add_policy",
        vec![e, 0u32.into_val(e), blocker.into_val(e), 0u32.into_val(e)],
    );
    t.next_ledger();
    let predicted = t.acct().get_policy_id(&t.policy).checked_add(1).unwrap();
    let calls = [add_policy, remove_policy(&t, 0, predicted)];
    fails_with(ArrhaError::Forbidden, || t.batch(&b, &calls));
}

// ------------------------------------------------------------- honest flows in one entry

#[test]
fn several_holds_in_one_entry_pass() {
    let (t, b) = setup();
    t.next_ledger();
    let calls = [
        t.add_hold(&t.merchant, 300),
        t.add_hold(&t.other_merchant, 200),
        t.add_hold(&t.merchant, 100),
    ];
    t.batch(&b, &calls);
    assert_eq!(t.pol().held_total(&t.account), 600);
    assert_eq!(t.capture(&t.merchant, 1, &t.merchant, 300), Ok(()));
    let m = &t.other_merchant;
    assert_eq!(t.capture(m, 2, m, 200), Ok(()));
    assert_eq!(t.capture(&t.merchant, 3, &t.merchant, 100), Ok(()));
}

/// A closed hold removed and a new one opened with one signature.
#[test]
fn cleanup_and_new_hold_in_one_entry_pass() {
    let (t, b) = setup();
    let e = &t.e;
    let closed = t.create_hold(&t.merchant, 10, UNTIL);
    assert_eq!(t.release(closed), Ok(()));
    t.next_ledger();
    let cleanup = call(&t, "remove_context_rule", vec![e, closed.into_val(e)]);
    t.batch(&b, &[cleanup, t.add_hold(&t.merchant, 900)]);
    assert_eq!(t.acct().get_context_rules_count(), 2);
    assert_eq!(t.pol().held_total(&t.account), 900);
    // Ids are never reused, so an old id cannot point at a new rule.
    assert_eq!(t.pol().get_holds(&t.account).get(0).unwrap().rule_id, 2);
}

/// Wallet creation, funding and the first hold in one transaction.
#[test]
fn wallet_creation_funding_and_hold_in_one_transaction_pass() {
    let (mut t, b) = setup();
    let e = t.e.clone();
    let salt = BytesN::from_array(&e, &[9; 32]);
    let signers: Vec<Signer> = vec![&e, Signer::Delegated(t.payer.clone())];
    let factory = ArrhaFactoryClient::new(&e, &t.factory);
    let faucet = e.register(Approver, ());
    e.mock_all_auths_allowing_non_root_auth();
    StellarAssetClient::new(&e, &t.token).mint(&faucet, &1_000);
    e.set_auths(&[]);
    t.account = factory.account_address(&salt, &signers);

    assert!(!factory.is_arrha_account(&t.account));

    let (salt, signers): (Val, Val) = (salt.into_val(&e), signers.into_val(&e));
    let deploy: Call = (t.factory.clone(), "deploy", vec![&e, salt, signers]);
    let fund: Call = (
        t.token.clone(),
        "transfer",
        vec![
            &e,
            faucet.into_val(&e),
            t.account.into_val(&e),
            1_000i128.into_val(&e),
        ],
    );
    let hold = t.add_hold(&t.merchant, 600);
    let mut entries = t.each_entries(&[(hold.clone(), 0, t.payer.clone())]);
    let fund_inv = t.transfer_inv(&faucet, &t.account, 1_000);
    entries.push(entry(&faucet, 77, ScVal::Void, fund_inv));
    e.set_auths(&entries);
    BatcherClient::new(&e, &b).run_each(&to_list(&e, &[deploy, fund, hold]));

    assert!(factory.is_arrha_account(&t.account));
    assert_eq!(t.pol().held_total(&t.account), 600);
    assert_eq!(t.capture(&t.merchant, 1, &t.merchant, 600), Ok(()));
    assert_eq!(t.balance(), 400);
}

// ------------------------------------------------- known behaviour (docs/LIMITATIONS.md)

/// A policy that refuses everything.
#[contract]
pub struct Blocker;

#[contractimpl]
impl Blocker {
    pub fn install(_e: Env, _p: Val, _r: Val, _a: Address) {}
    pub fn enforce(e: Env, _c: Val, _s: Val, _r: Val, _a: Address) {
        soroban_sdk::panic_with_error!(&e, E::X);
    }
}

/// Known limit (audit 4, F3): a payer who signs a refusing policy onto their own rule locks
/// themselves out. The merchant is not affected.
#[test]
fn a_blocking_policy_locks_the_payer_but_not_the_merchant() {
    let (t, _) = setup();
    let e = &t.e;
    let hold = t.create_hold(&t.merchant, 600, UNTIL);
    let blocker = e.register(Blocker, ());
    let p: Val = 0u32.into_val(e);
    let args = std::vec![sv(e, 0u32), sv(e, blocker.clone()), sv(e, p)];
    let r = t.payer_self_call("add_policy", args, || {
        t.acct().add_policy(&0, &blocker, &p);
    });
    assert_eq!(r, Ok(()));
    let id = t.acct().get_policy_id(&blocker);
    let r = t.payer_self_call("remove_policy", std::vec![sv(e, 0u32), sv(e, id)], || {
        t.acct().remove_policy(&0, &id)
    });
    assert_eq!(r, Err(E::X as u32), "the blocker refuses its own removal");
    assert_eq!(t.capture(&t.merchant, hold, &t.merchant, 600), Ok(()));
}

/// Known limit (audit 4, F4): a capture is booked when it is authorized. If payer and
/// merchant both sign an entry that declares the transfer and never runs it, the record and
/// `hold_captured` name a payment that did not happen. Other holds stay fully funded.
#[test]
fn a_declared_capture_is_booked_without_a_transfer() {
    let (t, b) = setup();
    let e = &t.e;
    let m = t.other_merchant.clone();
    let declared = t.create_hold(&m, 600, UNTIL);
    let honest = t.create_hold(&t.merchant, 400, UNTIL);
    t.next_ledger();
    let none = Vec::<(Address, Symbol, Vec<Val>)>::new(e);
    let mut root = inv(
        &b,
        "run",
        std::vec![sv(e, t.account.clone()), sv(e, none.clone())],
    );
    let transfer = t.transfer_inv(&t.account, &m, 600);
    root.sub_invocations = std::vec![transfer].try_into().unwrap();
    let n = t.next_nonce();
    let ids = vec![e, 0u32, declared];
    let payload = AuthPayload {
        signers: map![
            e,
            (Signer::Delegated(t.payer.clone()), Bytes::new(e)),
            (Signer::Delegated(m.clone()), Bytes::new(e))
        ],
        context_rule_ids: ids.clone(),
    };
    let pre = AuthDigestPreimage {
        account: t.account.clone(),
        signature_payload: payload_hash(e, n, &root),
        context_rule_ids: ids,
    };
    let check = inv(&t.account, "__check_auth", std::vec![sv(e, pre)]);
    e.set_auths(&[
        entry(&t.account, n, sv(e, payload), root),
        entry(&t.payer, signer_nonce(n), ScVal::Void, check.clone()),
        entry(&m, signer_nonce(n), ScVal::Void, check),
    ]);
    BatcherClient::new(e, &b).run(&t.account, &none);

    let record = t.pol().get_hold(&t.account, &declared).unwrap();
    assert_eq!(record.captured, 600);
    assert_eq!(t.token().balance(&m), 0, "nothing was paid");
    assert_eq!(t.balance(), 1_000);
    assert_eq!(t.capture(&t.merchant, honest, &t.merchant, 400), Ok(()));
}

/// Allowance calls with the account as owner and spender move nothing.
#[test]
fn allowance_calls_on_itself_move_nothing() {
    let (t, _) = setup();
    let e = &t.e;
    t.create_hold(&t.merchant, 600, UNTIL);
    let to = Address::generate(e);
    let (a, amount): (Val, Val) = (t.account.into_val(e), 500i128.into_val(e));
    let from = vec![e, a, a, to.into_val(e), amount];
    assert!(t.payer_execute(&t.token, "transfer_from", from).is_err());
    let burn = vec![e, a, a, amount];
    assert!(t.payer_execute(&t.token, "burn_from", burn).is_err());
    assert_eq!(t.balance(), 1_000);
}
