//! Factory tests against the real Smart Account Kit 0.11.1 account wasm and the real
//! Arrha policy (native). Holds through factory wallets are tested in
//! `arrha-policy/src/test/factory.rs` with that crate's auth harness.
extern crate std;

mod signers;

use soroban_sdk::{
    testutils::{storage::Persistent as _, Address as _, BytesN as _, Events as _},
    vec, Address, BytesN, Env, Event, IntoVal, Val, Vec,
};
use stellar_accounts::smart_account::Signer;

use crate::{
    storage::Key, AccountDeployed, ArrhaFactory, ArrhaFactoryClient, FactoryError, GuardParams,
    InstallParams,
};

mod kit {
    soroban_sdk::contractimport!(file = "../fixtures/sak-0.11.1-account.wasm");
}

struct F {
    e: Env,
    factory: Address,
    policy: Address,
    token: Address,
    kit_hash: BytesN<32>,
}

impl F {
    fn new() -> F {
        let e = Env::default();
        e.cost_estimate().budget().reset_unlimited();
        let kit_hash = e.deployer().upload_contract_wasm(kit::WASM);
        let policy = e.register(arrha_policy::ArrhaPolicy, ());
        let token = e
            .register_stellar_asset_contract_v2(Address::generate(&e))
            .address();
        let factory = e.register(
            ArrhaFactory,
            (kit_hash.clone(), policy.clone(), token.clone()),
        );
        F {
            e,
            factory,
            policy,
            token,
            kit_hash,
        }
    }

    fn client(&self) -> ArrhaFactoryClient<'_> {
        ArrhaFactoryClient::new(&self.e, &self.factory)
    }

    fn signers(&self) -> Vec<Signer> {
        vec![&self.e, Signer::Delegated(Address::generate(&self.e))]
    }

    fn salt(&self) -> BytesN<32> {
        BytesN::random(&self.e)
    }
}

#[test]
fn deploy_creates_a_guarded_kit_wallet_and_records_it() {
    let f = F::new();
    let signers = f.signers();
    let account = f.client().deploy(&f.salt(), &signers);

    assert!(f.client().is_arrha_account(&account));
    let acct = kit::Client::new(&f.e, &account);
    assert_eq!(acct.get_context_rules_count(), 1);
    let rule = acct.get_context_rule(&0);
    assert_eq!(rule.context_type, kit::ContextRuleType::Default);
    assert_eq!(rule.policies, vec![&f.e, f.policy.clone()]);
    assert_eq!(rule.signers.len(), 1);
    let guarded = arrha_policy::ArrhaPolicyClient::new(&f.e, &f.policy).guarded_token(&account);
    assert_eq!(guarded, Some(f.token.clone()));
}

#[test]
fn deploy_emits_account_deployed() {
    let f = F::new();
    let account = f.client().deploy(&f.salt(), &f.signers());
    let expected = AccountDeployed {
        account,
        signers: 1,
    };
    assert!(f
        .e
        .events()
        .all()
        .filter_by_contract(&f.factory)
        .events()
        .contains(&expected.to_xdr(&f.e, &f.factory)));
}

#[test]
fn other_addresses_are_not_arrha_accounts() {
    let f = F::new();
    f.client().deploy(&f.salt(), &f.signers());
    // A random address, the policy, and a kit account deployed directly with the guard.
    assert!(!f.client().is_arrha_account(&Address::generate(&f.e)));
    assert!(!f.client().is_arrha_account(&f.policy));
    let guard = InstallParams::Guard(GuardParams {
        token: f.token.clone(),
    });
    let policies: soroban_sdk::Map<Address, Val> =
        soroban_sdk::map![&f.e, (f.policy.clone(), guard.into_val(&f.e))];
    let direct = f.e.register(kit::WASM, (f.signers(), policies));
    assert!(!f.client().is_arrha_account(&direct));
}

#[test]
fn accounts_of_another_factory_are_not_vouched_for() {
    // An attacker's factory with its own policy: its wallets are not this factory's.
    let f = F::new();
    let rogue_policy = f.e.register(arrha_policy::ArrhaPolicy, ());
    let rogue = f.e.register(
        ArrhaFactory,
        (f.kit_hash.clone(), rogue_policy, f.token.clone()),
    );
    let account = ArrhaFactoryClient::new(&f.e, &rogue).deploy(&f.salt(), &f.signers());
    assert!(ArrhaFactoryClient::new(&f.e, &rogue).is_arrha_account(&account));
    assert!(!f.client().is_arrha_account(&account));
}

#[test]
fn deploy_with_wasm_that_is_not_uploaded_fails_and_records_nothing() {
    let f = F::new();
    let missing: BytesN<32> = BytesN::random(&f.e);
    let bad =
        f.e.register(ArrhaFactory, (missing, f.policy.clone(), f.token.clone()));
    let client = ArrhaFactoryClient::new(&f.e, &bad);
    let salt = f.salt();
    let signers = f.signers();
    assert!(client.try_deploy(&salt, &signers).is_err());
    assert!(!client.is_arrha_account(&client.account_address(&salt, &signers)));
}

#[test]
fn deploy_without_signers_is_refused() {
    let f = F::new();
    let r = f.client().try_deploy(&f.salt(), &Vec::new(&f.e));
    assert_eq!(r.err(), Some(Ok(FactoryError::NoSigners.into())));
}

#[test]
fn address_is_bound_to_salt_and_signers() {
    let f = F::new();
    let salt = f.salt();
    let signers = f.signers();
    let predicted = f.client().account_address(&salt, &signers);
    assert_ne!(predicted, f.client().account_address(&salt, &f.signers()));
    assert_ne!(predicted, f.client().account_address(&f.salt(), &signers));
    assert_eq!(f.client().deploy(&salt, &signers), predicted);
    // The same salt and signers cannot be deployed twice.
    assert!(f.client().try_deploy(&salt, &signers).is_err());
}

#[test]
fn config_is_pinned() {
    let f = F::new();
    let c = f.client().config();
    assert_eq!(c.account_wasm_hash, f.kit_hash);
    assert_eq!(c.policy, f.policy);
    assert_eq!(c.token, f.token);
}

#[test]
fn record_ttl_is_maxed_on_deploy_and_read() {
    let f = F::new();
    let account = f.client().deploy(&f.salt(), &f.signers());
    let key = Key::Account(account.clone());
    let max = f.e.storage().max_ttl();
    let ttl = || {
        f.e.as_contract(&f.factory, || f.e.storage().persistent().get_ttl(&key))
    };
    assert_eq!(ttl(), max);
    // Age the entry past the threshold, then a read extends it again.
    use soroban_sdk::testutils::Ledger as _;
    f.e.ledger()
        .with_mut(|l| l.sequence_number += crate::storage::DAY_IN_LEDGERS * 2);
    assert!(ttl() < max - crate::storage::DAY_IN_LEDGERS);
    assert!(f.client().is_arrha_account(&account));
    assert_eq!(ttl(), max);
}

#[test]
fn guard_params_match_policy_encoding() {
    let f = F::new();
    let ours: Val = InstallParams::Guard(GuardParams {
        token: f.token.clone(),
    })
    .into_val(&f.e);
    let theirs: Val = arrha_policy::InstallParams::Guard(arrha_policy::GuardParams {
        token: f.token.clone(),
    })
    .into_val(&f.e);
    use soroban_sdk::xdr::ToXdr;
    assert_eq!(
        soroban_sdk::Vec::<Val>::from_array(&f.e, [ours]).to_xdr(&f.e),
        soroban_sdk::Vec::<Val>::from_array(&f.e, [theirs]).to_xdr(&f.e)
    );
}

#[test]
fn missing_config_is_a_named_error() {
    let f = F::new();
    f.e.as_contract(&f.factory, || f.e.storage().instance().remove(&Key::Config));
    assert_eq!(
        f.client().try_config().err(),
        Some(Ok(FactoryError::NotConfigured.into()))
    );
}
