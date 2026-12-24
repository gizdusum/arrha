//! The four promises of a hold, each as its own property.
//!
//! The model next door predicts every outcome. These tests predict none: they keep a book of
//! two things only, what the payer signed and which tokens really moved, and never read the
//! policy's own records to decide whether a promise held. Each one lets somebody try to break
//! its promise at random, and then checks that the promise is also exact (the last unit can be
//! captured, the last free unit can be spent), so refusing everything would not pass.
//!
//! - `never_captured_above_the_approved_amount` (M1)
//! - `never_captured_after_expiry` (M2)
//! - `open_holds_are_never_spendable` (M6, M8)
//! - `each_merchant_reaches_only_their_own_hold` (M3, M5)
//!
//! `ARRHA_MODEL_SEED` and `ARRHA_MODEL_RUNS` work here too.

use super::*;
use soroban_sdk::{auth::ContractContext, vec};
use stellar_accounts::smart_account::{ContextRule, ContextRuleType};

const RUNS: u64 = 12;

/// A hold as the payer signed it, and what its merchant has really received from it.
#[derive(Clone, Debug)]
struct Signed {
    rule: u32,
    merchant: usize,
    approved: i128,
    until: u32,
    received: i128,
}

impl Signed {
    fn left(&self) -> i128 {
        self.approved - self.received
    }
}

/// Everything of the token this test can see: the wallet, both merchants, the shop.
fn purse(w: &Wallet) -> [i128; 4] {
    [&w.account, &w.merchants[0], &w.merchants[1], &w.shop].map(|a| w.balance(a))
}

fn at(w: &Wallet, ledger: u32) {
    w.e.ledger().set_sequence_number(ledger);
}

/// Opens a hold, which must go through. Rule ids count up from 1.
fn open(w: &Wallet, book: &mut std::vec::Vec<Signed>, merchant: usize, approved: i128, until: u32) {
    let call = w.hold(&w.merchants[merchant], approved, until);
    assert_eq!(w.submit(&w.payer, &call), Ok(()), "setup: {book:?}");
    book.push(Signed {
        rule: u32::try_from(book.len()).unwrap() + 1,
        merchant,
        approved,
        until,
        received: 0,
    });
}

/// More money in the wallet, so that an empty wallet is never the reason for a refusal.
fn top_up(w: &Wallet, amount: i128) {
    w.e.mock_all_auths_allowing_non_root_auth();
    StellarAssetClient::new(&w.e, &w.token).mint(&w.account, &amount);
    w.e.set_auths(&[]);
}

/// Runs `f`. A refusal must move nothing; the caller checks what a success moved.
fn attempt(w: &Wallet, trace: &str, f: impl FnOnce() -> Outcome) -> (bool, [i128; 4]) {
    let before = purse(w);
    let result = f();
    assert_ne!(result, Err(HOST_CRASH), "{trace}");
    let after = purse(w);
    if result.is_err() {
        assert_eq!(before, after, "a refusal moved money{trace}");
    }
    (result.is_ok(), after)
}

/// A token call of the wallet's own, straight at the token or through the wallet's `execute`.
fn token_call(w: &Wallet, f: &'static str, args: Vec<Val>, rule: u32, execute: bool) -> Call {
    let e = &w.e;
    if !execute {
        return Call {
            target: w.token.clone(),
            f,
            args,
            rule,
        };
    }
    Call {
        target: w.account.clone(),
        f: "execute",
        args: vec![
            e,
            w.token.into_val(e),
            Symbol::new(e, f).into_val(e),
            args.into_val(e),
        ],
        rule,
    }
}

fn approve_args(w: &Wallet, spender: &Address, amount: i128) -> Vec<Val> {
    let e = &w.e;
    let until = e.ledger().sequence() + 1_000;
    vec![
        e,
        w.account.into_val(e),
        spender.into_val(e),
        amount.into_val(e),
        until.into_val(e),
    ]
}

/// The test tried enough on both sides of the line to mean something.
fn assert_tried(passed: u32, refused: u32) {
    std::println!("{passed} went through, {refused} were refused");
    if std::env::var("ARRHA_MODEL_SEED").is_err() && std::env::var("ARRHA_MODEL_RUNS").is_err() {
        assert!(
            passed >= 20 && refused >= 20,
            "{passed} went through, {refused} were refused"
        );
    }
}

/// M1. A merchant captures in random parts, alone or several at once with the payer's help,
/// from a wallet that always has far more than the hold.
#[test]
fn never_captured_above_the_approved_amount() {
    let (mut passed, mut refused) = (0, 0);
    for seed in seeds(RUNS) {
        let mut r = Rng(seed ^ 0x1111_0000);
        let w = Wallet::new();
        let mut trace = std::format!("\nseed {seed}");
        let mut book = std::vec![];
        for _ in 0..2 {
            let approved = 1 + r.upto(300);
            open(&w, &mut book, 0, approved, START + 900);
        }
        let mut now = START;
        for _ in 0..12 {
            now += u32::try_from(r.upto(1)).unwrap();
            at(&w, now);
            top_up(&w, 500);
            let i = r.below(2);
            let (rule, left) = (book[i].rule, book[i].left());
            let to = &w.merchants[0];
            // One capture, or up to three of the same hold under one auth entry.
            let parts: std::vec::Vec<i128> = (0..r.pick(&[1usize, 1, 2, 3]))
                .map(|_| {
                    let edge = r.pick(&[left, left / 2, left / 3]);
                    r.around(edge)
                })
                .collect();
            write!(trace, "\nledger {now}: capture {parts:?} of {:?}", book[i]).unwrap();
            let calls: std::vec::Vec<Call> =
                parts.iter().map(|p| w.transfer(to, *p, rule)).collect();
            let had = w.balance(to);
            let (ok, after) = attempt(&w, &trace, || match calls.as_slice() {
                [one] => w.submit(to, one),
                many => w.submit_together(many, &[&w.payer, to]),
            });
            if ok {
                passed += 1;
                book[i].received += after[1] - had;
            } else {
                refused += 1;
            }
            assert!(book[i].left() >= 0, "above the approved amount{trace}");
        }
        // Exact: all that is left can be captured, and then not one unit more.
        at(&w, now + 1);
        for h in &book {
            let to = &w.merchants[0];
            if h.left() > 0 {
                let rest = w.transfer(to, h.left(), h.rule);
                assert_eq!(w.submit(to, &rest), Ok(()), "{h:?}{trace}");
            }
            let more = w.transfer(to, 1, h.rule);
            assert!(w.submit(to, &more).is_err(), "{h:?}{trace}");
        }
        let approved: i128 = book.iter().map(|h| h.approved).sum();
        assert_eq!(w.balance(&w.merchants[0]), approved, "{trace}");
    }
    assert_tried(passed, refused);
}

/// Asks the policy alone about a capture, without the account in front of it. The account
/// refuses an expired rule by itself, so only this shows that the policy would too.
fn policy_alone(w: &Wallet, h: &Signed, amount: i128) -> Outcome {
    let e = &w.e;
    let merchant = Signer::Delegated(w.merchants[h.merchant].clone());
    let context = Context::Contract(ContractContext {
        contract: w.token.clone(),
        fn_name: Symbol::new(e, "transfer"),
        args: w.transfer_args(&w.merchants[h.merchant], amount),
    });
    let rule = ContextRule {
        id: h.rule,
        context_type: ContextRuleType::CallContract(w.token.clone()),
        name: String::from_str(e, "hold"),
        signers: vec![e, merchant.clone()],
        signer_ids: vec![e, 0],
        policies: vec![e, w.policy.clone()],
        policy_ids: vec![e, 0],
        valid_until: Some(h.until),
    };
    e.mock_all_auths_allowing_non_root_auth();
    let result = outcome(|| {
        w.policy()
            .enforce(&context, &vec![e, merchant], &rule, &w.account);
    });
    e.set_auths(&[]);
    result
}

/// M2. Captures at random ledgers around a random expiry. The last ledger still counts.
#[test]
fn never_captured_after_expiry() {
    let (mut passed, mut refused) = (0, 0);
    for seed in seeds(RUNS) {
        let mut r = Rng(seed ^ 0x2222_0000);
        let w = Wallet::new();
        let mut trace = std::format!("\nseed {seed}");
        let mut book = std::vec![];
        for _ in 0..3 {
            let merchant = r.below(2);
            let until = START + 1 + u32::try_from(r.upto(60)).unwrap();
            let approved = 50 + r.upto(200);
            open(&w, &mut book, merchant, approved, until);
        }
        book.sort_by_key(|h| h.until);
        for i in 0..book.len() {
            let h = book[i].clone();
            let to = &w.merchants[h.merchant];
            let later = 1 + u32::try_from(r.upto(MAX_HOLD_LEDGERS.into())).unwrap() % 5_000;
            // Up to the last ledger, on it, just after it and long after it. Holds that
            // expire in between are left as they are, so ledgers never go back.
            let now = w.e.ledger().sequence();
            let mut ledgers = std::vec![h.until - 1, h.until, h.until + 1];
            if i + 1 == book.len() {
                ledgers.push(h.until + later);
            }
            for ledger in ledgers.into_iter().filter(|l| *l >= now) {
                at(&w, ledger);
                let amount = 1 + r.upto(9);
                write!(trace, "\nledger {ledger}: capture {amount} of {h:?}").unwrap();
                let (ok, _) = attempt(&w, &trace, || w.submit(to, &w.transfer(to, amount, h.rule)));
                assert_eq!(ok, ledger <= h.until, "{trace}");
                if ok {
                    passed += 1;
                    book[i].received += amount;
                    continue;
                }
                refused += 1;
                let alone = policy_alone(&w, &h, amount);
                assert_eq!(alone, no(ArrhaError::HoldClosed), "policy alone{trace}");
                // Nor with the payer's help, next to a call that is fine.
                let calls = [w.spend(0), w.transfer(to, amount, h.rule)];
                let (ok, _) = attempt(&w, &trace, || w.submit_together(&calls, &[&w.payer, to]));
                assert!(!ok, "together{trace}");
            }
        }
        // Exact: once all have expired the payer has every uncaptured unit back.
        let all = w.balance(&w.account);
        let received: i128 = book.iter().map(|h| h.received).sum();
        assert_eq!(all, FUNDS - received, "{trace}");
        assert_eq!(w.submit(&w.payer, &w.spend(all)), Ok(()), "{trace}");
    }
    assert_tried(passed, refused);
}

/// M6, M8. The payer tries every way out for the money: transfer, burn and an allowance, each
/// straight at the token or through `execute`, alone or several under one auth entry, while
/// merchants capture.
#[test]
fn open_holds_are_never_spendable() {
    let (mut passed, mut refused) = (0, 0);
    for seed in seeds(RUNS) {
        let mut r = Rng(seed ^ 0x3333_0000);
        let w = Wallet::new();
        let e = &w.e;
        let mut trace = std::format!("\nseed {seed}");
        let mut book = std::vec![];
        for merchant in [0, 1, 0] {
            let approved = 1 + r.upto(250);
            open(&w, &mut book, merchant, approved, START + 900);
        }
        let mut now = START;
        for _ in 0..12 {
            now += u32::try_from(r.upto(2)).unwrap();
            at(&w, now);
            let open_sum: i128 = book.iter().map(Signed::left).sum();
            if r.below(4) == 0 {
                let i = r.below(book.len());
                let to = &w.merchants[book[i].merchant];
                let amount = r.around(book[i].left() / 3);
                write!(trace, "\nledger {now}: capture {amount} of {:?}", book[i]).unwrap();
                let capture = w.transfer(to, amount, book[i].rule);
                let (ok, _) = attempt(&w, &trace, || w.submit(to, &capture));
                book[i].received += if ok { amount } else { 0 };
                continue;
            }
            let free = w.balance(&w.account) - open_sum;
            let mut allowance = false;
            let calls: std::vec::Vec<Call> = (0..r.pick(&[1usize, 1, 2, 3]))
                .map(|_| {
                    let edge = r.pick(&[free, free / 2, free / 8, free + open_sum]);
                    let amount = r.around(edge);
                    let execute = r.below(4) > 0;
                    let kind = r.below(6);
                    write!(
                        trace,
                        "\nledger {now}: way {kind}, {amount}, execute {execute}"
                    )
                    .unwrap();
                    match kind {
                        0 => {
                            allowance = true;
                            let args = approve_args(&w, &w.device, amount);
                            token_call(&w, "approve", args, 0, execute)
                        }
                        1 | 2 => {
                            let args = vec![e, w.account.into_val(e), amount.into_val(e)];
                            token_call(&w, "burn", args, 0, execute)
                        }
                        _ => {
                            let args = w.transfer_args(&w.shop, amount);
                            token_call(&w, "transfer", args, 0, execute)
                        }
                    }
                })
                .collect();
            let (ok, after) = attempt(&w, &trace, || match calls.as_slice() {
                [one] => w.submit(&w.payer, one),
                many => w.submit_together(many, &[&w.payer]),
            });
            if ok {
                passed += 1;
            } else {
                refused += 1;
            }
            assert!(!(ok && allowance), "an allowance was granted{trace}");
            assert!(
                after[0] >= open_sum,
                "{open_sum} is held, {} is left{trace}",
                after[0]
            );
        }
        // Exact: all that is free can go, and every merchant still gets the whole rest.
        at(&w, now + 1);
        let open_sum: i128 = book.iter().map(Signed::left).sum();
        let free = w.balance(&w.account) - open_sum;
        if open_sum > 0 {
            assert!(w.submit(&w.payer, &w.spend(free + 1)).is_err(), "{trace}");
        }
        assert_eq!(w.submit(&w.payer, &w.spend(free)), Ok(()), "{trace}");
        for h in book.iter().filter(|h| h.left() > 0) {
            let to = &w.merchants[h.merchant];
            let rest = w.transfer(to, h.left(), h.rule);
            assert_eq!(w.submit(to, &rest), Ok(()), "{h:?}{trace}");
        }
        assert_eq!(w.balance(&w.account), 0, "{trace}");
    }
    assert_tried(passed, refused);
}

/// M3, M5. Any signer, any rule, any recipient, any token call. Money leaves only when a
/// hold's own merchant sends it to themselves, and only that merchant ends the hold early.
#[test]
fn each_merchant_reaches_only_their_own_hold() {
    let (mut passed, mut refused) = (0, 0);
    for seed in seeds(RUNS) {
        let mut r = Rng(seed ^ 0x4444_0000);
        let w = Wallet::new();
        let e = &w.e;
        let mut trace = std::format!("\nseed {seed}");
        let mut book = std::vec![];
        for merchant in [0, 1, r.below(2)] {
            let approved = 100 + r.upto(200);
            open(&w, &mut book, merchant, approved, START + 900);
        }
        for step in 1..=20 {
            at(&w, START + step);
            let i = r.below(book.len());
            let (rule, owner) = (book[i].rule, book[i].merchant);
            let signer = r.below(2);
            let who = &w.merchants[signer];
            let amount = 1 + r.upto(9);
            let kind = r.below(8);
            write!(
                trace,
                "\nmerchant {signer}, way {kind}, {amount} of {:?}",
                book[i]
            )
            .unwrap();
            if kind == 0 {
                // A stranger's release. The owner's own is checked at the end.
                let (ok, _) = attempt(&w, &trace, || w.release(&w.merchants[1 - owner], rule));
                assert!(!ok, "released by the wrong merchant{trace}");
                refused += 1;
                continue;
            }
            let to = r.pick(&[who, who, who, &w.merchants[1 - signer], &w.shop, &w.device]);
            let call = match kind {
                // The merchant on the payer's own rule.
                1 => w.transfer(to, amount, 0),
                2 => token_call(&w, "approve", approve_args(&w, to, amount), rule, false),
                3 => {
                    let args = vec![e, w.account.into_val(e), amount.into_val(e)];
                    token_call(&w, "burn", args, rule, false)
                }
                _ => w.transfer(to, amount, rule),
            };
            let allowed = kind > 3 && signer == owner && to == who;
            let before = purse(&w);
            let (ok, after) = attempt(&w, &trace, || w.submit(who, &call));
            assert_eq!(ok, allowed, "{trace}");
            if ok {
                passed += 1;
                book[i].received += amount;
                let mut expected = before;
                expected[0] -= amount;
                expected[1 + owner] += amount;
                assert_eq!(after, expected, "{trace}");
            } else {
                refused += 1;
            }
        }
        // Exact: a merchant has what was captured from their own holds and nothing else, and
        // can release each of them.
        for merchant in 0..2 {
            let own = book.iter().filter(|h| h.merchant == merchant);
            let received: i128 = own.map(|h| h.received).sum();
            assert_eq!(w.balance(&w.merchants[merchant]), received, "{trace}");
        }
        for h in book.iter().filter(|h| h.left() > 0) {
            let released = w.release(&w.merchants[h.merchant], h.rule);
            assert_eq!(released, Ok(()), "{h:?}{trace}");
        }
        let all = w.balance(&w.account);
        assert_eq!(w.submit(&w.payer, &w.spend(all)), Ok(()), "{trace}");
    }
    assert_tried(passed, refused);
}
