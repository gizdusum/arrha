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

/// Result of a call made through the real host: `Ok(())`, or the contract error code
/// that caused the failure (0 if the failure carries no contract error).
/// Nonce of the signer's `__check_auth` entry that goes with account nonce `n`.
pub fn signer_nonce(n: i64) -> i64 {
    n.checked_add(1).expect("nonce")
}

/// `i` as a `u32`, for small loop indexes in tests.
pub fn small(i: usize) -> u32 {
    u32::try_from(i).expect("small index")
}

pub type Outcome = Result<(), u32>;

/// The outcome expected when the policy rejects with `code`.
pub fn rejected(code: crate::ArrhaError) -> Outcome {
    Err(code as u32)
}

/// OpenZeppelin `SmartAccountError::UnvalidatedContext`: rule expired or of the wrong type.
pub const OZ_UNVALIDATED_CONTEXT: u32 = 3002;
/// OpenZeppelin `SmartAccountError::UnauthorizedSigner`: a signer not on the chosen rule.
pub const OZ_UNAUTHORIZED_SIGNER: u32 = 3016;

/// Runs `f` (a non-`try_` client call that panics on failure) and reports the code of the
/// first contract error in the host's diagnostic log. A policy panic inside
/// `__check_auth` reaches the caller only as `Error(Auth, InvalidAction)`; the original
/// contract error is the newest `Error(Contract, #N)` in the log attached to the panic.
/// Set `ARRHA_DEBUG=1` to print that log.
pub fn outcome(f: impl FnOnce()) -> Outcome {
    let payload = match std::panic::catch_unwind(std::panic::AssertUnwindSafe(f)) {
        Ok(()) => return Ok(()),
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
    if std::env::var("ARRHA_DEBUG").is_ok() {
        std::eprintln!("{msg}");
    }
    let code = msg
        .split("Error(Contract, #")
        .nth(1)
        .and_then(|rest| rest.split(')').next())
        .and_then(|n| n.parse().ok())
        .unwrap_or(0);
    Err(code)
}

/// Asserts that `f` fails because the policy raised `code`.
pub fn fails_with(code: crate::ArrhaError, f: impl FnOnce()) {
    assert_eq!(outcome(f), rejected(code), "expected {code:?}");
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

/// The policy's release wasm, as deployed. Tests that need it fail without it: a budget or
/// an attack that was never run must not read as passed. CI and `pnpm contracts:test` build
/// it first; it is only as fresh as the last build.
pub fn release_wasm() -> std::vec::Vec<u8> {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../target/wasm32v1-none/release/arrha_policy.wasm"
    );
    std::fs::read(path).unwrap_or_else(|e| {
        panic!("{path}: {e}. Run `stellar contract build --package arrha-policy` first.")
    })
}

/// How the payer's account comes to exist.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Wallet {
    /// Kit account registered directly, guard as constructor policy.
    Direct,
    /// Deployed by `arrha-factory` (how real Arrha wallets are made).
    Factory,
    /// Kit account with no policy at all; tests add the guard later.
    Bare,
}

pub struct T {
    pub e: Env,
    /// An `arrha-factory` pinned to this policy, token and the kit wasm.
    pub factory: Address,
    pub account: Address,
    pub payer: Address,
    pub merchant: Address,
    pub other_merchant: Address,
    pub token: Address,
    pub policy: Address,
    nonce: core::cell::Cell<i64>,
    /// While set, signed actions stay in the current ledger (see [`T::same_ledger`]).
    same_ledger: core::cell::Cell<bool>,
}

impl T {
    pub fn new() -> T {
        T::build(None, Wallet::Direct)
    }

    /// Like [`T::new`], with the account created as `wallet` says.
    pub fn wallet(wallet: Wallet) -> T {
        T::build(None, wallet)
    }

    /// Like [`T::new`], but with the policy loaded from a compiled wasm instead of
    /// native Rust, so budget numbers match on-chain execution.
    pub fn with_policy_wasm(wasm: &[u8]) -> T {
        T::build(Some(wasm), Wallet::Direct)
    }

    fn build(policy_wasm: Option<&[u8]>, wallet: Wallet) -> T {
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
        let kit_hash = e.deployer().upload_contract_wasm(kit::WASM);
        let factory = e.register(
            arrha_factory::ArrhaFactory,
            (kit_hash, policy.clone(), token.clone()),
        );
        let account = match wallet {
            Wallet::Direct => e.register(kit::WASM, (signers, policies)),
            Wallet::Factory => arrha_factory::ArrhaFactoryClient::new(&e, &factory)
                .deploy(&BytesN::from_array(&e, &[7; 32]), &signers),
            Wallet::Bare => e.register(kit::WASM, (signers, Map::<Address, Val>::new(&e))),
        };

        e.mock_all_auths_allowing_non_root_auth();
        StellarAssetClient::new(&e, &token).mint(&account, &1_000);
        e.set_auths(&[]);

        T {
            e,
            factory,
            account,
            payer,
            merchant,
            other_merchant,
            token,
            policy,
            nonce: core::cell::Cell::new(1),
            same_ledger: core::cell::Cell::new(false),
        }
    }

    /// Runs `f` with every signed action in it landing in the ledger that is current
    /// when it starts, as several transactions in one ledger would on chain. Outside
    /// this, [`T::auth`] moves to a new ledger before each signed action.
    pub fn same_ledger<R>(&self, f: impl FnOnce() -> R) -> R {
        self.next_ledger();
        self.same_ledger.set(true);
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(f));
        self.same_ledger.set(false);
        r.unwrap_or_else(|p| std::panic::resume_unwind(p))
    }

    /// Moves to the next ledger, as a new transaction on chain would. Does nothing
    /// inside [`T::same_ledger`].
    pub fn next_ledger(&self) {
        if self.same_ledger.get() {
            return;
        }
        let seq = self.e.ledger().sequence();
        self.e
            .ledger()
            .set_sequence_number(seq.checked_add(1).expect("ledger sequence"));
    }

    /// A fresh nonce for the account's auth entry; the signer's `__check_auth` entry
    /// uses [`signer_nonce`] of it.
    pub fn next_nonce(&self) -> i64 {
        let n = self.nonce.get();
        self.nonce.set(n.checked_add(2).expect("nonce"));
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
                signer_nonce(n),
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

    /// Merchant-signed capture through hold rule `rule`.
    pub fn capture(&self, signer: &Address, rule: u32, to: &Address, amount: i128) -> Outcome {
        self.auth(signer, rule, self.transfer_inv(&self.account, to, amount));
        outcome(|| self.token().transfer(&self.account, to, &amount))
    }

    /// Payer-signed direct `token.transfer` from the account.
    pub fn payer_transfer(&self, to: &Address, amount: i128) -> Outcome {
        self.auth(&self.payer, 0, self.transfer_inv(&self.account, to, amount));
        outcome(|| self.token().transfer(&self.account, to, &amount))
    }

    /// Payer-signed `account.execute(target, f, args)`.
    pub fn payer_execute(&self, target: &Address, f: &str, args: Vec<Val>) -> Outcome {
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
        outcome(|| self.acct().execute(target, &sym, &args))
    }
}

mod adversarial;
mod batch;
mod factory;
mod integration;
mod same_entry;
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
        call: impl FnOnce(),
    ) -> Outcome {
        self.auth(&self.payer, 0, inv(&self.account, f, args));
        outcome(call)
    }

    pub fn release(&self, rule: u32) -> Outcome {
        let e = &self.e;
        let root = inv(
            &self.policy,
            "release",
            std::vec![sv(e, self.account.clone()), sv(e, rule)],
        );
        e.set_auths(&[entry(&self.merchant, self.next_nonce(), ScVal::Void, root)]);
        outcome(|| self.pol().release(&self.account, &rule))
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
