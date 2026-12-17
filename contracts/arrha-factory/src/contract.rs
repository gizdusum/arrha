use soroban_sdk::{
    contract, contractimpl, map, panic_with_error, xdr::ToXdr, Address, BytesN, ContractExecutable,
    Env, IntoVal, Map, Val, Vec,
};
use stellar_accounts::smart_account::Signer;

use crate::{
    error::FactoryError,
    events::AccountDeployed,
    storage::{self, Config, GuardParams, InstallParams},
};

/// Deploys guarded Arrha wallets and answers whether it deployed a given account.
#[contract]
pub struct ArrhaFactory;

#[contractimpl]
impl ArrhaFactory {
    /// Pins the account wasm, the Arrha policy and the guarded token for every wallet
    /// this factory will deploy. They cannot be changed later.
    pub fn __constructor(e: &Env, account_wasm_hash: BytesN<32>, policy: Address, token: Address) {
        storage::set_config(
            e,
            &Config {
                account_wasm_hash,
                policy,
                token,
            },
        );
    }

    /// Deploys a wallet with `signers` on rule 0 and the Arrha guard as its only policy,
    /// records it, and returns its address. Anyone may call it: the wallet belongs to its
    /// signers. The address depends on `salt` and `signers` (see [`Self::account_address`]).
    pub fn deploy(e: &Env, salt: BytesN<32>, signers: Vec<Signer>) -> Address {
        if signers.is_empty() {
            panic_with_error!(e, FactoryError::NoSigners);
        }
        let c = Self::config(e);
        let guard = InstallParams::Guard(GuardParams { token: c.token });
        let policies: Map<Address, Val> = map![e, (c.policy, guard.into_val(e))];
        let account = e
            .deployer()
            .with_current_contract(derived_salt(e, &salt, &signers))
            .deploy_contract(
                ContractExecutable::Wasm(c.account_wasm_hash),
                (signers.clone(), policies),
            );
        storage::record_account(e, &account);
        AccountDeployed {
            account: account.clone(),
            signers: signers.len(),
        }
        .publish(e);
        account
    }

    /// Whether this factory deployed `account`. `false` for any other address.
    pub fn is_arrha_account(e: &Env, account: Address) -> bool {
        storage::is_recorded(e, &account)
    }

    /// The address [`Self::deploy`] gives a wallet for `salt` and `signers`, deployed or not.
    pub fn account_address(e: &Env, salt: BytesN<32>, signers: Vec<Signer>) -> Address {
        e.deployer()
            .with_current_contract(derived_salt(e, &salt, &signers))
            .deployed_address()
    }

    /// The pinned account wasm hash, policy and token.
    pub fn config(e: &Env) -> Config {
        // Set by the constructor, which always runs before any other call.
        storage::config(e).unwrap_or_else(|| panic_with_error!(e, FactoryError::NotConfigured))
    }
}

/// `sha256(xdr(salt) || xdr(signers))`: binds the address to the signers.
fn derived_salt(e: &Env, salt: &BytesN<32>, signers: &Vec<Signer>) -> BytesN<32> {
    let mut bytes = salt.clone().to_xdr(e);
    bytes.append(&signers.clone().to_xdr(e));
    e.crypto().sha256(&bytes).into()
}
