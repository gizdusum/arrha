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

type Call = (Address, &'static str, Vec<Val>);

fn to_list(e: &Env, calls: &[Call]) -> Vec<(Address, Symbol, Vec<Val>)> {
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
    fn spend(&self, to: &Address, amount: i128) -> Call {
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

    fn add_hold(&self, merchant: &Address, amount: i128) -> Call {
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
    fn batch(&self, batcher: &Address, calls: &[Call]) {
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
    fn each(&self, batcher: &Address, calls: &[Call]) {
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
}

fn setup() -> (T, Address, Address) {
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
