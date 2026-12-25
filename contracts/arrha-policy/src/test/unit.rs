//! Unit tests: the policy called directly with `mock_all_auths` and crafted
//! `ContextRule` / `Context` values. Each case asserts the exact `ArrhaError`.
extern crate std;

use soroban_sdk::{
    auth::{Context, ContractContext},
    testutils::{
        storage::{Persistent as _, Temporary as _},
        Address as _, Ledger,
    },
    token::StellarAssetClient,
    vec,
    xdr::{ScErrorCode, ScErrorType},
    Address, Bytes, Env, Error, Event, IntoVal, InvokeError, Map, String, Symbol, Val, Vec,
};
use stellar_accounts::smart_account::{ContextRule, ContextRuleType, Signer};

use super::small;
use crate::{
    storage::{Key, EXTEND_THRESHOLD, EXTEND_TO, MAX_HOLDS_PER_ACCOUNT},
    ArrhaError, ArrhaPolicy, ArrhaPolicyClient, GuardInstalled, GuardParams, GuardRemoved,
    HoldCaptured, HoldCreated, HoldParams, HoldReleased, HoldStatus, InstallParams,
    MAX_HOLD_LEDGERS,
};

const NOW: u32 = 1_000;
const GUARD_RULE: u32 = 0;

struct U {
    e: Env,
    policy: Address,
    token: Address,
    account: Address,
    payer: Address,
    merchant: Address,
}

fn err(code: ArrhaError) -> Result<Error, InvokeError> {
    Ok(Error::from_contract_error(code as u32))
}

impl U {
    /// Fresh env with the guard installed on rule 0 and 1 000 tokens on the account.
    fn new() -> U {
        let u = U::bare();
        u.pol()
            .install(&u.guard_params(), &u.guard_rule(), &u.account);
        u
    }

    /// Fresh env without the guard.
    fn bare() -> U {
        let e = Env::default();
        e.mock_all_auths();
        e.ledger().set_sequence_number(NOW);
        let policy = e.register(ArrhaPolicy, ());
        let token = e
            .register_stellar_asset_contract_v2(Address::generate(&e))
            .address();
        let account = Address::generate(&e);
        StellarAssetClient::new(&e, &token).mint(&account, &1_000);
        let payer = Address::generate(&e);
        let merchant = Address::generate(&e);
        U {
            e,
            policy,
            token,
            account,
            payer,
            merchant,
        }
    }

    fn pol(&self) -> ArrhaPolicyClient<'_> {
        ArrhaPolicyClient::new(&self.e, &self.policy)
    }

    fn rule(
        &self,
        id: u32,
        ctype: ContextRuleType,
        signers: Vec<Signer>,
        policies: Vec<Address>,
        valid_until: Option<u32>,
    ) -> ContextRule {
        let e = &self.e;
        let mut signer_ids = Vec::new(e);
        for i in 0..signers.len() {
            signer_ids.push_back(i.saturating_add(10));
        }
        let mut policy_ids = Vec::new(e);
        for i in 0..policies.len() {
            policy_ids.push_back(i.saturating_add(20));
        }
        ContextRule {
            id,
            context_type: ctype,
            name: String::from_str(e, "r"),
            signers,
            signer_ids,
            policies,
            policy_ids,
            valid_until,
        }
    }

    fn guard_rule(&self) -> ContextRule {
        self.rule(
            GUARD_RULE,
            ContextRuleType::Default,
            vec![&self.e, Signer::Delegated(self.payer.clone())],
            vec![&self.e, self.policy.clone()],
            None,
        )
    }

    fn guard_params(&self) -> InstallParams {
        InstallParams::Guard(GuardParams {
            token: self.token.clone(),
        })
    }

    fn hold_rule(&self, id: u32, valid_until: Option<u32>) -> ContextRule {
        self.rule(
            id,
            ContextRuleType::CallContract(self.token.clone()),
            vec![&self.e, Signer::Delegated(self.merchant.clone())],
            vec![&self.e, self.policy.clone()],
            valid_until,
        )
    }

    fn hold_params(&self, amount: i128) -> InstallParams {
        InstallParams::Hold(HoldParams {
            token: self.token.clone(),
            merchant: self.merchant.clone(),
            amount,
        })
    }

    /// Installs a valid hold on rule `id`.
    fn hold(&self, id: u32, amount: i128) {
        self.pol().install(
            &self.hold_params(amount),
            &self.hold_rule(id, Some(NOW + 100)),
            &self.account,
        );
    }

    fn try_install_hold(
        &self,
        params: InstallParams,
        rule: ContextRule,
    ) -> Result<Error, InvokeError> {
        self.pol()
            .try_install(&params, &rule, &self.account)
            .unwrap_err()
    }

    fn call(&self, contract: &Address, f: &str, args: Vec<Val>) -> Context {
        Context::Contract(ContractContext {
            contract: contract.clone(),
            fn_name: Symbol::new(&self.e, f),
            args,
        })
    }

    fn transfer_ctx(&self, from: &Address, to: &Address, amount: i128) -> Context {
        let e = &self.e;
        self.call(
            &self.token,
            "transfer",
            vec![e, from.into_val(e), to.into_val(e), amount.into_val(e)],
        )
    }

    /// Merchant capture through hold rule `id`.
    fn capture(&self, id: u32, amount: i128) -> Result<(), Result<Error, InvokeError>> {
        self.capture_with(
            id,
            self.transfer_ctx(&self.account, &self.merchant, amount),
            &self.merchant,
        )
    }

    fn capture_with(
        &self,
        id: u32,
        ctx: Context,
        signer: &Address,
    ) -> Result<(), Result<Error, InvokeError>> {
        let signers = vec![&self.e, Signer::Delegated(signer.clone())];
        let rule = self.hold_rule(id, Some(NOW + 100));
        self.pol()
            .try_enforce(&ctx, &signers, &rule, &self.account)
            .map(|_| ())
    }

    /// Payer action through the guard rule, signed by the payer.
    fn guard(&self, ctx: Context) -> Result<(), Result<Error, InvokeError>> {
        let signers = vec![&self.e, Signer::Delegated(self.payer.clone())];
        self.pol()
            .try_enforce(&ctx, &signers, &self.guard_rule(), &self.account)
            .map(|_| ())
    }

    fn self_call(&self, f: &str, args: Vec<Val>) -> Result<(), Result<Error, InvokeError>> {
        self.guard(self.call(&self.account, f, args))
    }

    fn execute(
        &self,
        target: &Address,
        f: &str,
        args: Vec<Val>,
    ) -> Result<(), Result<Error, InvokeError>> {
        let e = &self.e;
        let sym = Symbol::new(e, f);
        self.self_call(
            "execute",
            vec![e, target.into_val(e), sym.into_val(e), args.into_val(e)],
        )
    }

    fn exec_transfer(&self, amount: i128) -> Result<(), Result<Error, InvokeError>> {
        let e = &self.e;
        let shop = Address::generate(e);
        self.execute(
            &self.token,
            "transfer",
            vec![
                e,
                self.account.into_val(e),
                shop.into_val(e),
                amount.into_val(e),
            ],
        )
    }

    fn events(&self) -> soroban_sdk::testutils::ContractEvents {
        use soroban_sdk::testutils::Events as _;
        self.e.events().all().filter_by_contract(&self.policy)
    }
}

// ------------------------------------------------------------------ install: guard

#[test]
fn guard_install_requires_default_rule() {
    let u = U::bare();
    let rule = u.hold_rule(GUARD_RULE, None);
    assert_eq!(
        u.pol()
            .try_install(&u.guard_params(), &rule, &u.account)
            .unwrap_err(),
        err(ArrhaError::InvalidInstall)
    );
}

#[test]
fn guard_install_twice_rejected() {
    let u = U::new();
    let mut rule = u.guard_rule();
    rule.id = 5;
    assert_eq!(
        u.pol()
            .try_install(&u.guard_params(), &rule, &u.account)
            .unwrap_err(),
        err(ArrhaError::GuardExists)
    );
}

#[test]
fn guard_install_emits_event() {
    let u = U::bare();
    u.pol()
        .install(&u.guard_params(), &u.guard_rule(), &u.account);
    assert_eq!(
        u.events(),
        [GuardInstalled {
            account: u.account.clone(),
            rule_id: GUARD_RULE,
            token: u.token.clone()
        }
        .to_xdr(&u.e, &u.policy)]
    );
    assert_eq!(u.pol().guarded_token(&u.account), Some(u.token.clone()));
}

// ------------------------------------------------------------------ install: hold

#[test]
fn hold_install_valid_emits_event() {
    let u = U::new();
    u.pol().install(
        &u.hold_params(200),
        &u.hold_rule(1, Some(NOW + 100)),
        &u.account,
    );
    assert_eq!(
        u.events(),
        [HoldCreated {
            account: u.account.clone(),
            merchant: u.merchant.clone(),
            rule_id: 1,
            token: u.token.clone(),
            amount: 200,
            valid_until: NOW + 100,
        }
        .to_xdr(&u.e, &u.policy)]
    );
    let h = u.pol().get_hold(&u.account, &1).unwrap();
    assert_eq!(
        (h.authorized, h.captured, h.valid_until, h.released),
        (200, 0, NOW + 100, false)
    );
    assert_eq!(u.pol().held_total(&u.account), 200);
}

#[test]
fn hold_install_without_guard() {
    let u = U::bare();
    assert_eq!(
        u.try_install_hold(u.hold_params(10), u.hold_rule(1, Some(NOW + 1))),
        err(ArrhaError::GuardMissing)
    );
}

#[test]
fn hold_install_wrong_context_type() {
    let u = U::new();
    let e = &u.e;
    let mut rule = u.hold_rule(1, Some(NOW + 1));
    rule.context_type = ContextRuleType::Default;
    assert_eq!(
        u.try_install_hold(u.hold_params(10), rule.clone()),
        err(ArrhaError::InvalidInstall)
    );
    rule.context_type = ContextRuleType::CallContract(Address::generate(e));
    assert_eq!(
        u.try_install_hold(u.hold_params(10), rule),
        err(ArrhaError::InvalidInstall)
    );
}

#[test]
fn hold_install_token_other_than_guarded() {
    let u = U::new();
    let other =
        u.e.register_stellar_asset_contract_v2(Address::generate(&u.e))
            .address();
    let mut rule = u.hold_rule(1, Some(NOW + 1));
    rule.context_type = ContextRuleType::CallContract(other.clone());
    let p = InstallParams::Hold(HoldParams {
        token: other,
        merchant: u.merchant.clone(),
        amount: 10,
    });
    assert_eq!(u.try_install_hold(p, rule), err(ArrhaError::InvalidInstall));
}

#[test]
fn hold_install_extra_signers() {
    let u = U::new();
    let e = &u.e;
    let mut rule = u.hold_rule(1, Some(NOW + 1));
    rule.signers.push_back(Signer::Delegated(u.payer.clone()));
    rule.signer_ids.push_back(99);
    assert_eq!(
        u.try_install_hold(u.hold_params(10), rule),
        err(ArrhaError::InvalidInstall)
    );
    // An external (passkey) signer instead of the merchant.
    let mut rule = u.hold_rule(1, Some(NOW + 1));
    rule.signers = vec![
        e,
        Signer::External(Address::generate(e), Bytes::from_slice(e, &[1, 2, 3])),
    ];
    assert_eq!(
        u.try_install_hold(u.hold_params(10), rule),
        err(ArrhaError::InvalidInstall)
    );
    // The signer is someone other than the merchant in the params.
    let mut rule = u.hold_rule(1, Some(NOW + 1));
    rule.signers = vec![e, Signer::Delegated(Address::generate(e))];
    assert_eq!(
        u.try_install_hold(u.hold_params(10), rule),
        err(ArrhaError::InvalidInstall)
    );
}

#[test]
fn hold_install_merchant_is_account() {
    let u = U::new();
    let e = &u.e;
    let mut rule = u.hold_rule(1, Some(NOW + 1));
    rule.signers = vec![e, Signer::Delegated(u.account.clone())];
    let p = InstallParams::Hold(HoldParams {
        token: u.token.clone(),
        merchant: u.account.clone(),
        amount: 10,
    });
    assert_eq!(u.try_install_hold(p, rule), err(ArrhaError::InvalidInstall));
}

#[test]
fn hold_install_extra_policies() {
    let u = U::new();
    let mut rule = u.hold_rule(1, Some(NOW + 1));
    rule.policies.push_back(Address::generate(&u.e));
    rule.policy_ids.push_back(98);
    assert_eq!(
        u.try_install_hold(u.hold_params(10), rule),
        err(ArrhaError::InvalidInstall)
    );
}

#[test]
fn hold_install_zero_or_negative_amount() {
    let u = U::new();
    assert_eq!(
        u.try_install_hold(u.hold_params(0), u.hold_rule(1, Some(NOW + 1))),
        err(ArrhaError::InvalidAmount)
    );
    assert_eq!(
        u.try_install_hold(u.hold_params(-1), u.hold_rule(1, Some(NOW + 1))),
        err(ArrhaError::InvalidAmount)
    );
}

#[test]
fn hold_install_duration() {
    let u = U::new();
    assert_eq!(
        u.try_install_hold(u.hold_params(10), u.hold_rule(1, None)),
        err(ArrhaError::InvalidDuration)
    );
    assert_eq!(
        u.try_install_hold(u.hold_params(10), u.hold_rule(1, Some(NOW))),
        err(ArrhaError::InvalidDuration)
    );
    assert_eq!(
        u.try_install_hold(u.hold_params(10), u.hold_rule(1, Some(NOW - 1))),
        err(ArrhaError::InvalidDuration)
    );
    assert_eq!(
        u.try_install_hold(
            u.hold_params(10),
            u.hold_rule(1, Some(NOW + MAX_HOLD_LEDGERS + 1))
        ),
        err(ArrhaError::InvalidDuration)
    );
    // Exactly the maximum is allowed.
    u.pol().install(
        &u.hold_params(10),
        &u.hold_rule(1, Some(NOW + MAX_HOLD_LEDGERS)),
        &u.account,
    );
}

#[test]
fn hold_install_same_rule_twice() {
    let u = U::new();
    u.hold(1, 10);
    assert_eq!(
        u.try_install_hold(u.hold_params(10), u.hold_rule(1, Some(NOW + 1))),
        err(ArrhaError::InvalidInstall)
    );
}

#[test]
fn hold_install_only_against_free_balance() {
    let u = U::new();
    assert_eq!(
        u.try_install_hold(u.hold_params(1_001), u.hold_rule(1, Some(NOW + 1))),
        err(ArrhaError::InsufficientFunds)
    );
    u.hold(1, 700);
    // 300 free: a second hold of 301 would double-book 1 token.
    assert_eq!(
        u.try_install_hold(u.hold_params(301), u.hold_rule(2, Some(NOW + 1))),
        err(ArrhaError::InsufficientFunds)
    );
    u.hold(2, 300);
    assert_eq!(u.pol().held_total(&u.account), 1_000);
}

#[test]
fn hold_install_15th_rejected() {
    let u = U::new();
    for id in 1..=MAX_HOLDS_PER_ACCOUNT {
        u.hold(id, 10);
    }
    assert_eq!(u.pol().get_holds(&u.account).len(), MAX_HOLDS_PER_ACCOUNT);
    assert_eq!(
        u.try_install_hold(u.hold_params(10), u.hold_rule(15, Some(NOW + 1))),
        err(ArrhaError::TooManyHolds)
    );
}

// ------------------------------------------------------------------ capture

#[test]
fn capture_partial_emits_event() {
    let u = U::new();
    u.hold(1, 200);
    u.capture(1, 140).unwrap();
    assert_eq!(
        u.events(),
        [HoldCaptured {
            account: u.account.clone(),
            merchant: u.merchant.clone(),
            rule_id: 1,
            amount: 140,
            captured_total: 140,
            remaining: 60,
        }
        .to_xdr(&u.e, &u.policy)]
    );
    assert_eq!(u.pol().held_total(&u.account), 60);
}

#[test]
fn capture_over_amount() {
    let u = U::new();
    u.hold(1, 200);
    assert_eq!(u.capture(1, 201).unwrap_err(), err(ArrhaError::OverCapture));
}

#[test]
fn capture_sum_of_partials() {
    let u = U::new();
    u.hold(1, 200);
    u.capture(1, 150).unwrap();
    assert_eq!(u.capture(1, 51).unwrap_err(), err(ArrhaError::OverCapture));
    u.capture(1, 50).unwrap();
    // Fully captured: the hold is closed.
    assert_eq!(u.capture(1, 1).unwrap_err(), err(ArrhaError::HoldClosed));
    assert_eq!(
        u.pol().get_hold(&u.account, &1).unwrap().status(&u.e),
        HoldStatus::Captured
    );
}

#[test]
fn capture_zero_or_negative() {
    let u = U::new();
    u.hold(1, 200);
    assert_eq!(u.capture(1, 0).unwrap_err(), err(ArrhaError::InvalidAmount));
    assert_eq!(
        u.capture(1, -1).unwrap_err(),
        err(ArrhaError::InvalidAmount)
    );
}

#[test]
fn capture_after_expiry() {
    let u = U::new();
    u.hold(1, 200);
    u.e.ledger().set_sequence_number(NOW + 100);
    u.capture(1, 1).unwrap(); // valid_until is inclusive, like the OZ rule
    u.e.ledger().set_sequence_number(NOW + 101);
    assert_eq!(u.capture(1, 1).unwrap_err(), err(ArrhaError::HoldClosed));
    assert_eq!(u.pol().held_total(&u.account), 0);
}

#[test]
fn capture_wrong_recipient() {
    let u = U::new();
    u.hold(1, 200);
    let thief = Address::generate(&u.e);
    let ctx = u.transfer_ctx(&u.account, &thief, 10);
    assert_eq!(
        u.capture_with(1, ctx, &u.merchant).unwrap_err(),
        err(ArrhaError::WrongCall)
    );
}

#[test]
fn capture_wrong_from() {
    let u = U::new();
    u.hold(1, 200);
    let other = Address::generate(&u.e);
    let ctx = u.transfer_ctx(&other, &u.merchant, 10);
    assert_eq!(
        u.capture_with(1, ctx, &u.merchant).unwrap_err(),
        err(ArrhaError::WrongCall)
    );
}

#[test]
fn capture_wrong_token_or_fn() {
    let u = U::new();
    let e = &u.e;
    u.hold(1, 200);
    let other = Address::generate(e);
    let args = vec![
        e,
        u.account.into_val(e),
        u.merchant.into_val(e),
        10i128.into_val(e),
    ];
    let ctx = u.call(&other, "transfer", args.clone());
    assert_eq!(
        u.capture_with(1, ctx, &u.merchant).unwrap_err(),
        err(ArrhaError::WrongCall)
    );
    let approve = vec![
        e,
        u.account.into_val(e),
        u.merchant.into_val(e),
        10i128.into_val(e),
        500u32.into_val(e),
    ];
    let ctx = u.call(&u.token, "approve", approve);
    assert_eq!(
        u.capture_with(1, ctx, &u.merchant).unwrap_err(),
        err(ArrhaError::WrongCall)
    );
    let ctx = u.call(
        &u.token,
        "burn",
        vec![e, u.account.into_val(e), 10i128.into_val(e)],
    );
    assert_eq!(
        u.capture_with(1, ctx, &u.merchant).unwrap_err(),
        err(ArrhaError::WrongCall)
    );
}

#[test]
fn capture_malformed_args() {
    let u = U::new();
    let e = &u.e;
    u.hold(1, 200);
    let ctx = u.call(
        &u.token,
        "transfer",
        vec![
            e,
            u.account.into_val(e),
            u.merchant.into_val(e),
            10u32.into_val(e),
        ],
    );
    assert_eq!(
        u.capture_with(1, ctx, &u.merchant).unwrap_err(),
        err(ArrhaError::BadArgs)
    );
}

#[test]
fn capture_merchant_not_signed() {
    let u = U::new();
    u.hold(1, 200);
    let ctx = u.transfer_ctx(&u.account, &u.merchant, 10);
    assert_eq!(
        u.capture_with(1, ctx.clone(), &u.payer).unwrap_err(),
        err(ArrhaError::MerchantNotSigned)
    );
    let none: Vec<Signer> = Vec::new(&u.e);
    let r = u
        .pol()
        .try_enforce(&ctx, &none, &u.hold_rule(1, Some(NOW + 100)), &u.account);
    assert_eq!(r.unwrap_err(), err(ArrhaError::MerchantNotSigned));
}

#[test]
fn enforce_on_unknown_rule() {
    let u = U::new();
    assert_eq!(u.capture(7, 1).unwrap_err(), err(ArrhaError::NotInstalled));
    let b = U::bare();
    assert_eq!(
        b.guard(b.transfer_ctx(&b.account, &b.merchant, 1))
            .unwrap_err(),
        err(ArrhaError::NotInstalled)
    );
}

// ------------------------------------------------------------------ strangers

impl U {
    /// Everything the policy has stored, for every account.
    fn stored(&self) -> (Map<Val, Val>, Map<Val, Val>) {
        self.e.as_contract(&self.policy, || {
            let s = self.e.storage();
            (s.persistent().all(), s.temporary().all())
        })
    }

    /// `call` is refused while nobody has authorized anything, leaves the policy's storage as it
    /// was, and goes through with the account's authorization: that alone was missing.
    fn needs_the_account<T: core::fmt::Debug>(
        &self,
        call: impl Fn() -> Result<T, Result<Error, InvokeError>>,
    ) {
        let before = self.stored();
        self.e.set_auths(&[]);
        // The host's refusal, not one of the policy's own errors.
        let no_auth = Error::from_type_and_code(ScErrorType::Context, ScErrorCode::InvalidAction);
        assert_eq!(call().unwrap_err(), Ok(no_auth));
        assert_eq!(self.stored(), before);
        self.e.mock_all_auths();
        call().unwrap();
        let asked: std::vec::Vec<Address> = self.e.auths().into_iter().map(|a| a.0).collect();
        assert_eq!(asked, std::slice::from_ref(&self.account));
        assert_ne!(self.stored(), before);
    }
}

#[test]
fn stranger_cannot_install() {
    let u = U::new();
    u.hold(1, 200);
    u.needs_the_account(|| {
        let rule = u.hold_rule(2, Some(NOW + 1));
        u.pol()
            .try_install(&u.hold_params(10), &rule, &u.account)
            .map(|_| ())
    });
    let bare = U::bare();
    bare.needs_the_account(|| {
        bare.pol()
            .try_install(&bare.guard_params(), &bare.guard_rule(), &bare.account)
            .map(|_| ())
    });
}

#[test]
fn stranger_cannot_uninstall() {
    let u = U::new();
    u.hold(1, 200);
    for rule in [u.hold_rule(1, Some(NOW + 100)), u.guard_rule()] {
        u.needs_the_account(|| u.pol().try_uninstall(&rule, &u.account).map(|_| ()));
    }
}

#[test]
fn stranger_cannot_enforce() {
    // The arguments claim the right signers: only the account's authorization makes them true.
    let u = U::new();
    u.hold(1, 200);
    u.needs_the_account(|| u.capture(1, 50));
    u.needs_the_account(|| u.exec_transfer(10));
}

// ------------------------------------------------------------------ release

#[test]
fn release_emits_event_and_frees() {
    let u = U::new();
    u.hold(1, 200);
    u.capture(1, 50).unwrap();
    u.pol().release(&u.account, &1);
    assert_eq!(
        u.events(),
        [HoldReleased {
            account: u.account.clone(),
            merchant: u.merchant.clone(),
            rule_id: 1,
            released: 150
        }
        .to_xdr(&u.e, &u.policy)]
    );
    assert_eq!(u.pol().held_total(&u.account), 0);
    assert_eq!(u.capture(1, 1).unwrap_err(), err(ArrhaError::HoldClosed));
}

#[test]
fn release_twice() {
    let u = U::new();
    u.hold(1, 200);
    u.pol().release(&u.account, &1);
    assert_eq!(
        u.pol().try_release(&u.account, &1).unwrap_err(),
        err(ArrhaError::HoldClosed)
    );
}

#[test]
fn release_unknown_hold() {
    let u = U::new();
    assert_eq!(
        u.pol().try_release(&u.account, &3).unwrap_err(),
        err(ArrhaError::NotInstalled)
    );
}

#[test]
fn release_needs_merchant_auth() {
    let u = U::new();
    u.hold(1, 200);
    u.e.set_auths(&[]);
    assert!(u.pol().try_release(&u.account, &1).is_err());
    u.e.mock_all_auths();
    u.pol().release(&u.account, &1);
    let auths = u.e.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, u.merchant);
}

// ------------------------------------------------------------------ guard: signers

#[test]
fn guard_requires_payer_signature() {
    let u = U::new();
    let ctx = u.transfer_ctx(&u.account, &u.merchant, 1);
    let none: Vec<Signer> = Vec::new(&u.e);
    assert_eq!(
        u.pol()
            .try_enforce(&ctx, &none, &u.guard_rule(), &u.account)
            .unwrap_err(),
        err(ArrhaError::Unauthorized)
    );
    // A rule with two signers needs both, as on a rule without policies.
    let mut rule = u.guard_rule();
    let second = Signer::Delegated(Address::generate(&u.e));
    rule.signers.push_back(second.clone());
    rule.signer_ids.push_back(11);
    let only_payer = vec![&u.e, Signer::Delegated(u.payer.clone())];
    assert_eq!(
        u.pol()
            .try_enforce(&ctx, &only_payer, &rule, &u.account)
            .unwrap_err(),
        err(ArrhaError::Unauthorized)
    );
    let both = vec![&u.e, Signer::Delegated(u.payer.clone()), second];
    u.pol().enforce(&ctx, &both, &rule, &u.account);
    // A rule left without signers would authorize anyone.
    let mut empty = u.guard_rule();
    empty.signers = Vec::new(&u.e);
    empty.signer_ids = Vec::new(&u.e);
    assert_eq!(
        u.pol()
            .try_enforce(&ctx, &none, &empty, &u.account)
            .unwrap_err(),
        err(ArrhaError::Unauthorized)
    );
}

// ------------------------------------------------------------------ guard: token calls

#[test]
fn guard_approve_always_forbidden() {
    let u = U::new();
    let e = &u.e;
    let args = vec![
        e,
        u.account.into_val(e),
        u.merchant.into_val(e),
        1i128.into_val(e),
        500u32.into_val(e),
    ];
    assert_eq!(
        u.guard(u.call(&u.token, "approve", args.clone()))
            .unwrap_err(),
        err(ArrhaError::Forbidden)
    );
    assert_eq!(
        u.execute(&u.token, "approve", args).unwrap_err(),
        err(ArrhaError::Forbidden)
    );
}

#[test]
fn guard_direct_transfer_free_when_nothing_held() {
    let u = U::new();
    u.guard(u.transfer_ctx(&u.account, &u.merchant, 1_000))
        .unwrap();
}

#[test]
fn guard_direct_transfer_blocked_while_held() {
    let u = U::new();
    u.hold(1, 200);
    assert_eq!(
        u.guard(u.transfer_ctx(&u.account, &u.merchant, 1))
            .unwrap_err(),
        err(ArrhaError::BlockedWhileHeld)
    );
    let e = &u.e;
    let burn = u.call(
        &u.token,
        "burn",
        vec![e, u.account.into_val(e), 1i128.into_val(e)],
    );
    assert_eq!(
        u.guard(burn).unwrap_err(),
        err(ArrhaError::BlockedWhileHeld)
    );
}

#[test]
fn guard_execute_transfer_against_free_balance() {
    let u = U::new();
    u.hold(1, 200);
    u.exec_transfer(800).unwrap();
    assert_eq!(
        u.exec_transfer(801).unwrap_err(),
        err(ArrhaError::BelowHeld)
    );
    assert_eq!(
        u.exec_transfer(-1).unwrap_err(),
        err(ArrhaError::InvalidAmount)
    );
}

#[test]
fn guard_execute_burn_against_free_balance() {
    let u = U::new();
    let e = &u.e;
    u.hold(1, 200);
    let burn = |a: i128| {
        u.execute(
            &u.token,
            "burn",
            vec![e, u.account.into_val(e), a.into_val(e)],
        )
    };
    burn(800).unwrap();
    assert_eq!(burn(801).unwrap_err(), err(ArrhaError::BelowHeld));
}

#[test]
fn guard_ignores_transfers_not_from_account() {
    let u = U::new();
    let e = &u.e;
    u.hold(1, 200);
    let other = Address::generate(e);
    // transfer_from with the account as spender moves someone else's balance.
    let args = vec![
        e,
        u.account.into_val(e),
        other.into_val(e),
        u.merchant.into_val(e),
        5i128.into_val(e),
    ];
    u.guard(u.call(&u.token, "transfer_from", args)).unwrap();
    u.guard(u.transfer_ctx(&other, &u.merchant, 5)).unwrap();
}

#[test]
fn guard_bad_execute_args() {
    let u = U::new();
    let e = &u.e;
    u.hold(1, 200);
    let short = vec![e, u.account.into_val(e)];
    assert_eq!(
        u.execute(&u.token, "transfer", short).unwrap_err(),
        err(ArrhaError::BadArgs)
    );
    assert_eq!(
        u.self_call("execute", vec![e, u.token.into_val(e)])
            .unwrap_err(),
        err(ArrhaError::BadArgs)
    );
}

// ------------------------------------------------------------------ guard: policy calls

#[test]
fn guard_direct_policy_call_forbidden() {
    let u = U::new();
    let e = &u.e;
    let ctx = u.call(&u.policy, "enforce", Vec::new(e));
    assert_eq!(u.guard(ctx).unwrap_err(), err(ArrhaError::Forbidden));
    let ctx = u.call(
        &u.policy,
        "release",
        vec![e, u.account.into_val(e), 1u32.into_val(e)],
    );
    assert_eq!(u.guard(ctx).unwrap_err(), err(ArrhaError::Forbidden));
}

#[test]
fn guard_execute_into_policy_forbidden() {
    let u = U::new();
    assert_eq!(
        u.execute(&u.policy, "enforce", Vec::new(&u.e)).unwrap_err(),
        err(ArrhaError::Forbidden)
    );
}

// ------------------------------------------------------------------ guard: account management

#[test]
fn guard_upgrade_forbidden() {
    let u = U::new();
    let e = &u.e;
    let args = vec![
        e,
        soroban_sdk::BytesN::from_array(e, &[7u8; 32]).into_val(e),
        u.payer.into_val(e),
    ];
    assert_eq!(
        u.self_call("upgrade", args).unwrap_err(),
        err(ArrhaError::Forbidden)
    );
}

fn add_rule_args(u: &U, policies: Map<Address, Val>) -> Vec<Val> {
    let e = &u.e;
    let signers: Vec<Signer> = vec![e, Signer::Delegated(u.payer.clone())];
    vec![
        e,
        ContextRuleType::Default.into_val(e),
        String::from_str(e, "x").into_val(e),
        None::<u32>.into_val(e),
        signers.into_val(e),
        policies.into_val(e),
    ]
}

#[test]
fn guard_add_rule_only_with_arrha_policy() {
    let u = U::new();
    let e = &u.e;
    let empty: Map<Address, Val> = Map::new(e);
    assert_eq!(
        u.self_call("add_context_rule", add_rule_args(&u, empty))
            .unwrap_err(),
        err(ArrhaError::Forbidden)
    );
    let other: Map<Address, Val> = Map::from_array(e, [(Address::generate(e), ().into_val(e))]);
    assert_eq!(
        u.self_call("add_context_rule", add_rule_args(&u, other))
            .unwrap_err(),
        err(ArrhaError::Forbidden)
    );
    let both: Map<Address, Val> = Map::from_array(
        e,
        [
            (u.policy.clone(), ().into_val(e)),
            (Address::generate(e), ().into_val(e)),
        ],
    );
    assert_eq!(
        u.self_call("add_context_rule", add_rule_args(&u, both))
            .unwrap_err(),
        err(ArrhaError::Forbidden)
    );
    let ours: Map<Address, Val> =
        Map::from_array(e, [(u.policy.clone(), u.hold_params(1).into_val(e))]);
    u.self_call("add_context_rule", add_rule_args(&u, ours))
        .unwrap();
}

fn rule_calls(u: &U, rule_id: u32) -> std::vec::Vec<(&'static str, Vec<Val>)> {
    let e = &u.e;
    let s = Signer::Delegated(Address::generate(e));
    let signers: Vec<Signer> = vec![e, s.clone()];
    std::vec![
        ("remove_context_rule", vec![e, rule_id.into_val(e)]),
        (
            "update_context_rule_valid_until",
            vec![e, rule_id.into_val(e), Some(NOW + 5).into_val(e)]
        ),
        (
            "remove_policy",
            vec![e, rule_id.into_val(e), 20u32.into_val(e)]
        ),
        (
            "add_policy",
            vec![
                e,
                rule_id.into_val(e),
                Address::generate(e).into_val(e),
                ().into_val(e)
            ]
        ),
        (
            "remove_signer",
            vec![e, rule_id.into_val(e), 10u32.into_val(e)]
        ),
        ("add_signer", vec![e, rule_id.into_val(e), s.into_val(e)]),
        (
            "batch_add_signer",
            vec![e, rule_id.into_val(e), signers.into_val(e)]
        ),
    ]
}

#[test]
fn guard_every_change_to_active_hold_rule_blocked() {
    let u = U::new();
    u.hold(1, 200);
    for (f, args) in rule_calls(&u, 1) {
        assert_eq!(
            u.self_call(f, args).unwrap_err(),
            err(ArrhaError::BlockedWhileHeld),
            "{f}"
        );
    }
    // Renaming cannot weaken a hold.
    let e = &u.e;
    u.self_call(
        "update_context_rule_name",
        vec![e, 1u32.into_val(e), String::from_str(e, "n").into_val(e)],
    )
    .unwrap();
}

#[test]
fn guard_closed_hold_rule_can_only_be_removed() {
    let u = U::new();
    u.hold(1, 200);
    u.e.ledger().set_sequence_number(NOW + 101);
    for (f, args) in rule_calls(&u, 1) {
        if f == "remove_context_rule" {
            u.self_call(f, args).unwrap();
        } else {
            assert_eq!(
                u.self_call(f, args).unwrap_err(),
                err(ArrhaError::Forbidden),
                "{f}"
            );
        }
    }
}

#[test]
fn guard_rule_is_permanent() {
    let u = U::new();
    let e = &u.e;
    // Nothing held, still forbidden.
    let remove_rule = vec![e, GUARD_RULE.into_val(e)];
    assert_eq!(
        u.self_call("remove_context_rule", remove_rule).unwrap_err(),
        err(ArrhaError::Forbidden)
    );
    // policy id 20 is the guard on the crafted rule.
    let remove_guard = vec![e, GUARD_RULE.into_val(e), 20u32.into_val(e)];
    assert_eq!(
        u.self_call("remove_policy", remove_guard).unwrap_err(),
        err(ArrhaError::Forbidden)
    );
    // The last signer cannot be removed.
    let remove_signer = vec![e, GUARD_RULE.into_val(e), 10u32.into_val(e)];
    assert_eq!(
        u.self_call("remove_signer", remove_signer).unwrap_err(),
        err(ArrhaError::Forbidden)
    );
}

#[test]
fn guard_rule_changes_while_held() {
    let u = U::new();
    let e = &u.e;
    u.hold(1, 200);
    let until = vec![e, GUARD_RULE.into_val(e), Some(NOW + 5).into_val(e)];
    assert_eq!(
        u.self_call("update_context_rule_valid_until", until.clone())
            .unwrap_err(),
        err(ArrhaError::Forbidden)
    );
    // Stricter changes stay allowed: more signers, more policies.
    let s = Signer::Delegated(Address::generate(e));
    u.self_call("add_signer", vec![e, GUARD_RULE.into_val(e), s.into_val(e)])
        .unwrap();
    u.self_call(
        "add_policy",
        vec![
            e,
            GUARD_RULE.into_val(e),
            Address::generate(e).into_val(e),
            ().into_val(e),
        ],
    )
    .unwrap();
    // Removing a policy that is not the guard is fine.
    let mut rule = u.guard_rule();
    rule.policies.push_back(Address::generate(e));
    rule.policy_ids.push_back(21);
    let signers = vec![e, Signer::Delegated(u.payer.clone())];
    let ctx = u.call(
        &u.account,
        "remove_policy",
        vec![e, GUARD_RULE.into_val(e), 21u32.into_val(e)],
    );
    u.pol().enforce(&ctx, &signers, &rule, &u.account);
    // Even with nothing held, the payer's rule can never get an expiry (audit 3, F9).
    u.pol().release(&u.account, &1);
    assert_eq!(
        u.self_call("update_context_rule_valid_until", until)
            .unwrap_err(),
        err(ArrhaError::Forbidden)
    );
}

#[test]
fn guard_unrelated_calls_pass() {
    let u = U::new();
    let e = &u.e;
    u.hold(1, 200);
    let other = Address::generate(e);
    u.guard(u.call(&other, "anything", Vec::new(e))).unwrap();
    u.execute(&other, "anything", Vec::new(e)).unwrap();
}

/// Every entry point of the kit account wasm (`contracts/fixtures`, pinned by hash), and
/// names it does not have. Only the ones listed as allowed pass on rule 0.
#[test]
fn guard_self_calls_are_an_allowlist() {
    let u = U::new();
    let e = &u.e;
    for f in [
        "upgrade",
        "auth_digest",
        "get_context_rule",
        "get_context_rules_count",
        "get_policy_id",
        "get_signer_id",
        "__check_auth",
        "__constructor",
        "migrate",
        "execute_batch",
        "batch_remove_signer",
        "Add_signer",
    ] {
        for args in [Vec::new(e), vec![e, GUARD_RULE.into_val(e)]] {
            assert_eq!(
                u.self_call(f, args).unwrap_err(),
                err(ArrhaError::Forbidden),
                "{f}"
            );
        }
    }
    let name = |id: u32| vec![e, id.into_val(e), String::from_str(e, "n").into_val(e)];
    u.self_call("update_context_rule_name", name(GUARD_RULE))
        .unwrap();
    // add_context_rule, execute and the rule changes: covered by the tests around this one.
}

/// A rule id with no hold record is refused, whatever the call: the same auth entry may be
/// about to create the rule (audit 4, F1).
#[test]
fn guard_refuses_changes_to_unknown_rules() {
    let u = U::new();
    let e = &u.e;
    u.hold(1, 200);
    for id in [2, 3, u32::MAX] {
        let mut calls = rule_calls(&u, id);
        calls.push((
            "update_context_rule_name",
            vec![e, id.into_val(e), String::from_str(e, "n").into_val(e)],
        ));
        for (f, args) in calls {
            assert_eq!(
                u.self_call(f, args).unwrap_err(),
                err(ArrhaError::Forbidden),
                "{f} on rule {id}"
            );
        }
    }
    // The same for a policy id that is not on the guard rule yet.
    let unknown_policy = vec![e, GUARD_RULE.into_val(e), 99u32.into_val(e)];
    assert_eq!(
        u.self_call("remove_policy", unknown_policy).unwrap_err(),
        err(ArrhaError::Forbidden)
    );
}

// ------------------------------------------------------------------ uninstall

#[test]
fn uninstall_hold_removes_record() {
    let u = U::new();
    u.hold(1, 200);
    u.hold(2, 100);
    u.pol()
        .uninstall(&u.hold_rule(1, Some(NOW + 100)), &u.account);
    assert_eq!(u.pol().get_hold(&u.account, &1), None);
    assert_eq!(u.pol().get_holds(&u.account).len(), 1);
    assert_eq!(u.pol().held_total(&u.account), 100);
}

#[test]
fn guard_install_only_on_rule_zero() {
    let u = U::bare();
    let mut rule = u.guard_rule();
    rule.id = 3;
    assert_eq!(
        u.pol()
            .try_install(&u.guard_params(), &rule, &u.account)
            .unwrap_err(),
        err(ArrhaError::InvalidInstall)
    );
}

#[test]
fn guard_counts_spends_approved_in_the_same_ledger() {
    // Two contexts of one auth entry are both checked before either runs, so the
    // second must see the first.
    let u = U::new();
    u.hold(1, 600);
    u.exec_transfer(400).unwrap();
    assert_eq!(u.exec_transfer(1).unwrap_err(), err(ArrhaError::BelowHeld));
    // In the next ledger the sum starts again from zero. (Within one ledger it also
    // counts spends that already ran: stricter than needed, never looser.)
    u.e.ledger().set_sequence_number(NOW + 1);
    u.exec_transfer(400).unwrap();
}

#[test]
fn guard_records_spends_even_with_nothing_held() {
    // A spend approved with nothing held still reduces what a hold in the same
    // ledger can reserve.
    let u = U::new();
    u.guard(u.transfer_ctx(&u.account, &u.merchant, 700))
        .unwrap();
    assert_eq!(
        u.try_install_hold(u.hold_params(301), u.hold_rule(1, Some(NOW + 1))),
        err(ArrhaError::InsufficientFunds)
    );
    u.hold(1, 300);
}

#[test]
fn guard_outflow_sum_overflow() {
    let u = U::new();
    u.guard(u.transfer_ctx(&u.account, &u.merchant, i128::MAX))
        .unwrap();
    assert_eq!(
        u.guard(u.transfer_ctx(&u.account, &u.merchant, 1))
            .unwrap_err(),
        err(ArrhaError::Overflow)
    );
}

#[test]
fn hold_install_overflow() {
    // held_total + amount does not fit in i128.
    let u = U::new();
    u.hold(1, 10);
    assert_eq!(
        u.try_install_hold(u.hold_params(i128::MAX), u.hold_rule(2, Some(NOW + 1))),
        err(ArrhaError::Overflow)
    );
}

#[test]
fn uninstall_guard_removes_record_and_emits_event() {
    let u = U::new();
    u.pol().uninstall(&u.guard_rule(), &u.account);
    assert_eq!(
        u.events(),
        [GuardRemoved {
            account: u.account.clone(),
            rule_id: GUARD_RULE
        }
        .to_xdr(&u.e, &u.policy)]
    );
    assert_eq!(u.pol().guarded_token(&u.account), None);
}

#[test]
fn every_error_variant_is_covered() {
    // Each variant is asserted with `err(..)` in the tests named next to it. Adding a
    // variant without extending this list (and a test) fails below on purpose.
    let all = [
        ArrhaError::NotInstalled,    // enforce_on_unknown_rule, release_unknown_hold
        ArrhaError::InvalidInstall,  // hold_install_wrong_context_type and others
        ArrhaError::GuardMissing,    // hold_install_without_guard
        ArrhaError::InvalidDuration, // hold_install_duration
        ArrhaError::InvalidAmount,   // hold_install_zero_or_negative_amount
        ArrhaError::WrongCall,       // capture_wrong_recipient, capture_wrong_token_or_fn
        ArrhaError::MerchantNotSigned, // capture_merchant_not_signed
        ArrhaError::OverCapture,     // capture_over_amount, capture_sum_of_partials
        ArrhaError::HoldClosed,      // capture_after_expiry, release_twice
        ArrhaError::BelowHeld,       // guard_execute_transfer_against_free_balance
        ArrhaError::BlockedWhileHeld, // guard_direct_transfer_blocked_while_held
        ArrhaError::Forbidden,       // guard_approve_always_forbidden, guard_rule_is_permanent
        ArrhaError::BadArgs,         // capture_malformed_args, guard_bad_execute_args
        ArrhaError::GuardExists,     // guard_install_twice_rejected
        ArrhaError::Unauthorized,    // guard_requires_payer_signature
        ArrhaError::InsufficientFunds, // hold_install_only_against_free_balance
        ArrhaError::TooManyHolds,    // hold_install_15th_rejected
        ArrhaError::Overflow,        // guard_outflow_sum_overflow, hold_install_overflow
    ];
    for (i, v) in all.iter().enumerate() {
        assert_eq!(
            *v as u32,
            small(i).saturating_add(1),
            "codes are contiguous and listed in order"
        );
    }
    let next = Error::from_contract_error(small(all.len()).saturating_add(1));
    assert!(
        ArrhaError::try_from(next).is_err(),
        "a variant is missing from this list"
    );
}

// ------------------------------------------------------------------ views and storage

#[test]
fn get_holds_and_held_total() {
    let u = U::new();
    assert_eq!(u.pol().held_total(&u.account), 0);
    assert_eq!(u.pol().get_holds(&u.account).len(), 0);
    u.hold(1, 100);
    u.hold(2, 200);
    u.pol().install(
        &u.hold_params(300),
        &u.hold_rule(3, Some(NOW + 10)),
        &u.account,
    );
    u.capture(2, 50).unwrap();
    assert_eq!(u.pol().held_total(&u.account), 100 + 150 + 300);
    u.pol().release(&u.account, &1);
    u.e.ledger().set_sequence_number(NOW + 11);
    // Released and expired holds stay listed but no longer count.
    let holds = u.pol().get_holds(&u.account);
    assert_eq!(holds.len(), 3);
    assert_eq!(holds.get(0).unwrap().status(&u.e), HoldStatus::Released);
    assert_eq!(holds.get(1).unwrap().status(&u.e), HoldStatus::Active);
    assert_eq!(holds.get(2).unwrap().status(&u.e), HoldStatus::Expired);
    assert_eq!(u.pol().held_total(&u.account), 150);
}

#[test]
fn ttl_extended_on_write_and_read() {
    let u = U::new();
    u.hold(1, 100);
    let ttl = |k: Key| {
        u.e.as_contract(&u.policy, || u.e.storage().persistent().get_ttl(&k))
    };
    let hold_key = || Key::Hold(u.account.clone(), 1);
    let ids_key = || Key::HoldIds(u.account.clone());
    let guard_key = || Key::Guard(u.account.clone());
    assert_eq!(ttl(hold_key()), EXTEND_TO);
    assert_eq!(ttl(ids_key()), EXTEND_TO);
    assert_eq!(ttl(guard_key()), EXTEND_TO);
    // A day and a bit later the entries are below the threshold; a read extends them.
    let later = NOW + (EXTEND_TO - EXTEND_THRESHOLD) + 1;
    u.e.ledger().set_sequence_number(later);
    assert!(ttl(hold_key()) < EXTEND_THRESHOLD);
    u.pol().held_total(&u.account);
    u.pol().guarded_token(&u.account);
    assert_eq!(ttl(hold_key()), EXTEND_TO);
    assert_eq!(ttl(ids_key()), EXTEND_TO);
    assert_eq!(ttl(guard_key()), EXTEND_TO);
    // EXTEND_THRESHOLD > MAX_HOLD_LEDGERS is a compile-time assertion in storage.rs.
}
