//! Adversarial cases that `docs/test-coverage.md` found missing or only weakly covered
//! (18 Dec audit): removal of hold rules in every state, the guard on factory wallets,
//! capture at the expiry edge by landing ledger, replayed capture auth, and fourteen
//! concurrent holds with interleaved captures. Real kit account wasm, real SAC, real
//! auth entries, as in `integration`. Audit 3 (F1) added the payer over-committing
//! through an accomplice capture; the ordering variants are in `batch`.
use super::*;
use crate::ArrhaError;

const UNTIL: u32 = START + 1_000;

fn shop(t: &T) -> Address {
    Address::generate(&t.e)
}

/// Removal of hold rules, by state: only active holds and the guard are protected.
#[test]
fn hold_rule_removal_by_state() {
    let t = T::new();
    let active = t.create_hold(&t.merchant, 100, UNTIL);
    let partly = t.create_hold(&t.merchant, 100, UNTIL);
    let captured = t.create_hold(&t.other_merchant, 100, UNTIL);
    let released = t.create_hold(&t.merchant, 100, UNTIL);
    let expiring = t.create_hold(&t.other_merchant, 100, START + 30);

    assert_eq!(t.capture(&t.merchant, partly, &t.merchant, 40), Ok(()));
    let m = &t.other_merchant;
    assert_eq!(t.capture(m, captured, m, 100), Ok(()));
    assert_eq!(t.release(released), Ok(()));
    t.e.ledger().set_sequence_number(START + 31);

    // Active (untouched or partly captured): refused.
    let blocked = rejected(ArrhaError::BlockedWhileHeld);
    assert_eq!(t.remove_rule(active), blocked);
    assert_eq!(t.remove_rule(partly), blocked);
    // Closed (fully captured, released, expired): removable, with other holds active.
    for rule in [captured, released, expiring] {
        assert_eq!(t.remove_rule(rule), Ok(()), "closed rule {rule}");
        assert!(t.acct().try_get_context_rule(&rule).is_err());
        assert_eq!(t.pol().get_hold(&t.account, &rule), None);
    }
    // The guard stays, and the active holds still bind.
    assert_eq!(t.remove_rule(0), rejected(ArrhaError::Forbidden));
    assert_eq!(t.pol().held_total(&t.account), 160);
    assert_eq!(t.acct().get_context_rules_count(), 3);
    assert_eq!(
        t.exec_transfer(&shop(&t), 741),
        rejected(ArrhaError::BelowHeld)
    );
}

/// The "remove closed holds" flow of the web wallet, on a wallet made by the factory.
#[test]
fn factory_wallet_removal_rules() {
    let t = T::wallet(Wallet::Factory);
    let active = t.create_hold(&t.merchant, 300, UNTIL);
    let done = t.create_hold(&t.merchant, 200, UNTIL);
    assert_eq!(t.capture(&t.merchant, done, &t.merchant, 200), Ok(()));

    assert_eq!(
        t.remove_rule(active),
        rejected(ArrhaError::BlockedWhileHeld)
    );
    assert_eq!(t.remove_rule(0), rejected(ArrhaError::Forbidden));
    let e = &t.e;
    let pid = t.acct().get_policy_id(&t.policy);
    let r = t.payer_self_call("remove_policy", std::vec![sv(e, 0u32), sv(e, pid)], || {
        t.acct().remove_policy(&0, &pid)
    });
    assert_eq!(r, rejected(ArrhaError::Forbidden), "guard policy");
    assert_eq!(t.remove_rule(done), Ok(()));

    // After the last hold closes, its rule goes too; the guard never does.
    assert_eq!(t.release(active), Ok(()));
    assert_eq!(t.remove_rule(active), Ok(()));
    assert_eq!(t.remove_rule(0), rejected(ArrhaError::Forbidden));
    assert_eq!(t.acct().get_context_rules_count(), 1);
}

/// valid_until is the last ledger a capture can land in; the next ledger is too late.
#[test]
fn capture_lands_on_valid_until_but_not_one_ledger_later() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);

    t.e.ledger().set_sequence_number(UNTIL - 1);
    assert_eq!(t.capture(&t.merchant, rule, &t.merchant, 50), Ok(()));
    assert_eq!(t.e.ledger().sequence(), UNTIL, "landed on valid_until");
    assert_eq!(
        t.pol().held_total(&t.account),
        150,
        "still held at valid_until"
    );

    assert_eq!(
        t.capture(&t.merchant, rule, &t.merchant, 50),
        Err(OZ_UNVALIDATED_CONTEXT)
    );
    assert_eq!(t.e.ledger().sequence(), UNTIL + 1, "one ledger later");
    assert_eq!(t.pol().get_hold(&t.account, &rule).unwrap().captured, 50);
    assert_eq!(
        t.pol().held_total(&t.account),
        0,
        "nothing held after expiry"
    );
    assert_eq!(t.balance(), 950);
}

/// The account entry and the merchant's signer entry of one capture.
fn capture_entries(
    t: &T,
    rule: u32,
    n: i64,
    signer_n: i64,
    amount: i128,
) -> [soroban_sdk::xdr::SorobanAuthorizationEntry; 2] {
    let e = &t.e;
    let root = t.transfer_inv(&t.account, &t.merchant, amount);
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
    [
        entry(&t.account, n, sv(e, payload), root),
        entry(&t.merchant, signer_n, ScVal::Void, check),
    ]
}

/// A used capture authorization cannot be replayed later, nor its merchant signature
/// reused under a fresh account nonce. Each rejection is paired with a control that
/// differs only in the property under test (the host rejects without a contract code).
#[test]
fn replayed_capture_auth_rejected_later_and_rebound() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, UNTIL);
    let send = |entries: &[soroban_sdk::xdr::SorobanAuthorizationEntry]| {
        t.e.set_auths(entries);
        outcome(|| t.token().transfer(&t.account, &t.merchant, &10))
    };

    let first = capture_entries(&t, rule, 7_001, signer_nonce(7_001), 10);
    assert_eq!(send(&first), Ok(()), "control: the original capture");

    // Replay several ledgers later: refused, nothing moves.
    t.e.ledger().set_sequence_number(START + 500);
    assert!(send(&first).is_err());
    assert_eq!(t.pol().get_hold(&t.account, &rule).unwrap().captured, 10);

    // The merchant's used __check_auth entry, re-paired with a fresh account entry: the
    // signature covers the old nonce, so the fresh entry is not authorized by it.
    let fresh = capture_entries(&t, rule, 7_002, signer_nonce(7_002), 10);
    let rebound = [fresh[0].clone(), first[1].clone()];
    assert!(send(&rebound).is_err());
    assert_eq!(t.pol().get_hold(&t.account, &rule).unwrap().captured, 10);

    // Control: the same fresh pair, properly signed, goes through once.
    assert_eq!(send(&fresh), Ok(()));
    assert_eq!(t.pol().get_hold(&t.account, &rule).unwrap().captured, 20);
    assert_eq!(t.balance(), 980);
}

/// Fourteen holds (the maximum) for two merchants, partial captures interleaved across
/// holds, payer spends in between, and every cross-merchant or over-capture attempt
/// refused. The held total and balance are checked after every step.
#[test]
fn fourteen_holds_with_interleaved_captures() {
    let t = T::new();
    let to = shop(&t);
    let merchant = |i: u32| {
        if i.is_multiple_of(2) {
            t.merchant.clone()
        } else {
            t.other_merchant.clone()
        }
    };
    let mut rules = std::vec::Vec::new();
    for i in 0..14u32 {
        rules.push((t.create_hold(&merchant(i), 60, UNTIL + i), merchant(i)));
    }
    let mut captured = [0i128; 14];
    let mut spent = 0i128;
    let check = |captured: &[i128; 14], spent: i128| {
        let held: i128 = captured.iter().map(|c| 60 - c).sum();
        assert_eq!(t.pol().held_total(&t.account), held);
        assert_eq!(t.balance(), 1_000 - spent - captured.iter().sum::<i128>());
    };
    check(&captured, spent);

    // Free balance is 1000 - 840 = 160; the payer spends part of it.
    assert_eq!(t.exec_transfer(&to, 100), Ok(()));
    spent += 100;
    check(&captured, spent);

    // Round 1: 25 from even holds, ascending; round 2: 25 from odd holds, descending;
    // round 3: the last 35 from every hold, interleaved. Wrong merchant and over-capture
    // attempts in between.
    let order: std::vec::Vec<(usize, i128)> = (0..14)
        .step_by(2)
        .map(|i| (i, 25))
        .chain((1..14).step_by(2).rev().map(|i| (i, 25)))
        .chain([0, 13, 1, 12, 2, 11, 3, 10, 4, 9, 5, 8, 6, 7].map(|i| (i, 35)))
        .collect();
    for (i, amount) in order {
        let (rule, m) = &rules[i];
        let other = rules[(i + 1) % 14].1.clone();
        // The other merchant cannot capture through this hold's rule.
        assert_eq!(
            t.capture(&other, *rule, &other, 1),
            Err(OZ_UNAUTHORIZED_SIGNER),
            "hold {i}: wrong merchant"
        );
        // More than what is left is refused.
        let over = 60 - captured[i] + 1;
        assert_eq!(
            t.capture(m, *rule, m, over),
            rejected(ArrhaError::OverCapture),
            "hold {i}: over-capture"
        );
        assert_eq!(
            t.capture(m, *rule, m, amount),
            Ok(()),
            "hold {i}: capture {amount}"
        );
        captured[i] += amount;
        check(&captured, spent);
        // The payer can never reach held funds between captures.
        let free = 1_000 - spent - 840;
        assert_eq!(
            t.exec_transfer(&to, free + 1),
            rejected(ArrhaError::BelowHeld)
        );
    }

    // Every hold is fully captured; the payer spends what is left and cleans up.
    assert_eq!(t.pol().held_total(&t.account), 0);
    assert_eq!(t.exec_transfer(&to, 60), Ok(()));
    for (rule, _) in &rules {
        assert_eq!(t.remove_rule(*rule), Ok(()));
    }
    assert_eq!(t.acct().get_context_rules_count(), 1);
    assert_eq!(t.balance(), 0);
}

/// Payer tries to over-commit (audit 3, F1): one auth entry carries a capture by a
/// merchant the payer controls and a new hold for an honest merchant. The capture is
/// booked at auth time, but the tokens it moves must not count as free for the new hold.
#[test]
fn payer_cannot_overcommit_with_accomplice_capture() {
    let (t, b, _) = super::batch::setup();
    let accomplice = t.other_merchant.clone();
    let h1 = t.create_hold(&accomplice, 1_000, UNTIL);
    t.next_ledger();
    let r = outcome(|| {
        t.batch_with(
            &b,
            &[
                t.add_hold(&t.merchant, 500),
                t.capture_call(&accomplice, 500),
            ],
            &[0, 0, h1],
            &accomplice,
        )
    });
    assert_eq!(r, rejected(ArrhaError::InsufficientFunds));
    // Nothing moved and no unfunded hold exists: the balance covers every active hold.
    assert_eq!(t.balance(), 1_000);
    assert_eq!(t.pol().held_total(&t.account), 1_000);
    assert!(t
        .pol()
        .get_holds(&t.account)
        .iter()
        .all(|h| h.merchant == accomplice));
    // The accomplice can still take only what its own hold allows.
    assert_eq!(t.capture(&accomplice, h1, &accomplice, 1_000), Ok(()));
    assert_eq!(
        t.capture(&accomplice, h1, &accomplice, 1),
        rejected(ArrhaError::HoldClosed)
    );
}
