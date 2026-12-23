//! Random sequences of the hold lifecycle against a small model of what Arrha promises.
//!
//! The other test files try the orders someone thought of. These try orders nobody did, on the
//! real Smart Account Kit 0.11.1 account wasm, a real Stellar Asset Contract and real auth
//! entries:
//!
//! - `random_sequences_match_the_model`: one signed call at a time. The model predicts the
//!   exact outcome (allowed, or which error) and every balance and record is compared after
//!   each step.
//! - `random_batches_keep_every_hold_funded`: several calls under one auth entry, where the
//!   account checks all of them before any runs. Both Critical findings so far (M6, M7b in
//!   `docs/threat-model.md`) lived there. The promise checked is the merchant's: whatever
//!   goes through, the balance still covers every active hold, and each merchant can then
//!   capture all of it.
//!
//! The generator is seeded, so a run is the same everywhere. A failure prints its seed:
//! `ARRHA_MODEL_SEED=<seed> cargo test -p arrha-policy --test lifecycle_model` runs only that
//! one, `ARRHA_MODEL_RUNS=<n>` tries more seeds.
#![cfg(test)]
// The model's sums are tiny next to i128; an overflow would panic the test anyway.
#![allow(clippy::arithmetic_side_effects)]

use arrha_policy::{
    ArrhaError, ArrhaPolicy, ArrhaPolicyClient, GuardParams, HoldParams, InstallParams,
    MAX_HOLD_LEDGERS,
};
use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractimpl,
    crypto::Hash,
    map,
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    vec,
    xdr::{
        Hash as XdrHash, HashIdPreimage, HashIdPreimageSorobanAuthorization, InvokeContractArgs,
        Limits, ScVal, SorobanAddressCredentials, SorobanAuthorizationEntry,
        SorobanAuthorizedFunction, SorobanAuthorizedInvocation, SorobanCredentials, VecM, WriteXdr,
    },
    Address, Bytes, BytesN, Env, IntoVal, Map, String, Symbol, TryFromVal, Val, Vec,
};
use std::fmt::Write as _;
use stellar_accounts::smart_account::{AuthDigestPreimage, AuthPayload, Signer};

mod kit {
    soroban_sdk::contractimport!(file = "../fixtures/sak-0.11.1-account.wasm");
}

const START: u32 = 100;
const FUNDS: i128 = 1_000;
const SIGNATURE_UNTIL: u32 = 1_000_000;
const MAX_HOLDS: usize = 14;

/// `SmartAccountError` codes of the OpenZeppelin account, which rejects before the policy.
const OZ_RULE_NOT_FOUND: u32 = 3000;
const OZ_RULE_EXPIRED: u32 = 3002;
const OZ_UNAUTHORIZED_SIGNER: u32 = 3016;
/// `BalanceError` of the Stellar Asset Contract.
const SAC_BALANCE: u32 = 10;
/// A host auth rejection, which carries no contract error.
const HOST_AUTH: u32 = 0;

/// `Ok`, or the code of the contract error behind the failure.
type Outcome = Result<(), u32>;

fn no(code: ArrhaError) -> Outcome {
    Err(code as u32)
}

// ------------------------------------------------------------------ generator

/// SplitMix64: small, seeded, and the same on every platform.
struct Rng(u64);

impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    /// 0..n
    fn below(&mut self, n: usize) -> usize {
        usize::try_from(self.next() % u64::try_from(n).unwrap()).unwrap()
    }
    fn pick<X: Clone>(&mut self, from: &[X]) -> X {
        from[self.below(from.len())].clone()
    }
    fn upto(&mut self, max: i128) -> i128 {
        i128::from(self.next() % 1_000_000) % (max.max(0) + 1)
    }
    /// Amounts around `edge`, where the off-by-one mistakes are, or anywhere below it.
    fn around(&mut self, edge: i128) -> i128 {
        let below = self.upto(edge);
        self.pick(&[
            0,
            1,
            below,
            below,
            below,
            edge - 1,
            edge,
            edge + 1,
            edge + 1,
        ])
        .max(0)
    }
}

/// The seeds to run: a fixed set, or what the environment asks for.
fn seeds(default_runs: u64) -> std::ops::Range<u64> {
    let number = |name: &str| std::env::var(name).ok().map(|v| v.parse::<u64>().unwrap());
    if let Some(seed) = number("ARRHA_MODEL_SEED") {
        return seed..seed + 1;
    }
    0..number("ARRHA_MODEL_RUNS").unwrap_or(default_runs)
}

// ------------------------------------------------------------------ the real thing

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq)]
#[repr(u32)]
pub enum Never {
    X = 1,
}

/// Stand-in for a signer (passkey or merchant key): approves what it is asked to.
#[contract]
pub struct Approver;

#[contractimpl]
impl CustomAccountInterface for Approver {
    type Error = Never;
    type Signature = Val;
    fn __check_auth(_e: Env, _p: Hash<32>, _s: Val, _c: Vec<Context>) -> Result<(), Never> {
        Ok(())
    }
}

/// Makes several calls after one `account.require_auth()`: one auth entry covers them all.
#[contract]
pub struct Batcher;

#[contractimpl]
impl Batcher {
    pub fn run(e: Env, account: Address, calls: Vec<(Address, Symbol, Vec<Val>)>) {
        account.require_auth();
        for (contract, f, args) in calls.iter() {
            e.invoke_contract::<Val>(&contract, &f, args);
        }
    }
}

/// A contract call, with the account rule that authorizes it.
#[derive(Clone)]
struct Call {
    target: Address,
    f: &'static str,
    args: Vec<Val>,
    rule: u32,
}

struct Wallet {
    e: Env,
    account: Address,
    payer: Address,
    merchants: [Address; 2],
    shop: Address,
    token: Address,
    policy: Address,
    batcher: Address,
    nonce: std::cell::Cell<i64>,
}

fn sv<T: IntoVal<Env, Val>>(e: &Env, v: T) -> ScVal {
    ScVal::try_from_val(e, &v.into_val(e)).unwrap()
}

fn invocation(e: &Env, target: &Address, f: &str, args: &Vec<Val>) -> SorobanAuthorizedInvocation {
    let args: std::vec::Vec<ScVal> = args
        .iter()
        .map(|v| ScVal::try_from_val(e, &v).unwrap())
        .collect();
    SorobanAuthorizedInvocation {
        function: SorobanAuthorizedFunction::ContractFn(InvokeContractArgs {
            contract_address: target.into(),
            function_name: f.try_into().unwrap(),
            args: args.try_into().unwrap(),
        }),
        sub_invocations: VecM::default(),
    }
}

/// Runs `f` and reports the first contract error in the host's log (as `test::outcome`).
fn outcome(f: impl FnOnce()) -> Outcome {
    let Err(panic) = std::panic::catch_unwind(std::panic::AssertUnwindSafe(f)) else {
        return Ok(());
    };
    let text = panic
        .downcast_ref::<std::string::String>()
        .cloned()
        .or_else(|| {
            panic
                .downcast_ref::<&str>()
                .map(|s| std::string::String::from(*s))
        })
        .unwrap_or_default();
    Err(text
        .split("Error(Contract, #")
        .nth(1)
        .and_then(|rest| rest.split(')').next())
        .and_then(|n| n.parse().ok())
        .unwrap_or(HOST_AUTH))
}

impl Wallet {
    fn new() -> Wallet {
        let e = Env::default();
        e.ledger().set_sequence_number(START);
        e.cost_estimate().budget().reset_unlimited();
        let payer = e.register(Approver, ());
        let merchants = [e.register(Approver, ()), e.register(Approver, ())];
        let policy = e.register(ArrhaPolicy, ());
        let batcher = e.register(Batcher, ());
        let token = e
            .register_stellar_asset_contract_v2(Address::generate(&e))
            .address();
        let signers: Vec<Signer> = vec![&e, Signer::Delegated(payer.clone())];
        let guard = InstallParams::Guard(GuardParams {
            token: token.clone(),
        });
        let policies: Map<Address, Val> = map![&e, (policy.clone(), guard.into_val(&e))];
        let account = e.register(kit::WASM, (signers, policies));
        e.mock_all_auths_allowing_non_root_auth();
        StellarAssetClient::new(&e, &token).mint(&account, &FUNDS);
        e.set_auths(&[]);
        let shop = Address::generate(&e);
        Wallet {
            e,
            account,
            payer,
            merchants,
            shop,
            token,
            policy,
            batcher,
            nonce: std::cell::Cell::new(1),
        }
    }

    fn policy(&self) -> ArrhaPolicyClient<'_> {
        ArrhaPolicyClient::new(&self.e, &self.policy)
    }
    fn balance(&self, of: &Address) -> i128 {
        TokenClient::new(&self.e, &self.token).balance(of)
    }

    fn entry(
        &self,
        who: &Address,
        signature: ScVal,
        root: SorobanAuthorizedInvocation,
    ) -> SorobanAuthorizationEntry {
        let nonce = self.nonce.get();
        self.nonce.set(nonce + 1);
        SorobanAuthorizationEntry {
            credentials: SorobanCredentials::Address(SorobanAddressCredentials {
                address: who.into(),
                nonce,
                signature_expiration_ledger: SIGNATURE_UNTIL,
                signature,
            }),
            root_invocation: root,
        }
    }

    /// The account's auth entry for `root`, using `rules` (one per context), signed by `signers`.
    fn sign(&self, signers: &[&Address], rules: &[u32], root: SorobanAuthorizedInvocation) {
        let e = &self.e;
        let mut ids: Vec<u32> = Vec::new(e);
        let mut keys: Map<Signer, Bytes> = Map::new(e);
        rules.iter().for_each(|r| ids.push_back(*r));
        for s in signers {
            keys.set(Signer::Delegated((*s).clone()), Bytes::new(e));
        }
        let preimage = HashIdPreimage::SorobanAuthorization(HashIdPreimageSorobanAuthorization {
            network_id: XdrHash(e.ledger().get().network_id),
            nonce: self.nonce.get(),
            signature_expiration_ledger: SIGNATURE_UNTIL,
            invocation: root.clone(),
        });
        let bytes = Bytes::from_slice(e, &preimage.to_xdr(Limits::none()).unwrap());
        let signature_payload: BytesN<32> = e.crypto().sha256(&bytes).to_bytes();
        let payload = AuthPayload {
            signers: keys,
            context_rule_ids: ids.clone(),
        };
        let digest = AuthDigestPreimage {
            account: self.account.clone(),
            signature_payload,
            context_rule_ids: ids,
        };
        let check = invocation(
            e,
            &self.account,
            "__check_auth",
            &vec![e, digest.into_val(e)],
        );
        let mut entries = std::vec![self.entry(&self.account, sv(e, payload), root)];
        for s in signers {
            entries.push(self.entry(s, ScVal::Void, check.clone()));
        }
        e.set_auths(&entries);
    }

    /// One call, signed by `signer` through the call's rule.
    fn submit(&self, signer: &Address, c: &Call) -> Outcome {
        let root = invocation(&self.e, &c.target, c.f, &c.args);
        self.sign(&[signer], &[c.rule], root);
        outcome(|| {
            self.e
                .invoke_contract::<Val>(&c.target, &Symbol::new(&self.e, c.f), c.args.clone());
        })
    }

    /// Every call under one auth entry, signed by the payer and the merchants in `with`.
    fn submit_together(&self, calls: &[Call], with: &[&Address]) -> Outcome {
        let e = &self.e;
        let mut list: Vec<(Address, Symbol, Vec<Val>)> = Vec::new(e);
        for c in calls {
            list.push_back((c.target.clone(), Symbol::new(e, c.f), c.args.clone()));
        }
        let args = vec![e, self.account.into_val(e), list.into_val(e)];
        let mut root = invocation(e, &self.batcher, "run", &args);
        let subs: std::vec::Vec<_> = calls
            .iter()
            .map(|c| invocation(e, &c.target, c.f, &c.args))
            .collect();
        root.sub_invocations = subs.try_into().unwrap();
        let rules: std::vec::Vec<u32> = std::iter::once(0)
            .chain(calls.iter().map(|c| c.rule))
            .collect();
        let signers: std::vec::Vec<&Address> = std::iter::once(&self.payer)
            .chain(with.iter().copied())
            .collect();
        self.sign(&signers, &rules, root);
        outcome(|| BatcherClient::new(e, &self.batcher).run(&self.account, &list))
    }

    fn transfer_args(&self, to: &Address, amount: i128) -> Vec<Val> {
        let e = &self.e;
        vec![
            e,
            self.account.into_val(e),
            to.into_val(e),
            amount.into_val(e),
        ]
    }
    /// The payer's `account.execute(token, "transfer", ...)`.
    fn spend(&self, amount: i128) -> Call {
        let e = &self.e;
        Call {
            target: self.account.clone(),
            f: "execute",
            args: vec![
                e,
                self.token.into_val(e),
                Symbol::new(e, "transfer").into_val(e),
                self.transfer_args(&self.shop, amount).into_val(e),
            ],
            rule: 0,
        }
    }
    /// `token.transfer` from the account: a capture on a hold's rule, a direct spend on rule 0.
    fn transfer(&self, to: &Address, amount: i128, rule: u32) -> Call {
        Call {
            target: self.token.clone(),
            f: "transfer",
            args: self.transfer_args(to, amount),
            rule,
        }
    }
    fn hold(&self, merchant: &Address, amount: i128, valid_until: u32) -> Call {
        let e = &self.e;
        let signers: Vec<Signer> = vec![e, Signer::Delegated(merchant.clone())];
        let params = InstallParams::Hold(HoldParams {
            token: self.token.clone(),
            merchant: merchant.clone(),
            amount,
        });
        let policies: Map<Address, Val> = map![e, (self.policy.clone(), params.into_val(e))];
        Call {
            target: self.account.clone(),
            f: "add_context_rule",
            args: vec![
                e,
                kit::ContextRuleType::CallContract(self.token.clone()).into_val(e),
                String::from_str(e, "hold").into_val(e),
                Some(valid_until).into_val(e),
                signers.into_val(e),
                policies.into_val(e),
            ],
            rule: 0,
        }
    }
    fn remove(&self, rule: u32) -> Call {
        let e = &self.e;
        Call {
            target: self.account.clone(),
            f: "remove_context_rule",
            args: vec![e, rule.into_val(e)],
            rule: 0,
        }
    }
    /// `policy.release`, authorized by `who` directly (no account auth in it).
    fn release(&self, who: &Address, rule: u32) -> Outcome {
        let e = &self.e;
        let args = vec![e, self.account.into_val(e), rule.into_val(e)];
        let root = invocation(e, &self.policy, "release", &args);
        e.set_auths(&[self.entry(who, ScVal::Void, root)]);
        outcome(|| self.policy().release(&self.account, &rule))
    }
}

// ------------------------------------------------------------------ the model

#[derive(Clone, Debug)]
struct ModelHold {
    rule: u32,
    merchant: usize,
    authorized: i128,
    captured: i128,
    until: u32,
    released: bool,
}

/// What Arrha promises, in a page: nothing here looks at the contract.
#[derive(Clone, Debug)]
struct Model {
    now: u32,
    balance: i128,
    /// Outflows approved in this ledger, which the guard still counts as pending.
    pending: i128,
    paid: [i128; 2],
    holds: std::vec::Vec<ModelHold>,
    next_rule: u32,
}

impl Model {
    fn new() -> Model {
        Model {
            now: START,
            balance: FUNDS,
            pending: 0,
            paid: [0, 0],
            holds: std::vec![],
            next_rule: 1,
        }
    }
    fn advance(&mut self, ledgers: u32) {
        self.now += ledgers;
        if ledgers > 0 {
            self.pending = 0;
        }
    }
    fn active(&self, h: &ModelHold) -> bool {
        !h.released && h.captured < h.authorized && self.now <= h.until
    }
    fn held(&self) -> i128 {
        self.holds
            .iter()
            .filter(|h| self.active(h))
            .map(|h| h.authorized - h.captured)
            .sum()
    }
    /// What a new spend or hold may use now.
    fn free(&self) -> i128 {
        self.balance - self.pending - self.held()
    }
    fn at(&self, rule: u32) -> Option<usize> {
        self.holds.iter().position(|h| h.rule == rule)
    }

    fn approve(&mut self, merchant: usize, amount: i128, until: u32) -> Outcome {
        if amount <= 0 {
            return no(ArrhaError::InvalidAmount);
        }
        if until <= self.now || until > self.now + MAX_HOLD_LEDGERS {
            return no(ArrhaError::InvalidDuration);
        }
        if amount > self.free() {
            return no(ArrhaError::InsufficientFunds);
        }
        if self.holds.len() >= MAX_HOLDS {
            return no(ArrhaError::TooManyHolds);
        }
        self.holds.push(ModelHold {
            rule: self.next_rule,
            merchant,
            authorized: amount,
            captured: 0,
            until,
            released: false,
        });
        self.next_rule += 1;
        Ok(())
    }
    fn capture(&mut self, signer: usize, rule: u32, amount: i128) -> Outcome {
        let i = self.at(rule).ok_or(OZ_RULE_NOT_FOUND)?;
        let h = self.holds[i].clone();
        if self.now > h.until {
            return Err(OZ_RULE_EXPIRED);
        }
        if signer != h.merchant {
            return Err(OZ_UNAUTHORIZED_SIGNER);
        }
        if !self.active(&h) {
            return no(ArrhaError::HoldClosed);
        }
        if amount <= 0 {
            return no(ArrhaError::InvalidAmount);
        }
        if amount > h.authorized - h.captured {
            return no(ArrhaError::OverCapture);
        }
        self.holds[i].captured += amount;
        self.balance -= amount;
        self.pending += amount;
        self.paid[signer] += amount;
        Ok(())
    }
    fn release(&mut self, who: usize, rule: u32) -> Outcome {
        let Some(i) = self.at(rule) else {
            return no(ArrhaError::NotInstalled);
        };
        if who != self.holds[i].merchant {
            return Err(HOST_AUTH);
        }
        if !self.active(&self.holds[i]) {
            return no(ArrhaError::HoldClosed);
        }
        self.holds[i].released = true;
        Ok(())
    }
    fn spend(&mut self, amount: i128, through_execute: bool) -> Outcome {
        if self.held() > 0 {
            if !through_execute {
                return no(ArrhaError::BlockedWhileHeld);
            }
            if amount > self.free() {
                return no(ArrhaError::BelowHeld);
            }
        }
        if amount > self.balance {
            return Err(SAC_BALANCE);
        }
        self.balance -= amount;
        self.pending += amount;
        Ok(())
    }
    fn remove(&mut self, rule: u32) -> Outcome {
        if rule == 0 {
            return no(ArrhaError::Forbidden);
        }
        let i = self.at(rule).ok_or(OZ_RULE_NOT_FOUND)?;
        if self.active(&self.holds[i]) {
            return no(ArrhaError::BlockedWhileHeld);
        }
        self.holds.remove(i);
        Ok(())
    }
}

/// Every number and record on chain equals the model's.
fn assert_same(w: &Wallet, m: &Model, trace: &str) {
    assert_eq!(w.balance(&w.account), m.balance, "wallet balance{trace}");
    for i in 0..2 {
        let paid = w.balance(&w.merchants[i]);
        assert_eq!(paid, m.paid[i], "paid to merchant {i}{trace}");
    }
    let held = w.policy().held_total(&w.account);
    assert_eq!(held, m.held(), "held total{trace}");
    assert!(m.balance >= m.held(), "a hold is not covered{trace}");
    let stored = w.policy().get_holds(&w.account);
    let stored: std::vec::Vec<_> = stored
        .iter()
        .map(|h| {
            (
                h.rule_id,
                h.authorized,
                h.captured,
                h.valid_until,
                h.released,
            )
        })
        .collect();
    let expected: std::vec::Vec<_> = m
        .holds
        .iter()
        .map(|h| (h.rule, h.authorized, h.captured, h.until, h.released))
        .collect();
    assert_eq!(stored, expected, "stored holds{trace}");
    let rules = kit::Client::new(&w.e, &w.account).get_context_rules_count();
    assert_eq!(
        usize::try_from(rules).unwrap(),
        m.holds.len() + 1,
        "rules on the wallet{trace}"
    );
}

/// A rule id to act on: usually a stored hold, now and then one that never was or is gone.
fn some_rule(r: &mut Rng, m: &Model) -> u32 {
    let mut rules: std::vec::Vec<u32> = m.holds.iter().map(|h| h.rule).collect();
    if rules.is_empty() || r.below(12) == 0 {
        rules = std::vec![1, m.next_rule];
    }
    r.pick(&rules)
}

#[test]
fn random_sequences_match_the_model() {
    const STEPS: usize = 60;
    // Every outcome the generator reached: one that only ever hits refusals would prove nothing.
    let mut seen = std::collections::BTreeMap::<(usize, Outcome), u32>::new();
    for seed in seeds(24) {
        let mut r = Rng(seed);
        let (w, mut m) = (Wallet::new(), Model::new());
        let mut trace = std::format!("\nseed {seed}");
        // Some runs favour small, long holds, so the 14-hold limit is reached.
        let crowded = seed % 4 == 0;
        for _ in 0..STEPS {
            // Several transactions may land in one ledger.
            let later = u32::try_from(r.upto(40)).unwrap();
            let step = if crowded {
                1
            } else {
                r.pick(&[0, 0, 1, 1, later])
            };
            m.advance(step);
            w.e.ledger().set_sequence_number(m.now);

            let kind = if m.holds.is_empty() && r.below(3) > 0 {
                0
            } else if crowded {
                r.pick(&[0, 0, 0, 0, 0, 1, 2, 3, 5])
            } else {
                r.pick(&[0, 0, 1, 1, 1, 2, 3, 4, 5])
            };
            let who = r.below(2);
            let rule = some_rule(&mut r, &m);
            let owner = m.at(rule).map_or(who, |i| m.holds[i].merchant);
            let signer = if r.below(6) == 0 { 1 - owner } else { owner };
            let left = m
                .at(rule)
                .map_or(5, |i| m.holds[i].authorized - m.holds[i].captured);
            let (what, want, got) = match kind {
                0 => {
                    let most = if crowded { 5 } else { m.free() };
                    let amount = r.around(most);
                    let length =
                        1 + u32::try_from(r.upto(if crowded { 4_000 } else { 120 })).unwrap();
                    let length = r.pick(&[
                        length,
                        length,
                        length,
                        length,
                        0,
                        MAX_HOLD_LEDGERS,
                        MAX_HOLD_LEDGERS + 1,
                    ]);
                    let until = m.now + length;
                    (
                        std::format!("approve {amount} for merchant {who} until {until}"),
                        m.approve(who, amount, until),
                        w.submit(&w.payer, &w.hold(&w.merchants[who], amount, until)),
                    )
                }
                1 => {
                    let amount = r.around(left);
                    let to = &w.merchants[signer];
                    (
                        std::format!("merchant {signer} captures {amount} on rule {rule}"),
                        m.capture(signer, rule, amount),
                        w.submit(to, &w.transfer(to, amount, rule)),
                    )
                }
                2 => (
                    std::format!("merchant {signer} releases rule {rule}"),
                    m.release(signer, rule),
                    w.release(&w.merchants[signer], rule),
                ),
                3 | 4 => {
                    let through_execute = kind == 3;
                    let edge = if r.below(3) == 0 { m.balance } else { m.free() };
                    // Small most of the time, so the wallet is not empty after a few steps.
                    let amount = if r.below(3) > 0 {
                        r.upto(20)
                    } else {
                        r.around(edge)
                    };
                    let call = if through_execute {
                        w.spend(amount)
                    } else {
                        w.transfer(&w.shop, amount, 0)
                    };
                    (
                        std::format!("payer spends {amount}, execute: {through_execute}"),
                        m.spend(amount, through_execute),
                        w.submit(&w.payer, &call),
                    )
                }
                _ => {
                    let rule = if r.below(10) == 0 { 0 } else { rule };
                    (
                        std::format!("payer removes rule {rule}"),
                        m.remove(rule),
                        w.submit(&w.payer, &w.remove(rule)),
                    )
                }
            };
            write!(trace, "\nledger {}: {what} -> {want:?}", m.now).unwrap();
            assert_eq!(got, want, "outcome{trace}");
            assert_same(&w, &m, &trace);
            *seen.entry((kind, want)).or_default() += 1;
        }
    }
    std::println!("calls by (kind, outcome): {seen:?}");
    if std::env::var("ARRHA_MODEL_SEED").is_ok() {
        return;
    }
    let approve = [
        Ok(()),
        no(ArrhaError::InvalidAmount),
        no(ArrhaError::InvalidDuration),
        no(ArrhaError::InsufficientFunds),
        no(ArrhaError::TooManyHolds),
    ];
    let capture = [
        Ok(()),
        no(ArrhaError::InvalidAmount),
        no(ArrhaError::OverCapture),
        no(ArrhaError::HoldClosed),
        Err(OZ_RULE_NOT_FOUND),
        Err(OZ_RULE_EXPIRED),
        Err(OZ_UNAUTHORIZED_SIGNER),
    ];
    let release = [
        Ok(()),
        no(ArrhaError::HoldClosed),
        no(ArrhaError::NotInstalled),
        Err(HOST_AUTH),
    ];
    let execute = [Ok(()), no(ArrhaError::BelowHeld)];
    let direct = [Ok(()), no(ArrhaError::BlockedWhileHeld)];
    let remove = [
        Ok(()),
        no(ArrhaError::BlockedWhileHeld),
        no(ArrhaError::Forbidden),
        Err(OZ_RULE_NOT_FOUND),
    ];
    let expected: [&[Outcome]; 6] = [&approve, &capture, &release, &execute, &direct, &remove];
    for (kind, outcomes) in expected.iter().enumerate() {
        for o in *outcomes {
            assert!(
                seen.contains_key(&(kind, *o)),
                "kind {kind} never gave {o:?}"
            );
        }
    }
}

#[test]
fn random_batches_keep_every_hold_funded() {
    let (mut through, mut refused) = (0u32, 0u32);
    for seed in seeds(60) {
        let mut r = Rng(seed ^ 0xA44A_0000);
        let w = Wallet::new();
        let e = &w.e;
        let mut trace = std::format!("\nseed {seed}");
        // The payer controls merchant 0 (the accomplice); merchant 1 is honest.
        let mut now = START;
        let mut rules = std::vec![];
        for (who, share) in [(0usize, 700), (1, 250)] {
            let amount = 1 + r.upto(share);
            assert_eq!(
                w.submit(&w.payer, &w.hold(&w.merchants[who], amount, START + 900)),
                Ok(()),
                "setup{trace}"
            );
            rules.push(u32::try_from(rules.len() + 1).unwrap());
            write!(trace, "\nhold of {amount} for merchant {who}").unwrap();
        }
        for _ in 0..3 {
            // Often in the same ledger as the batch before it.
            now += u32::try_from(r.upto(1)).unwrap();
            e.ledger().set_sequence_number(now);
            let free = w.balance(&w.account) - w.policy().held_total(&w.account);
            let left = w
                .policy()
                .get_hold(&w.account, &rules[0])
                .map_or(0, |h| h.authorized - h.captured);
            let mut calls = std::vec![];
            for _ in 0..2 + r.below(3) {
                // Amounts near what is free, and near what the accomplice's capture frees.
                let edge = r.pick(&[free, left, free + left, free / 2]);
                let amount = r.around(edge).max(1);
                calls.push(match r.below(4) {
                    0 => {
                        write!(trace, "\n  spend {amount}").unwrap();
                        w.spend(amount)
                    }
                    1 => {
                        let who = r.below(2);
                        write!(trace, "\n  new hold of {amount} for merchant {who}").unwrap();
                        w.hold(&w.merchants[who], amount, now + 500)
                    }
                    _ => {
                        let amount = r.around(left).max(1);
                        write!(trace, "\n  accomplice captures {amount}").unwrap();
                        w.transfer(&w.merchants[0], amount, rules[0])
                    }
                });
            }
            let before = (w.balance(&w.account), w.policy().get_holds(&w.account));
            let accomplice = [&w.merchants[0]];
            // An extra signer that no rule in the batch needs is refused by the account.
            let captures = calls.iter().any(|c| c.rule == rules[0]);
            let result = w.submit_together(&calls, if captures { &accomplice } else { &[] });
            write!(trace, "\nledger {now}: together -> {result:?}").unwrap();

            let balance = w.balance(&w.account);
            let holds = w.policy().get_holds(&w.account);
            if result.is_err() {
                refused += 1;
                assert_eq!(
                    (balance, holds.clone()),
                    before,
                    "a refusal moved something{trace}"
                );
            } else {
                through += 1;
            }
            let held = w.policy().held_total(&w.account);
            assert!(balance >= held, "held {held}, balance {balance}{trace}");
            for h in holds.iter() {
                assert!(h.captured <= h.authorized, "over-captured {h:?}{trace}");
            }
        }
        // The promise itself: every merchant can still take everything held for it.
        now += 1;
        e.ledger().set_sequence_number(now);
        for h in w.policy().get_holds(&w.account).iter() {
            let rest = h.authorized - h.captured;
            if rest > 0 {
                let capture = w.transfer(&h.merchant, rest, h.rule_id);
                assert_eq!(w.submit(&h.merchant, &capture), Ok(()), "{h:?}{trace}");
            }
        }
        assert_eq!(w.policy().held_total(&w.account), 0, "{trace}");
    }
    std::println!("batches: {through} went through, {refused} refused");
    assert!(
        through >= 20 && refused >= 20 || std::env::var("ARRHA_MODEL_SEED").is_ok(),
        "{through} batches went through, {refused} were refused"
    );
}
