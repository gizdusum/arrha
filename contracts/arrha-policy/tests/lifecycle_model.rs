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
//!   account checks all of them before any runs. The Critical findings so far (M6, M7b, M11b
//!   in `docs/threat-model.md`) lived there. The promise checked is the merchant's: whatever
//!   goes through, the balance still covers every active hold, and each merchant can then
//!   capture all of it.
//! - `random_batches_with_rule_changes_keep_every_rule_guarded`: the same, with rule changes
//!   among the calls, on rule, policy and signer ids that exist, are about to exist or never
//!   will. After each batch every rule but the guard's must still be a hold with the policy.
//! - `invariants`: the four promises of a hold as separate properties, checked only against what
//!   the payer signed and which tokens moved.
//! - `two_cleanups_and_a_new_hold_in_one_entry`: an honest flow that aborts the test host
//!   unless `contracts/Cargo.toml` turns off one overflow check in it.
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

// In a folder, or cargo would build it as a test of its own.
#[path = "lifecycle_model/invariants.rs"]
mod invariants;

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
/// The test host itself crashed. That says nothing about the contract, so it must never be
/// counted as a refusal (see `two_cleanups_and_a_new_hold_in_one_entry`).
const HOST_CRASH: u32 = u32::MAX;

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

/// A policy that allows everything, for the payer to add to a rule.
#[contract]
pub struct Lenient;

#[contractimpl]
impl Lenient {
    pub fn install(_e: Env, _p: Val, _r: Val, _a: Address) {}
    pub fn enforce(_e: Env, _c: Val, _s: Val, _r: Val, _a: Address) {}
    pub fn uninstall(_e: Env, _r: Val, _a: Address) {}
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
    /// Another signer the payer may put on their own rule, and a policy that allows anything.
    device: Address,
    lenient: Address,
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
    // Every refusal the host reports is a `HostError`; anything else is a Rust panic (or, for
    // some crashes, an abort of the whole process).
    if !text.contains("HostError") {
        std::println!("the test host crashed: {text}");
        return Err(HOST_CRASH);
    }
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
        let device = e.register(Approver, ());
        let lenient = e.register(Lenient, ());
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
            device,
            lenient,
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

    /// Every call under one auth entry, signed by all of `signers`.
    fn submit_together(&self, calls: &[Call], signers: &[&Address]) -> Outcome {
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
        self.sign(signers, &rules, root);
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
    /// One of the account's own functions, through rule 0. `args[0]` is a rule id.
    fn manage(&self, f: &'static str, args: Vec<Val>) -> Call {
        Call {
            target: self.account.clone(),
            f,
            args,
            rule: 0,
        }
    }
    /// Every rule on the wallet, looking at each id up to `last`.
    fn rules(&self, last: u32) -> std::vec::Vec<kit::ContextRule> {
        let acct = kit::Client::new(&self.e, &self.account);
        let found: std::vec::Vec<_> = (0..=last)
            .filter_map(|id| acct.try_get_context_rule(&id).ok().and_then(Result::ok))
            .collect();
        assert_eq!(
            found.len(),
            usize::try_from(acct.get_context_rules_count()).unwrap(),
            "a rule id was missed"
        );
        found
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
        // The guard refuses a rule id it does not know, before the account looks for it (M11b).
        let Some(i) = self.at(rule) else {
            return no(ArrhaError::Forbidden);
        };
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

/// A change to the account's rules. The ids are existing ones, the ones the next rule,
/// policy or signer is about to get, and ones that never existed.
fn some_rule_change(
    r: &mut Rng,
    w: &Wallet,
    next_rule: u32,
    now: u32,
) -> (Call, std::string::String) {
    let e = &w.e;
    let rules = w.rules(next_rule);
    let ids = |all: std::vec::Vec<u32>| {
        let next = all.iter().max().map_or(0, |m| m + 1);
        [all, std::vec![next, next + 1]].concat()
    };
    if r.below(2) == 0 {
        // What an honest payer does: tidy up a closed hold, or make rule 0 stricter or
        // simpler with ids that are really there.
        let closed: std::vec::Vec<u32> = w
            .policy()
            .get_holds(&w.account)
            .iter()
            .filter(|h| h.released || h.captured == h.authorized)
            .map(|h| h.rule_id)
            .collect();
        if !closed.is_empty() && r.below(3) > 0 {
            let rule = r.pick(&closed);
            let what = std::format!("remove closed rule {rule}");
            return (w.remove(rule), what);
        }
        let zero = &rules[0];
        let id: Val = 0u32.into_val(e);
        let mine: std::vec::Vec<u32> = zero.signer_ids.iter().collect();
        let mut policies = zero.policies.iter().zip(zero.policy_ids.iter());
        let device = kit::Signer::Delegated(w.device.clone());
        let lenient = policies.find(|(p, _)| *p == w.lenient);
        let (f, args) = match (r.below(2), lenient) {
            (0, Some((_, policy_id))) => ("remove_policy", vec![e, id, policy_id.into_val(e)]),
            (0, None) => (
                "add_policy",
                vec![e, id, w.lenient.into_val(e), 0u32.into_val(e)],
            ),
            _ if mine.len() > 1 => ("remove_signer", vec![e, id, r.pick(&mine).into_val(e)]),
            _ => ("add_signer", vec![e, id, device.into_val(e)]),
        };
        return (w.manage(f, args), std::format!("{f} on rule 0"));
    }
    let policy_ids = ids(rules.iter().flat_map(|x| x.policy_ids.iter()).collect());
    let signer_ids = ids(rules.iter().flat_map(|x| x.signer_ids.iter()).collect());
    let (policy_id, signer_id) = (r.pick(&policy_ids), r.pick(&signer_ids));
    let existing = r.pick(&rules).id;
    let rule = r.pick(&[
        0,
        existing,
        existing,
        next_rule,
        next_rule,
        next_rule + 1,
        next_rule + 9,
    ]);
    let id: Val = rule.into_val(e);
    let who = r.pick(&[&w.device, &w.payer, &w.merchants[0]]);
    let signer = kit::Signer::Delegated(who.clone());
    let until = r.pick(&[None, Some(now), Some(now + 5_000)]);
    let (f, args, extra) = match r.below(10) {
        0 | 1 => ("remove_context_rule", vec![e, id], 0),
        2..=4 => (
            "remove_policy",
            vec![e, id, policy_id.into_val(e)],
            policy_id,
        ),
        5 => (
            "remove_signer",
            vec![e, id, signer_id.into_val(e)],
            signer_id,
        ),
        6 => ("add_signer", vec![e, id, signer.into_val(e)], 0),
        7 => (
            "batch_add_signer",
            vec![e, id, vec![e, signer].into_val(e)],
            0,
        ),
        8 => (
            "add_policy",
            vec![e, id, w.lenient.into_val(e), 0u32.into_val(e)],
            0,
        ),
        _ => (
            "update_context_rule_valid_until",
            vec![e, id, until.into_val(e)],
            0,
        ),
    };
    (
        w.manage(f, args),
        std::format!("{f} on rule {rule} (id {extra})"),
    )
}

/// Rule 0 is still guarded and usable, and every other rule is a hold exactly as the policy
/// recorded it: its token, its merchant as the only signer, its expiry, and the policy.
fn assert_rules_guarded(w: &Wallet, rules: &[kit::ContextRule], trace: &str) {
    let e = &w.e;
    let holds = w.policy().get_holds(&w.account);
    for rule in rules {
        let id = rule.id;
        assert!(
            rule.policies.contains(&w.policy),
            "rule {id} is not guarded{trace}"
        );
        if id == 0 {
            assert!(!rule.signers.is_empty(), "nobody can sign{trace}");
            assert_eq!(rule.valid_until, None, "rule 0 expires{trace}");
            continue;
        }
        let hold = holds.iter().find(|h| h.rule_id == id);
        let hold = hold.unwrap_or_else(|| panic!("rule {id} has no hold{trace}"));
        let token = kit::ContextRuleType::CallContract(w.token.clone());
        assert_eq!(rule.context_type, token, "rule {id}{trace}");
        assert_eq!(rule.policies, vec![e, w.policy.clone()], "rule {id}{trace}");
        let merchant = kit::Signer::Delegated(hold.merchant.clone());
        assert_eq!(rule.signers, vec![e, merchant], "rule {id}{trace}");
        assert_eq!(rule.valid_until, Some(hold.valid_until), "rule {id}{trace}");
    }
    assert_eq!(
        rules.len(),
        holds.iter().count() + 1,
        "rules and holds{trace}"
    );
}

/// Several calls in one auth entry. With `changes`, some of them change the account's rules:
/// the third Critical finding (audit 4, F1) was a rule change next to the call that made the
/// rule, which left it without the policy.
fn random_batches(runs: u64, salt: u64, changes: bool) {
    let mut seen = std::collections::BTreeMap::<Outcome, u32>::new();
    let mut changed = 0u32;
    for seed in seeds(runs) {
        let mut r = Rng(seed ^ salt);
        let w = Wallet::new();
        let e = &w.e;
        let mut trace = std::format!("\nseed {seed}");
        // The payer controls merchant 0 (the accomplice); merchant 1 is honest.
        let mut now = START;
        let mut next_rule = 1;
        let mut open = |who: usize, amount: i128, trace: &mut std::string::String| {
            let call = w.hold(&w.merchants[who], amount, START + 900);
            assert_eq!(w.submit(&w.payer, &call), Ok(()), "setup{trace}");
            write!(trace, "\nhold {next_rule} of {amount} for merchant {who}").unwrap();
            next_rule += 1;
            next_rule - 1
        };
        let accomplices = open(0, 1 + r.upto(700), &mut trace);
        open(1, 1 + r.upto(250), &mut trace);
        if changes {
            // Closed holds, whose rules an honest payer cleans up.
            for _ in 0..r.below(3) {
                let rule = open(0, 1, &mut trace);
                assert_eq!(w.release(&w.merchants[0], rule), Ok(()), "setup{trace}");
                write!(trace, ", released").unwrap();
            }
        }
        for _ in 0..3 {
            // Often in the same ledger as the batch before it.
            now += u32::try_from(r.upto(1)).unwrap();
            e.ledger().set_sequence_number(now);
            let free = w.balance(&w.account) - w.policy().held_total(&w.account);
            let left = w
                .policy()
                .get_hold(&w.account, &accomplices)
                .map_or(0, |h| h.authorized - h.captured);
            let mut calls = std::vec![];
            let size = if changes {
                1 + r.below(3)
            } else {
                2 + r.below(3)
            };
            for _ in 0..size {
                // Amounts near what is free, and near what the accomplice's capture frees.
                let edge = r.pick(&[free, left, free + left, free / 2]);
                let amount = r.around(edge).max(1);
                if changes && r.below(2) == 0 {
                    let (call, what) = some_rule_change(&mut r, &w, next_rule, now);
                    write!(trace, "\n  {what}").unwrap();
                    calls.push(call);
                    continue;
                }
                // Mostly small when rules change too, so that the amounts are rarely the
                // reason for a refusal.
                let amount = if changes { 1 + r.upto(3) } else { amount };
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
                    2 if changes => {
                        write!(trace, "\n  new hold of {amount} for merchant 0").unwrap();
                        w.hold(&w.merchants[0], amount, now + 500)
                    }
                    _ => {
                        let amount = if changes {
                            amount
                        } else {
                            r.around(left).max(1)
                        };
                        write!(trace, "\n  accomplice captures {amount}").unwrap();
                        w.transfer(&w.merchants[0], amount, accomplices)
                    }
                });
            }
            let rules = w.rules(next_rule);
            let before = (w.balance(&w.account), w.policy().get_holds(&w.account));
            // Whoever is on rule 0 signs, and the accomplice when a call needs it: the account
            // refuses a signature that none of the rules asks for.
            let mut signers = std::vec![];
            for known in [&w.payer, &w.device, &w.merchants[0]] {
                let on_rule_zero = rules[0]
                    .signers
                    .contains(kit::Signer::Delegated(known.clone()));
                let captures = calls.iter().any(|c| c.rule == accomplices);
                if on_rule_zero || (captures && *known == w.merchants[0]) {
                    signers.push(known);
                }
            }
            let result = w.submit_together(&calls, &signers);
            write!(trace, "\nledger {now}: together -> {result:?}").unwrap();
            assert_ne!(result, Err(HOST_CRASH), "{trace}");
            *seen.entry(result).or_default() += 1;

            let balance = w.balance(&w.account);
            let holds = w.policy().get_holds(&w.account);
            if result.is_ok() {
                let added = calls.iter().filter(|c| c.f == "add_context_rule").count();
                next_rule += u32::try_from(added).unwrap();
            }
            let rules_after = w.rules(next_rule);
            if result.is_err() {
                assert_eq!(
                    (balance, holds.clone()),
                    before,
                    "a refusal moved something{trace}"
                );
                assert_eq!(rules_after, rules, "a refusal changed a rule{trace}");
            } else if rules_after.len() < rules.len() || rules_after[0] != rules[0] {
                changed += 1;
            }
            assert_rules_guarded(&w, &rules_after, &trace);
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
            if rest > 0 && !h.released {
                let capture = w.transfer(&h.merchant, rest, h.rule_id);
                assert_eq!(w.submit(&h.merchant, &capture), Ok(()), "{h:?}{trace}");
            }
        }
        assert_eq!(w.policy().held_total(&w.account), 0, "{trace}");
    }
    std::println!("batches by outcome, rule changes {changes}: {seen:?}; {changed} changed a rule");
    if std::env::var("ARRHA_MODEL_SEED").is_ok() {
        return;
    }
    let through = seen.get(&Ok(())).copied().unwrap_or(0);
    let refused = seen.values().sum::<u32>() - through;
    assert!(
        through >= 20 && refused >= 20 && (!changes || changed >= 10),
        "{through} batches went through, {refused} were refused, {changed} changed a rule"
    );
}

#[test]
fn random_batches_keep_every_hold_funded() {
    random_batches(60, 0xA44A_0000, false);
}

#[test]
fn random_batches_with_rule_changes_keep_every_rule_guarded() {
    random_batches(60, 0xA44A_0001, true);
}

/// A payer tidies up two closed holds and opens a new one for the same merchant with one
/// signature. An honest flow, and the contracts are fine with it, but the test host's resource
/// estimator overflows on it and aborts the process (not a panic a test could catch). The
/// override for `soroban-env-host` in `contracts/Cargo.toml` is there for this; without it
/// this test takes the whole run down.
#[test]
fn two_cleanups_and_a_new_hold_in_one_entry() {
    let w = Wallet::new();
    for _ in 0..2 {
        let hold = w.hold(&w.merchants[0], 1, START + 900);
        assert_eq!(w.submit(&w.payer, &hold), Ok(()));
    }
    for rule in [1, 2] {
        assert_eq!(w.release(&w.merchants[0], rule), Ok(()));
    }
    w.e.ledger().set_sequence_number(START + 1);
    let calls = [
        w.remove(1),
        w.remove(2),
        w.hold(&w.merchants[0], 900, START + 900),
    ];
    assert_eq!(w.submit_together(&calls, &[&w.payer]), Ok(()));
    assert_rules_guarded(&w, &w.rules(3), "");
    assert_eq!(w.policy().held_total(&w.account), 900);
}
