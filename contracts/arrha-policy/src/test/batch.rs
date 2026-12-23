//! Several guarded actions authorized together. `__check_auth` sees every context of
//! one auth entry before any of them runs, so a per-context balance check alone would
//! let a payer split a spend that is too large into pieces that each look fine.
use super::*;
use crate::ArrhaError;

/// Calls several functions in a row after one `account.require_auth()`, so the account
/// authorizes them all in a single auth entry (one `__check_auth`).
#[contract]
pub struct Batcher;

#[contractimpl]
impl Batcher {
    /// One auth entry rooted here; every call becomes a sub-invocation.
    pub fn run(e: Env, account: Address, calls: Vec<(Address, Symbol, Vec<Val>)>) {
        account.require_auth();
        for (contract, f, args) in calls.iter() {
            e.invoke_contract::<Val>(&contract, &f, args);
        }
    }

    /// No root auth: every call needs its own auth entry for the account.
    pub fn run_each(e: Env, calls: Vec<(Address, Symbol, Vec<Val>)>) {
        for (contract, f, args) in calls.iter() {
            e.invoke_contract::<Val>(&contract, &f, args);
        }
    }
}

pub(super) type Call = (Address, &'static str, Vec<Val>);

pub(super) fn to_list(e: &Env, calls: &[Call]) -> Vec<(Address, Symbol, Vec<Val>)> {
    let mut out = Vec::new(e);
    for (c, f, a) in calls {
        out.push_back((c.clone(), Symbol::new(e, f), a.clone()));
    }
    out
}

fn to_inv(e: &Env, c: &Call) -> SorobanAuthorizedInvocation {
    let args: std::vec::Vec<ScVal> =
        c.2.iter()
            .map(|v| ScVal::try_from_val(e, &v).unwrap())
            .collect();
    inv(&c.0, c.1, args)
}

impl T {
    pub(super) fn spend(&self, to: &Address, amount: i128) -> Call {
        let e = &self.e;
        let inner: Vec<Val> = vec![
            e,
            self.account.into_val(e),
            to.into_val(e),
            amount.into_val(e),
        ];
        let args = vec![
            e,
            self.token.into_val(e),
            Symbol::new(e, "transfer").into_val(e),
            inner.into_val(e),
        ];
        (self.account.clone(), "execute", args)
    }

    pub(super) fn add_hold(&self, merchant: &Address, amount: i128) -> Call {
        let e = &self.e;
        let ctype = kit::ContextRuleType::CallContract(self.token.clone());
        let args = vec![
            e,
            ctype.into_val(e),
            String::from_str(e, "hold").into_val(e),
            Some(START + 1_000).into_val(e),
            self.merchant_signers(merchant).into_val(e),
            self.hold_policies(merchant, amount).into_val(e),
        ];
        (self.account.clone(), "add_context_rule", args)
    }

    /// Payer signs one auth entry rooted at `Batcher.run` covering every call.
    pub(super) fn batch(&self, batcher: &Address, calls: &[Call]) {
        let e = &self.e;
        let list = to_list(e, calls);
        let mut root = inv(
            batcher,
            "run",
            std::vec![sv(e, self.account.clone()), sv(e, list.clone())],
        );
        let subs: std::vec::Vec<_> = calls.iter().map(|c| to_inv(e, c)).collect();
        root.sub_invocations = subs.try_into().unwrap();
        let n = self.next_nonce();
        let mut ids = Vec::new(e);
        for _ in 0..=calls.len() {
            ids.push_back(0u32);
        }
        let s = Signer::Delegated(self.payer.clone());
        let payload = AuthPayload {
            signers: map![e, (s, Bytes::new(e))],
            context_rule_ids: ids.clone(),
        };
        let pre = AuthDigestPreimage {
            account: self.account.clone(),
            signature_payload: payload_hash(e, n, &root),
            context_rule_ids: ids,
        };
        e.set_auths(&[
            entry(&self.account, n, sv(e, payload), root),
            entry(
                &self.payer,
                signer_nonce(n),
                ScVal::Void,
                inv(&self.account, "__check_auth", std::vec![sv(e, pre)]),
            ),
        ]);
        BatcherClient::new(e, batcher).run(&self.account, &list);
    }

    /// Payer signs one auth entry per call, all submitted in one transaction.
    pub(super) fn each(&self, batcher: &Address, calls: &[Call]) {
        let e = &self.e;
        let mut entries = std::vec::Vec::new();
        for c in calls {
            let root = to_inv(e, c);
            let n = self.next_nonce();
            let s = Signer::Delegated(self.payer.clone());
            let payload = AuthPayload {
                signers: map![e, (s, Bytes::new(e))],
                context_rule_ids: vec![e, 0u32],
            };
            let pre = AuthDigestPreimage {
                account: self.account.clone(),
                signature_payload: payload_hash(e, n, &root),
                context_rule_ids: vec![e, 0u32],
            };
            entries.push(entry(&self.account, n, sv(e, payload), root));
            entries.push(entry(
                &self.payer,
                signer_nonce(n),
                ScVal::Void,
                inv(&self.account, "__check_auth", std::vec![sv(e, pre)]),
            ));
        }
        e.set_auths(&entries);
        BatcherClient::new(e, batcher).run_each(&to_list(e, calls));
    }

    /// One auth entry rooted at `Batcher.run`, signed by the payer and by `merchant`,
    /// with explicit rule ids per context (root first, then each call in order).
    pub(super) fn batch_with(
        &self,
        batcher: &Address,
        calls: &[Call],
        ids: &[u32],
        merchant: &Address,
    ) {
        let e = &self.e;
        let list = to_list(e, calls);
        let mut root = inv(
            batcher,
            "run",
            std::vec![sv(e, self.account.clone()), sv(e, list.clone())],
        );
        let subs: std::vec::Vec<_> = calls.iter().map(|c| to_inv(e, c)).collect();
        root.sub_invocations = subs.try_into().unwrap();
        let n = self.next_nonce();
        let mut rule_ids = Vec::new(e);
        for id in ids {
            rule_ids.push_back(*id);
        }
        let payload = AuthPayload {
            signers: map![
                e,
                (Signer::Delegated(self.payer.clone()), Bytes::new(e)),
                (Signer::Delegated(merchant.clone()), Bytes::new(e))
            ],
            context_rule_ids: rule_ids.clone(),
        };
        let pre = AuthDigestPreimage {
            account: self.account.clone(),
            signature_payload: payload_hash(e, n, &root),
            context_rule_ids: rule_ids,
        };
        let check = inv(&self.account, "__check_auth", std::vec![sv(e, pre)]);
        e.set_auths(&[
            entry(&self.account, n, sv(e, payload), root),
            entry(&self.payer, signer_nonce(n), ScVal::Void, check.clone()),
            entry(merchant, signer_nonce(n), ScVal::Void, check),
        ]);
        BatcherClient::new(e, batcher).run(&self.account, &list);
    }

    /// One auth entry per call, each signed by its own signer through its own rule, all
    /// submitted in one transaction.
    pub(super) fn each_with(&self, batcher: &Address, calls: &[(Call, u32, Address)]) {
        let e = &self.e;
        e.set_auths(&self.each_entries(calls));
        let list: std::vec::Vec<Call> = calls.iter().map(|(c, _, _)| c.clone()).collect();
        BatcherClient::new(e, batcher).run_each(&to_list(e, &list));
    }

    /// The auth entries of [`T::each_with`].
    pub(super) fn each_entries(
        &self,
        calls: &[(Call, u32, Address)],
    ) -> std::vec::Vec<SorobanAuthorizationEntry> {
        let e = &self.e;
        let mut entries = std::vec::Vec::new();
        for (c, rule_id, signer) in calls {
            let root = to_inv(e, c);
            let n = self.next_nonce();
            let payload = AuthPayload {
                signers: map![e, (Signer::Delegated(signer.clone()), Bytes::new(e))],
                context_rule_ids: vec![e, *rule_id],
            };
            let pre = AuthDigestPreimage {
                account: self.account.clone(),
                signature_payload: payload_hash(e, n, &root),
                context_rule_ids: vec![e, *rule_id],
            };
            entries.push(entry(&self.account, n, sv(e, payload), root));
            entries.push(entry(
                signer,
                signer_nonce(n),
                ScVal::Void,
                inv(&self.account, "__check_auth", std::vec![sv(e, pre)]),
            ));
        }
        entries
    }

    /// A merchant capture: `token.transfer(account, to, amount)`, authorized through a
    /// hold rule.
    pub(super) fn capture_call(&self, to: &Address, amount: i128) -> Call {
        let e = &self.e;
        let args = vec![
            e,
            self.account.into_val(e),
            to.into_val(e),
            amount.into_val(e),
        ];
        (self.token.clone(), "transfer", args)
    }
}

pub(super) fn setup() -> (T, Address, Address) {
    let t = T::new();
    let batcher = t.e.register(Batcher, ());
    let to = Address::generate(&t.e);
    (t, batcher, to)
}

#[test]
fn two_spends_in_one_entry_cannot_dip_into_held() {
    let (t, b, to) = setup();
    let rule = t.create_hold(&t.merchant, 600, START + 1_000);
    t.next_ledger();
    // Each 400 fits the free 400 on its own; together they would take 200 of the held 600.
    fails_with(ArrhaError::BelowHeld, || {
        t.batch(&b, &[t.spend(&to, 400), t.spend(&to, 400)])
    });
    assert_eq!(t.balance(), 1_000);
    assert_eq!(t.capture(&t.merchant, rule, &t.merchant, 600), Ok(()));
}

#[test]
fn three_spends_in_one_entry_cannot_dip_into_held() {
    let (t, b, to) = setup();
    t.create_hold(&t.merchant, 600, START + 1_000);
    t.next_ledger();
    fails_with(ArrhaError::BelowHeld, || {
        t.batch(&b, &[t.spend(&to, 200), t.spend(&to, 200), t.spend(&to, 1)])
    });
    assert_eq!(t.balance(), 1_000);
}

#[test]
fn spends_in_one_entry_that_fit_together_pass() {
    // Control: same shape, but the sum stays within the free balance.
    let (t, b, to) = setup();
    t.create_hold(&t.merchant, 600, START + 1_000);
    t.next_ledger();
    t.batch(&b, &[t.spend(&to, 200), t.spend(&to, 200)]);
    assert_eq!(t.balance(), 600);
    assert_eq!(t.pol().held_total(&t.account), 600);
}

#[test]
fn two_entries_in_one_transaction_cannot_dip_into_held() {
    let (t, b, to) = setup();
    t.create_hold(&t.merchant, 600, START + 1_000);
    t.next_ledger();
    fails_with(ArrhaError::BelowHeld, || {
        t.each(&b, &[t.spend(&to, 400), t.spend(&to, 400)])
    });
    assert_eq!(t.balance(), 1_000);
}

#[test]
fn hold_then_spend_in_one_entry_cannot_double_book() {
    // Auth runs first with nothing held, so the spend check alone cannot see the hold.
    let (t, b, to) = setup();
    t.next_ledger();
    fails_with(ArrhaError::InsufficientFunds, || {
        t.batch(&b, &[t.add_hold(&t.merchant, 600), t.spend(&to, 1_000)])
    });
    assert_eq!(t.balance(), 1_000);
    assert_eq!(t.pol().held_total(&t.account), 0);
}

#[test]
fn spend_then_hold_in_one_entry_cannot_double_book() {
    let (t, b, to) = setup();
    t.next_ledger();
    let r = outcome(|| t.batch(&b, &[t.spend(&to, 1_000), t.add_hold(&t.merchant, 600)]));
    assert_eq!(r, rejected(ArrhaError::InsufficientFunds));
    assert_eq!(t.balance(), 1_000);
    assert_eq!(t.pol().held_total(&t.account), 0);
}

#[test]
fn hold_and_spend_that_fit_together_pass() {
    // Control for the two tests above.
    let (t, b, to) = setup();
    t.next_ledger();
    t.batch(&b, &[t.add_hold(&t.merchant, 600), t.spend(&to, 400)]);
    assert_eq!(t.balance(), 600);
    assert_eq!(t.pol().held_total(&t.account), 600);
}

#[test]
fn spend_then_hold_in_two_transactions_of_one_ledger_is_rejected() {
    // Documented strict behaviour (docs/LIMITATIONS.md): the guard counts every spend it
    // approved in this ledger, so a hold in a second transaction of the same ledger sees
    // the 600 left minus the 400 already counted: 200 free, too little for 300.
    let (t, _, to) = setup();
    let args = t.exec_transfer_args(&to, 400);
    let token = t.token.clone();
    let hold = t.same_ledger(|| {
        assert_eq!(t.payer_execute(&token, "transfer", args), Ok(()));
        assert_eq!(t.balance(), 600);
        outcome(|| {
            t.create_hold(&t.merchant, 300, START + 1_000);
        })
    });
    assert_eq!(hold, rejected(ArrhaError::InsufficientFunds));
    assert_eq!(t.pol().held_total(&t.account), 0);

    // Control: the same hold in the next ledger goes through.
    t.create_hold(&t.merchant, 300, START + 1_000);
    assert_eq!(t.pol().held_total(&t.account), 300);
    assert_eq!(t.balance(), 600);
}

// ---- Captures booked at auth time (audit 3, F1) ----------------------------------------
//
// A capture lowers the held total in `__check_auth`, before its transfer runs. It is
// counted as an approved outflow, so nothing checked or run before that transfer can
// treat the captured tokens as free. The payer controls an "accomplice" merchant
// (`other_merchant`, any address the payer owns) and tries to open a hold for an honest
// merchant on tokens that are about to leave.

/// Accomplice hold of the whole balance, then the next ledger.
fn accomplice_holds_all(t: &T) -> (Address, u32) {
    let accomplice = t.other_merchant.clone();
    let h1 = t.create_hold(&accomplice, 1_000, START + 1_000);
    t.next_ledger();
    (accomplice, h1)
}

#[test]
fn hold_then_capture_in_one_entry_cannot_double_book() {
    // The audit PoC: the hold executes before the capture's transfer.
    let (t, b, _) = setup();
    let (accomplice, h1) = accomplice_holds_all(&t);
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
    assert_eq!(t.balance(), 1_000);
    assert_eq!(t.pol().held_total(&t.account), 1_000);
    assert_eq!(t.pol().get_holds(&t.account).len(), 1);
}

#[test]
fn capture_then_hold_in_one_entry_cannot_double_book() {
    // Reverse order: the transfer runs first, then the hold sees what is left.
    let (t, b, _) = setup();
    let (accomplice, h1) = accomplice_holds_all(&t);
    let r = outcome(|| {
        t.batch_with(
            &b,
            &[
                t.capture_call(&accomplice, 500),
                t.add_hold(&t.merchant, 500),
            ],
            &[0, h1, 0],
            &accomplice,
        )
    });
    assert_eq!(r, rejected(ArrhaError::InsufficientFunds));
    assert_eq!(t.balance(), 1_000);
    assert_eq!(t.pol().held_total(&t.account), 1_000);
}

#[test]
fn hold_then_capture_in_two_entries_cannot_double_book() {
    // Same attack with one auth entry per call in one transaction.
    let (t, b, _) = setup();
    let (accomplice, h1) = accomplice_holds_all(&t);
    for calls in [
        [
            (t.capture_call(&accomplice, 500), h1, accomplice.clone()),
            (t.add_hold(&t.merchant, 500), 0, t.payer.clone()),
        ],
        [
            (t.add_hold(&t.merchant, 500), 0, t.payer.clone()),
            (t.capture_call(&accomplice, 500), h1, accomplice.clone()),
        ],
    ] {
        t.next_ledger();
        let r = outcome(|| t.each_with(&b, &calls));
        assert_eq!(r, rejected(ArrhaError::InsufficientFunds));
        assert_eq!(t.balance(), 1_000);
        assert_eq!(t.pol().held_total(&t.account), 1_000);
    }
}

#[test]
fn capture_and_spend_in_one_entry_cannot_dip_into_held() {
    // An accomplice capture and a payer spend together must not take an honest
    // merchant's held funds: the spend check sees the capture as an outflow.
    let (t, b, to) = setup();
    let accomplice = t.other_merchant.clone();
    let h1 = t.create_hold(&accomplice, 500, START + 1_000);
    let honest = t.create_hold(&t.merchant, 500, START + 1_000);
    t.next_ledger();
    let r = outcome(|| {
        t.batch_with(
            &b,
            &[t.capture_call(&accomplice, 500), t.spend(&to, 500)],
            &[0, h1, 0],
            &accomplice,
        )
    });
    assert_eq!(r, rejected(ArrhaError::BelowHeld));
    assert_eq!(t.balance(), 1_000);
    assert_eq!(t.capture(&t.merchant, honest, &t.merchant, 500), Ok(()));
}

#[test]
fn capture_and_hold_that_fit_together_pass() {
    // Control: a capture and a new hold that the balance covers together.
    let (t, b, _) = setup();
    let accomplice = t.other_merchant.clone();
    let h1 = t.create_hold(&accomplice, 500, START + 1_000);
    t.next_ledger();
    t.batch_with(
        &b,
        &[
            t.add_hold(&t.merchant, 300),
            t.capture_call(&accomplice, 200),
        ],
        &[0, 0, h1],
        &accomplice,
    );
    assert_eq!(t.balance(), 800);
    assert_eq!(t.pol().held_total(&t.account), 600);
    // Every active hold stays fully funded and capturable.
    let honest = t
        .pol()
        .get_holds(&t.account)
        .iter()
        .find(|h| h.merchant == t.merchant)
        .unwrap()
        .rule_id;
    assert_eq!(t.capture(&t.merchant, honest, &t.merchant, 300), Ok(()));
    assert_eq!(t.capture(&accomplice, h1, &accomplice, 300), Ok(()));
    assert_eq!(t.balance(), 200);
    assert_eq!(t.pol().held_total(&t.account), 0);
}

#[test]
fn capture_then_hold_in_two_transactions_of_one_ledger_is_strict() {
    // Documented strict behaviour (docs/LIMITATIONS.md): a capture counts as an outflow
    // for the rest of its ledger, so a hold in a later transaction of that ledger sees
    // the 500 left minus the 500 already counted. The next ledger is exact again.
    let (t, _, _) = setup();
    let accomplice = t.other_merchant.clone();
    let h1 = t.create_hold(&accomplice, 500, START + 1_000);
    let hold = t.same_ledger(|| {
        assert_eq!(t.capture(&accomplice, h1, &accomplice, 500), Ok(()));
        outcome(|| {
            t.create_hold(&t.merchant, 500, START + 1_000);
        })
    });
    assert_eq!(hold, rejected(ArrhaError::InsufficientFunds));
    t.create_hold(&t.merchant, 500, START + 1_000);
    assert_eq!(t.pol().held_total(&t.account), 500);
    assert_eq!(t.balance(), 500);
}
