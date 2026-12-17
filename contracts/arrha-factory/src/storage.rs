//! Factory configuration and the record of deployed wallets.
use soroban_sdk::{contracttype, Address, BytesN, Env};

/// What every wallet of this factory is: fixed at construction.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    /// Wasm hash of the Smart Account Kit account every wallet runs.
    pub account_wasm_hash: BytesN<32>,
    /// The Arrha policy installed as the guard on rule 0.
    pub policy: Address,
    /// The token the guard protects.
    pub token: Address,
}

/// `InstallParams` of `arrha-policy`, guard variant only. Same name and shape, so the
/// encoding is identical (pinned by the test `guard_params_match_policy_encoding`).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum InstallParams {
    /// Install the guard on the payer's `Default` rule.
    Guard(GuardParams),
}

/// `GuardParams` of `arrha-policy`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct GuardParams {
    /// The token whose held balance the guard protects.
    pub token: Address,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub(crate) enum Key {
    /// [`Config`], in instance storage.
    Config,
    /// Present (value `true`) for every wallet this factory deployed. Persistent.
    Account(Address),
}

/// Ledgers in one day at a 5-second close time.
pub const DAY_IN_LEDGERS: u32 = 17_280;
/// Extend an entry once less than this is left, so it is touched at most daily.
const THRESHOLD_MARGIN: u32 = DAY_IN_LEDGERS;

/// Extends an entry to the network's maximum TTL once it is a day below it.
fn extend_max<F: FnOnce(u32, u32)>(e: &Env, extend: F) {
    let max = e.storage().max_ttl();
    extend(max.saturating_sub(THRESHOLD_MARGIN), max);
}

/// Stores the configuration (constructor only).
pub fn set_config(e: &Env, c: &Config) {
    e.storage().instance().set(&Key::Config, c);
    extend_instance(e);
}

/// The configuration. Always present after construction.
pub fn config(e: &Env) -> Option<Config> {
    extend_instance(e);
    e.storage().instance().get(&Key::Config)
}

fn extend_instance(e: &Env) {
    extend_max(e, |t, to| e.storage().instance().extend_ttl(t, to));
}

/// Records a wallet the factory deployed and gives the record the maximum TTL.
pub fn record_account(e: &Env, account: &Address) {
    let key = Key::Account(account.clone());
    e.storage().persistent().set(&key, &true);
    extend_max(e, |t, to| e.storage().persistent().extend_ttl(&key, t, to));
}

/// Whether the factory deployed `account`; extends the record's TTL when it exists.
/// A missing entry is `false`. An archived entry is restored by the host when a
/// transaction touches it; a read-only simulation of an archived entry fails, which
/// callers must treat as "not verified".
pub fn is_recorded(e: &Env, account: &Address) -> bool {
    let key = Key::Account(account.clone());
    if !e.storage().persistent().has(&key) {
        return false;
    }
    extend_max(e, |t, to| e.storage().persistent().extend_ttl(&key, t, to));
    true
}
