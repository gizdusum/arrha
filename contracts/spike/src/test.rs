//! Spike tests. Runs the real Smart Account Kit 0.11.1 account wasm (fetched from
//! testnet by hash c514d35e…b9e1) against a real Stellar Asset Contract, with real
//! auth entries (no mock_all_auths), so host rules such as re-entry apply.
extern crate std;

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
use stellar_accounts::smart_account::{AuthDigestPreimage, AuthPayload, ContextRuleType, Signer};

use crate::{ArrhaPolicy, ArrhaPolicyClient, GuardParams, HoldParams, InstallParams};

mod kit {
    soroban_sdk::contractimport!(file = "../fixtures/sak-0.11.1-account.wasm");
}

const EXP: u32 = 10_000;

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq)]
#[repr(u32)]
pub enum E {
    X = 1,
}

/// Stand-in for a signer (passkey or merchant key): approves anything it is asked to.
#[contract]
struct Approver;

#[contractimpl]
impl CustomAccountInterface for Approver {
    type Error = E;
    type Signature = Val;
    fn __check_auth(_e: Env, _p: Hash<32>, _s: Val, _c: Vec<Context>) -> Result<(), E> {
        Ok(())
    }
}

/// A third-party contract that moves the account's tokens (S4: indirect drain).
#[contract]
struct Drainer;

#[contractimpl]
impl Drainer {
    pub fn drain(e: Env, token: Address, from: Address, to: Address, amount: i128) {
        TokenClient::new(&e, &token).transfer(&from, &to, &amount);
    }
}

fn sv<T: IntoVal<Env, Val>>(e: &Env, v: T) -> ScVal {
    ScVal::try_from_val(e, &v.into_val(e)).unwrap()
}

fn inv(contract: &Address, name: &str, args: std::vec::Vec<ScVal>) -> SorobanAuthorizedInvocation {
    SorobanAuthorizedInvocation {
        function: SorobanAuthorizedFunction::ContractFn(InvokeContractArgs {
            contract_address: contract.into(),
            function_name: name.try_into().unwrap(),
            args: args.try_into().unwrap(),
        }),
        sub_invocations: VecM::default(),
    }
}

fn payload_hash(e: &Env, nonce: i64, i: &SorobanAuthorizedInvocation) -> BytesN<32> {
    let pre = HashIdPreimage::SorobanAuthorization(HashIdPreimageSorobanAuthorization {
        network_id: XdrHash(e.ledger().get().network_id),
        nonce,
        signature_expiration_ledger: EXP,
        invocation: i.clone(),
    });
    let xdr = pre.to_xdr(Limits::none()).unwrap();
    e.crypto().sha256(&Bytes::from_slice(e, &xdr)).to_bytes()
}

fn entry(
    addr: &Address,
    nonce: i64,
    sig: ScVal,
    root: SorobanAuthorizedInvocation,
) -> SorobanAuthorizationEntry {
    SorobanAuthorizationEntry {
        credentials: SorobanCredentials::Address(SorobanAddressCredentials {
            address: addr.into(),
            nonce,
            signature_expiration_ledger: EXP,
            signature: sig,
        }),
        root_invocation: root,
    }
}

struct T {
    e: Env,
    account: Address,
    payer: Address,
    merchant: Address,
    other_merchant: Address,
    token: Address,
    policy: Address,
    nonce: core::cell::Cell<i64>,
}

impl T {
    fn new() -> T {
        let e = Env::default();
        e.ledger().set_sequence_number(100);
        e.cost_estimate().budget().reset_unlimited();
        let payer = e.register(Approver, ());
        let merchant = e.register(Approver, ());
        let other_merchant = e.register(Approver, ());
        let policy = e.register(ArrhaPolicy, ());
        let issuer = Address::generate(&e);
        let token = e.register_stellar_asset_contract_v2(issuer).address();

        let signers: Vec<Signer> = vec![&e, Signer::Delegated(payer.clone())];
        let guard = InstallParams::Guard(GuardParams {
            token: token.clone(),
        });
        let policies: Map<Address, Val> = map![&e, (policy.clone(), guard.into_val(&e))];
        let account = e.register(kit::WASM, (signers, policies));

        e.mock_all_auths_allowing_non_root_auth();
        StellarAssetClient::new(&e, &token).mint(&account, &1_000);
        e.set_auths(&[]);

        T {
            e,
            account,
            payer,
            merchant,
            other_merchant,
            token,
            policy,
            nonce: core::cell::Cell::new(1),
        }
    }

    fn next_nonce(&self) -> i64 {
        let n = self.nonce.get();
        self.nonce.set(n + 2);
        n
    }

    /// Authorize `root` on the account with `signer` choosing `rule_id`.
    fn auth(&self, signer: &Address, rule_id: u32, root: SorobanAuthorizedInvocation) {
        let e = &self.e;
        let n = self.next_nonce();
        let s = Signer::Delegated(signer.clone());
        let payload = AuthPayload {
            signers: map![e, (s, Bytes::new(e))],
            context_rule_ids: vec![e, rule_id],
        };
        let pre = AuthDigestPreimage {
            account: self.account.clone(),
            signature_payload: payload_hash(e, n, &root),
            context_rule_ids: vec![e, rule_id],
        };
        e.set_auths(&[
            entry(&self.account, n, sv(e, payload), root),
            entry(
                signer,
                n + 1,
                ScVal::Void,
                inv(&self.account, "__check_auth", std::vec![sv(e, pre)]),
            ),
        ]);
    }

    /// Authorize with no signer at all, choosing `rule_id`.
    fn auth_unsigned(&self, rule_id: u32, root: SorobanAuthorizedInvocation) {
        let e = &self.e;
        let n = self.next_nonce();
        let payload = AuthPayload {
            signers: Map::new(e),
            context_rule_ids: vec![e, rule_id],
        };
        e.set_auths(&[entry(&self.account, n, sv(e, payload), root)]);
    }

    fn token(&self) -> TokenClient<'_> {
        TokenClient::new(&self.e, &self.token)
    }
    fn acct(&self) -> kit::Client<'_> {
        kit::Client::new(&self.e, &self.account)
    }
    fn pol(&self) -> ArrhaPolicyClient<'_> {
        ArrhaPolicyClient::new(&self.e, &self.policy)
    }

    fn transfer_inv(
        &self,
        from: &Address,
        to: &Address,
        amount: i128,
    ) -> SorobanAuthorizedInvocation {
        let e = &self.e;
        inv(
            &self.token,
            "transfer",
            std::vec![sv(e, from.clone()), sv(e, to.clone()), sv(e, amount)],
        )
    }

    /// Payer approves a hold: adds a CallContract(token) rule signed by the merchant.
    fn create_hold(&self, merchant: &Address, amount: i128, valid_until: u32) -> u32 {
        let e = &self.e;
        let name = String::from_str(e, "hold");
        let ctype = kit::ContextRuleType::CallContract(self.token.clone());
        let signers: Vec<kit::Signer> = vec![e, kit::Signer::Delegated(merchant.clone())];
        let params = InstallParams::Hold(HoldParams {
            token: self.token.clone(),
            merchant: merchant.clone(),
            amount,
        });
        let policies: Map<Address, Val> = map![e, (self.policy.clone(), params.into_val(e))];
        let root = inv(
            &self.account,
            "add_context_rule",
            std::vec![
                sv(e, ctype.clone()),
                sv(e, name.clone()),
                sv(e, Some(valid_until)),
                sv(e, signers.clone()),
                sv(e, policies.clone()),
            ],
        );
        self.auth(&self.payer, 0, root);
        self.acct()
            .add_context_rule(&ctype, &name, &Some(valid_until), &signers, &policies)
            .id
    }

    fn capture(&self, signer: &Address, rule: u32, to: &Address, amount: i128) -> bool {
        self.auth(signer, rule, self.transfer_inv(&self.account, to, amount));
        self.token()
            .try_transfer(&self.account, to, &amount)
            .is_ok()
    }

    fn payer_transfer(&self, to: &Address, amount: i128) -> std::string::String {
        self.auth(&self.payer, 0, self.transfer_inv(&self.account, to, amount));
        match self.token().try_transfer(&self.account, to, &amount) {
            Ok(_) => "ok".into(),
            Err(err) => std::format!("{err:?}"),
        }
    }

    fn payer_execute(&self, target: &Address, f: &str, args: Vec<Val>) -> std::string::String {
        let e = &self.e;
        let sym = Symbol::new(e, f);
        let root = inv(
            &self.account,
            "execute",
            std::vec![
                sv(e, target.clone()),
                sv(e, sym.clone()),
                sv(e, args.clone())
            ],
        );
        self.auth(&self.payer, 0, root);
        match self.acct().try_execute(target, &sym, &args) {
            Ok(_) => "ok".into(),
            Err(err) => std::format!("{err:?}"),
        }
    }
}

// ---------------------------------------------------------------- S0 / S5

#[test]
fn s0_kit_account_accepts_custom_policy_at_construction_and_add_rule() {
    let t = T::new();
    assert_eq!(t.token().balance(&t.account), 1_000);
    let rule = t.create_hold(&t.merchant, 200, 1_000);
    assert_eq!(t.pol().held_total(&t.account), 200);
    let r = t.acct().get_context_rule(&rule);
    assert_eq!(r.policies, vec![&t.e, t.policy.clone()]);
    let _ = ContextRuleType::Default; // type parity with OZ crate
}

// ---------------------------------------------------------------- S1: merchant capture

#[test]
fn s1_merchant_partial_capture_then_rest_is_free() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, 1_000);
    assert!(t.capture(&t.merchant, rule, &t.merchant, 140));
    assert_eq!(t.token().balance(&t.merchant), 140);
    let h = t.pol().get_hold(&t.account, &rule).unwrap();
    assert_eq!(h.captured, 140);
    assert_eq!(t.pol().held_total(&t.account), 60);
    assert!(t.capture(&t.merchant, rule, &t.merchant, 60));
    assert_eq!(t.pol().held_total(&t.account), 0);
}

#[test]
fn s1_over_capture_rejected() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, 1_000);
    assert!(!t.capture(&t.merchant, rule, &t.merchant, 201));
    assert!(t.capture(&t.merchant, rule, &t.merchant, 150));
    assert!(
        !t.capture(&t.merchant, rule, &t.merchant, 51),
        "sum of partial captures over limit"
    );
}

#[test]
fn s1_capture_after_expiry_rejected() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, 1_000);
    t.e.ledger().set_sequence_number(1_001);
    assert!(!t.capture(&t.merchant, rule, &t.merchant, 10));
}

#[test]
fn s1_wrong_recipient_rejected() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, 1_000);
    let thief = Address::generate(&t.e);
    assert!(!t.capture(&t.merchant, rule, &thief, 10));
}

#[test]
fn s1_other_merchant_cannot_use_rule() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, 1_000);
    assert!(!t.capture(&t.other_merchant, rule, &t.merchant, 10));
    assert!(!t.capture(&t.other_merchant, rule, &t.other_merchant, 10));
}

#[test]
fn s1_unsigned_capture_rejected() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, 1_000);
    t.auth_unsigned(rule, t.transfer_inv(&t.account, &t.merchant, 10));
    assert!(t
        .token()
        .try_transfer(&t.account, &t.merchant, &10)
        .is_err());
}

#[test]
fn s1_zero_and_negative_rejected() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, 1_000);
    assert!(!t.capture(&t.merchant, rule, &t.merchant, 0));
    assert!(!t.capture(&t.merchant, rule, &t.merchant, -5));
}

#[test]
fn s1_replay_rejected() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, 1_000);
    let e = &t.e;
    // Build one auth set and submit it twice.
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
}

#[test]
fn s1_merchant_release_frees_funds() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, 1_000);
    t.e.mock_all_auths();
    t.pol().release(&t.account, &rule);
    t.e.set_auths(&[]);
    assert_eq!(t.pol().held_total(&t.account), 0);
    assert!(!t.capture(&t.merchant, rule, &t.merchant, 10));
}

#[test]
fn s1_many_concurrent_holds_sum() {
    let t = T::new();
    for _ in 0..5 {
        t.create_hold(&t.merchant, 100, 1_000);
    }
    assert_eq!(t.pol().held_total(&t.account), 500);
    let cpu_before = t.e.cost_estimate().budget().cpu_instruction_cost();
    let res = t.payer_transfer(&t.merchant, 501);
    let cpu = t.e.cost_estimate().budget().cpu_instruction_cost() - cpu_before;
    std::println!("S2 budget, 5 holds, payer transfer attempt: {res} cpu={cpu}");
}

// ---------------------------------------------------------------- S2: guard + balance

#[test]
fn s2_direct_transfer_guard_balance_read() {
    let t = T::new();
    t.create_hold(&t.merchant, 200, 1_000);
    let shop = Address::generate(&t.e);
    let within = t.payer_transfer(&shop, 800);
    std::println!("S2 direct transfer within free balance (800): {within}");
    let t2 = T::new();
    t2.create_hold(&t2.merchant, 200, 1_000);
    let shop2 = Address::generate(&t2.e);
    let over = t2.payer_transfer(&shop2, 801);
    std::println!("S2 direct transfer below held (801): {over}");
    assert_ne!(
        over, "ok",
        "guard must stop payer draining below held total"
    );
}

#[test]
fn s2_no_hold_direct_transfer_ok() {
    let t = T::new();
    let shop = Address::generate(&t.e);
    assert_eq!(t.payer_transfer(&shop, 1_000), "ok");
}

#[test]
fn s2_execute_transfer_guard_balance_read() {
    let t = T::new();
    t.create_hold(&t.merchant, 200, 1_000);
    let shop = Address::generate(&t.e);
    let e = &t.e;
    let ok = t.payer_execute(
        &t.token,
        "transfer",
        vec![
            e,
            t.account.into_val(e),
            shop.into_val(e),
            800i128.into_val(e),
        ],
    );
    std::println!("S2 execute transfer within free (800): {ok}");
    let bad = t.payer_execute(
        &t.token,
        "transfer",
        vec![
            e,
            t.account.into_val(e),
            shop.into_val(e),
            1i128.into_val(e),
        ],
    );
    std::println!("S2 execute transfer below held (+1): {bad}");
    assert_eq!(ok, "ok");
    assert_ne!(bad, "ok");
}

// ---------------------------------------------------------------- S3: management calls

fn self_call(t: &T, f: &str, args: std::vec::Vec<ScVal>, call: impl FnOnce() -> bool) -> bool {
    t.auth(&t.payer, 0, inv(&t.account, f, args));
    call()
}

#[test]
fn s3_payer_cannot_remove_active_hold_rule() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, 1_000);
    let e = &t.e;
    assert!(!self_call(
        &t,
        "remove_context_rule",
        std::vec![sv(e, rule)],
        || t.acct().try_remove_context_rule(&rule).is_ok()
    ));
}

#[test]
fn s3_payer_cannot_shorten_hold() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, 1_000);
    let e = &t.e;
    let v = Some(150u32);
    assert!(!self_call(
        &t,
        "update_context_rule_valid_until",
        std::vec![sv(e, rule), sv(e, v)],
        || t.acct()
            .try_update_context_rule_valid_until(&rule, &v)
            .is_ok()
    ));
}

#[test]
fn s3_payer_cannot_remove_guard_policy() {
    let t = T::new();
    t.create_hold(&t.merchant, 200, 1_000);
    let e = &t.e;
    let pid = t.acct().get_policy_id(&t.policy);
    assert!(!self_call(
        &t,
        "remove_policy",
        std::vec![sv(e, 0u32), sv(e, pid)],
        || t.acct().try_remove_policy(&0, &pid).is_ok()
    ));
}

#[test]
fn s3_payer_cannot_add_unguarded_rule() {
    let t = T::new();
    t.create_hold(&t.merchant, 200, 1_000);
    let e = &t.e;
    let ctype = kit::ContextRuleType::Default;
    let name = String::from_str(e, "escape");
    let signers: Vec<kit::Signer> = vec![e, kit::Signer::Delegated(t.payer.clone())];
    let none: Option<u32> = None;
    let policies: Map<Address, Val> = Map::new(e);
    let args = std::vec![
        sv(e, ctype.clone()),
        sv(e, name.clone()),
        sv(e, none),
        sv(e, signers.clone()),
        sv(e, policies.clone())
    ];
    assert!(!self_call(&t, "add_context_rule", args, || t
        .acct()
        .try_add_context_rule(&ctype, &name, &none, &signers, &policies)
        .is_ok()));
}

#[test]
fn s3_payer_cannot_upgrade_while_held() {
    let t = T::new();
    t.create_hold(&t.merchant, 200, 1_000);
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
    let r = t.acct().try_upgrade(&hash, &op);
    std::println!("S3 upgrade while held: {r:?}");
    assert!(r.is_err());
}

#[test]
fn s3_after_expiry_payer_can_remove_rule() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, 1_000);
    t.e.ledger().set_sequence_number(1_001);
    let e = &t.e;
    assert!(self_call(
        &t,
        "remove_context_rule",
        std::vec![sv(e, rule)],
        || t.acct().try_remove_context_rule(&rule).is_ok()
    ));
}

#[test]
fn s3_payer_cannot_pick_hold_rule_for_self_calls() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, 1_000);
    let e = &t.e;
    // Payer is not a signer on the hold rule, and the rule type does not match.
    t.auth(
        &t.payer,
        rule,
        inv(&t.account, "remove_context_rule", std::vec![sv(e, rule)]),
    );
    assert!(t.acct().try_remove_context_rule(&rule).is_err());
}

// ---------------------------------------------------------------- S4: other drains

#[test]
fn s4_approve_blocked_while_held() {
    let t = T::new();
    t.create_hold(&t.merchant, 200, 1_000);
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
    t.auth(&t.payer, 0, root);
    assert!(t
        .token()
        .try_approve(&t.account, &spender, &1, &500)
        .is_err());
}

#[test]
fn s4_drain_through_third_party_contract() {
    let t = T::new();
    t.create_hold(&t.merchant, 200, 1_000);
    let e = &t.e;
    let drainer = e.register(Drainer, ());
    let shop = Address::generate(e);
    // Payer authorizes drainer.drain → token.transfer(account, shop, 900)
    // The account authorizes the nested token.transfer (non-root authorization).
    t.auth(&t.payer, 0, t.transfer_inv(&t.account, &shop, 900));
    let r = DrainerClient::new(e, &drainer).try_drain(&t.token, &t.account, &shop, &900);
    std::println!(
        "S4 drain via third-party contract (900 of 1000, 200 held): {:?}",
        r.as_ref().map(|_| ())
    );
    assert!(
        r.is_err(),
        "guard must catch the nested token.transfer context"
    );
}

#[test]
fn s4_execute_into_third_party_contract() {
    let t = T::new();
    t.create_hold(&t.merchant, 200, 1_000);
    let e = &t.e;
    let drainer = e.register(Drainer, ());
    let shop = Address::generate(e);
    let args: Vec<Val> = vec![
        e,
        t.token.into_val(e),
        t.account.into_val(e),
        shop.into_val(e),
        900i128.into_val(e),
    ];
    let r = t.payer_execute(&drainer, "drain", args);
    std::println!("S4 execute → third-party → token.transfer (900): {r}");
    assert!(
        t.token().balance(&t.account) >= 200,
        "held funds must stay; result {r}"
    );
}

#[test]
#[should_panic]
fn s2_diag_direct_transfer_reason() {
    let t = T::new();
    t.create_hold(&t.merchant, 200, 1_000);
    let shop = Address::generate(&t.e);
    t.auth(&t.payer, 0, t.transfer_inv(&t.account, &shop, 10));
    t.token().transfer(&t.account, &shop, &10);
}

#[test]
#[should_panic]
fn s4_diag_third_party_reason() {
    let t = T::new();
    t.create_hold(&t.merchant, 200, 1_000);
    let e = &t.e;
    let drainer = e.register(Drainer, ());
    let shop = Address::generate(e);
    t.auth(&t.payer, 0, t.transfer_inv(&t.account, &shop, 10));
    DrainerClient::new(e, &drainer).drain(&t.token, &t.account, &shop, &10);
}

#[test]
fn s4_third_party_drain_without_hold_works() {
    // Control: the same nested-auth path succeeds when nothing is held, so the
    // rejection above comes from the guard and not from a malformed auth entry.
    let t = T::new();
    let e = &t.e;
    let drainer = e.register(Drainer, ());
    let shop = Address::generate(e);
    t.auth(&t.payer, 0, t.transfer_inv(&t.account, &shop, 900));
    let r = DrainerClient::new(e, &drainer).try_drain(&t.token, &t.account, &shop, &900);
    assert!(r.is_ok(), "{r:?}");
}

#[test]
fn s4_approve_blocked_even_without_hold() {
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
    t.auth(&t.payer, 0, root);
    assert!(t
        .token()
        .try_approve(&t.account, &spender, &1, &500)
        .is_err());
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
    let rule_val = t.acct().get_context_rule(&rule);
    let rule_raw: Val = rule_val.into_val(e);
    let rule_oz: stellar_accounts::smart_account::ContextRule = rule_raw.into_val(e);
    (ctx.into_val(e), signers, rule_oz)
}

#[test]
fn s4_payer_cannot_fake_capture_by_calling_policy_directly() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, 1_000);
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
    let r = t
        .pol()
        .try_enforce(&ctx_typed, &signers, &rule_oz, &t.account);
    assert!(r.is_err());
    assert_eq!(t.pol().held_total(&t.account), 200);
}

#[test]
fn s4_payer_cannot_fake_capture_through_execute() {
    let t = T::new();
    let rule = t.create_hold(&t.merchant, 200, 1_000);
    let e = &t.e;
    let (ctx, signers, rule_oz) = fake_capture_args(&t, rule);
    let args: Vec<Val> = vec![
        e,
        ctx,
        signers.into_val(e),
        rule_oz.into_val(e),
        t.account.into_val(e),
    ];
    let r = t.payer_execute(&t.policy, "enforce", args);
    assert_ne!(r, "ok");
    assert_eq!(t.pol().held_total(&t.account), 200);
}
