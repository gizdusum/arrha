//! Shared test harness: the real Smart Account Kit 0.11.1 account wasm
//! (`contracts/fixtures`), a real Stellar Asset Contract and real auth entries.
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
use stellar_accounts::smart_account::{AuthDigestPreimage, AuthPayload, Signer};

use crate::{ArrhaPolicy, ArrhaPolicyClient, GuardParams, HoldParams, InstallParams};

pub mod kit {
    soroban_sdk::contractimport!(file = "../fixtures/sak-0.11.1-account.wasm");
}

pub const EXP: u32 = 1_000_000;
pub const START: u32 = 100;

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq)]
#[repr(u32)]
pub enum E {
    X = 1,
}

/// Stand-in for a signer (passkey or merchant key): approves anything it is asked to.
#[contract]
pub struct Approver;

#[contractimpl]
impl CustomAccountInterface for Approver {
    type Error = E;
    type Signature = Val;
    fn __check_auth(_e: Env, _p: Hash<32>, _s: Val, _c: Vec<Context>) -> Result<(), E> {
        Ok(())
    }
}

/// A third-party contract that moves the account's tokens.
#[contract]
pub struct Drainer;

#[contractimpl]
impl Drainer {
    pub fn drain(e: Env, token: Address, from: Address, to: Address, amount: i128) {
        TokenClient::new(&e, &token).transfer(&from, &to, &amount);
    }
}

/// Runs `f`, which must panic, and asserts that the policy raised `code` somewhere
/// underneath. A policy panic inside `__check_auth` reaches the caller as
/// `Error(Auth, InvalidAction)`; the original contract error is in the diagnostic event
/// log the host attaches to the panic message.
pub fn fails_with(code: crate::ArrhaError, f: impl FnOnce()) {
    let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(f));
    let payload = match r {
        Ok(()) => panic!("expected a failure with {code:?}, but the call succeeded"),
        Err(p) => p,
    };
    let msg = payload
        .downcast_ref::<std::string::String>()
        .cloned()
        .or_else(|| {
            payload
                .downcast_ref::<&str>()
                .map(|s| std::string::String::from(*s))
        })
        .unwrap_or_default();
    let needle = std::format!("Error(Contract, #{})", code as u32);
    assert!(
        msg.contains(&needle),
        "expected {needle} ({code:?}) in:\n{}",
        &msg[..msg.len().min(3000)]
    );
}

pub fn sv<T: IntoVal<Env, Val>>(e: &Env, v: T) -> ScVal {
    ScVal::try_from_val(e, &v.into_val(e)).unwrap()
}

pub fn inv(
    contract: &Address,
    name: &str,
    args: std::vec::Vec<ScVal>,
) -> SorobanAuthorizedInvocation {
    SorobanAuthorizedInvocation {
        function: SorobanAuthorizedFunction::ContractFn(InvokeContractArgs {
            contract_address: contract.into(),
            function_name: name.try_into().unwrap(),
            args: args.try_into().unwrap(),
        }),
        sub_invocations: VecM::default(),
    }
}

pub fn payload_hash(e: &Env, nonce: i64, i: &SorobanAuthorizedInvocation) -> BytesN<32> {
    let pre = HashIdPreimage::SorobanAuthorization(HashIdPreimageSorobanAuthorization {
        network_id: XdrHash(e.ledger().get().network_id),
        nonce,
        signature_expiration_ledger: EXP,
        invocation: i.clone(),
    });
    let xdr = pre.to_xdr(Limits::none()).unwrap();
    e.crypto().sha256(&Bytes::from_slice(e, &xdr)).to_bytes()
}

pub fn entry(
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

pub struct T {
    pub e: Env,
    pub account: Address,
    pub payer: Address,
    pub merchant: Address,
    pub other_merchant: Address,
    pub token: Address,
    pub policy: Address,
    nonce: core::cell::Cell<i64>,
}

impl T {
    pub fn new() -> T {
        T::build(None)
    }

    /// Like [`T::new`], but with the policy loaded from a compiled wasm instead of
    /// native Rust, so budget numbers match on-chain execution.
    pub fn with_policy_wasm(wasm: &[u8]) -> T {
        T::build(Some(wasm))
    }

    fn build(policy_wasm: Option<&[u8]>) -> T {
        let e = Env::default();
        e.ledger().set_sequence_number(START);
        e.cost_estimate().budget().reset_unlimited();
        let payer = e.register(Approver, ());
        let merchant = e.register(Approver, ());
        let other_merchant = e.register(Approver, ());
        let policy = match policy_wasm {
            Some(wasm) => e.register(wasm, ()),
            None => e.register(ArrhaPolicy, ()),
        };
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

    /// Moves to the next ledger, as a new transaction on chain would.
    pub fn next_ledger(&self) {
        let seq = self.e.ledger().sequence();
        self.e.ledger().set_sequence_number(seq + 1);
    }

    pub fn next_nonce(&self) -> i64 {
        let n = self.nonce.get();
        self.nonce.set(n + 2);
        n
    }

    /// Authorize `root` on the account with `signer` choosing `rule_id`.
    pub fn auth(&self, signer: &Address, rule_id: u32, root: SorobanAuthorizedInvocation) {
        let e = &self.e;
        // Each signed action is its own transaction, so it lands in a new ledger.
        self.next_ledger();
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
    pub fn auth_unsigned(&self, rule_id: u32, root: SorobanAuthorizedInvocation) {
        let e = &self.e;
        self.next_ledger();
        let n = self.next_nonce();
        let payload = AuthPayload {
            signers: Map::new(e),
            context_rule_ids: vec![e, rule_id],
        };
        e.set_auths(&[entry(&self.account, n, sv(e, payload), root)]);
    }

    pub fn token(&self) -> TokenClient<'_> {
        TokenClient::new(&self.e, &self.token)
    }
    pub fn acct(&self) -> kit::Client<'_> {
        kit::Client::new(&self.e, &self.account)
    }
    pub fn pol(&self) -> ArrhaPolicyClient<'_> {
        ArrhaPolicyClient::new(&self.e, &self.policy)
    }

    pub fn transfer_inv(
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
    pub fn create_hold(&self, merchant: &Address, amount: i128, valid_until: u32) -> u32 {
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

    pub fn capture(&self, signer: &Address, rule: u32, to: &Address, amount: i128) -> bool {
        self.auth(signer, rule, self.transfer_inv(&self.account, to, amount));
        self.token()
            .try_transfer(&self.account, to, &amount)
            .is_ok()
    }

    pub fn payer_transfer(&self, to: &Address, amount: i128) -> std::string::String {
        self.auth(&self.payer, 0, self.transfer_inv(&self.account, to, amount));
        match self.token().try_transfer(&self.account, to, &amount) {
            Ok(_) => "ok".into(),
            Err(err) => std::format!("{err:?}"),
        }
    }

    pub fn payer_execute(&self, target: &Address, f: &str, args: Vec<Val>) -> std::string::String {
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

mod batch;
mod integration;
mod unit;

impl T {
    /// Payer tries to add a context rule; returns whether it went through.
    pub fn try_add_rule(
        &self,
        ctype: kit::ContextRuleType,
        valid_until: Option<u32>,
        signers: Vec<kit::Signer>,
        policies: Map<Address, Val>,
    ) -> Result<u32, std::string::String> {
        let e = &self.e;
        let name = String::from_str(e, "rule");
        let root = inv(
            &self.account,
            "add_context_rule",
            std::vec![
                sv(e, ctype.clone()),
                sv(e, name.clone()),
                sv(e, valid_until),
                sv(e, signers.clone()),
                sv(e, policies.clone())
            ],
        );
        self.auth(&self.payer, 0, root);
        match self
            .acct()
            .try_add_context_rule(&ctype, &name, &valid_until, &signers, &policies)
        {
            Ok(Ok(r)) => Ok(r.id),
            other => Err(std::format!("{other:?}")),
        }
    }

    pub fn hold_policies(&self, merchant: &Address, amount: i128) -> Map<Address, Val> {
        let e = &self.e;
        let params = InstallParams::Hold(HoldParams {
            token: self.token.clone(),
            merchant: merchant.clone(),
            amount,
        });
        map![e, (self.policy.clone(), params.into_val(e))]
    }

    pub fn merchant_signers(&self, merchant: &Address) -> Vec<kit::Signer> {
        vec![&self.e, kit::Signer::Delegated(merchant.clone())]
    }

    /// Payer calls one of the account's own management functions.
    pub fn payer_self_call(
        &self,
        f: &str,
        args: std::vec::Vec<ScVal>,
        call: impl FnOnce() -> bool,
    ) -> bool {
        self.auth(&self.payer, 0, inv(&self.account, f, args));
        call()
    }

    pub fn release(&self, rule: u32) -> bool {
        let e = &self.e;
        let root = inv(
            &self.policy,
            "release",
            std::vec![sv(e, self.account.clone()), sv(e, rule)],
        );
        e.set_auths(&[entry(&self.merchant, self.next_nonce(), ScVal::Void, root)]);
        self.pol().try_release(&self.account, &rule).is_ok()
    }

    pub fn exec_transfer_args(&self, to: &Address, amount: i128) -> Vec<Val> {
        let e = &self.e;
        vec![
            e,
            self.account.into_val(e),
            to.into_val(e),
            amount.into_val(e),
        ]
    }

    pub fn balance(&self) -> i128 {
        self.token().balance(&self.account)
    }
}
