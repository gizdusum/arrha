use soroban_sdk::{contracttype, panic_with_error, Address, Env, Vec};

use crate::error::ArrhaError;

pub const DAY_IN_LEDGERS: u32 = 17_280;
/// Longest hold a payer can approve: 31 days (card networks allow ~30 days for lodging).
pub const MAX_HOLD_LEDGERS: u32 = 31 * DAY_IN_LEDGERS;
/// Hold entries must outlive the longest hold; guard entries live as long as the account.
pub const EXTEND_TO: u32 = MAX_HOLD_LEDGERS + 2 * DAY_IN_LEDGERS;
pub const EXTEND_THRESHOLD: u32 = EXTEND_TO - DAY_IN_LEDGERS;
/// Upper bound on stored holds per account (active or closed, until the payer removes
/// the rule). Keeps the guard's held-total loop inside the transaction budget.
pub const MAX_HOLDS_PER_ACCOUNT: u32 = 14;

/// Install parameters, passed by the account to `install`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum InstallParams {
    Hold(HoldParams),
    Guard(GuardParams),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct HoldParams {
    /// Token the hold is in (a Stellar Asset Contract, e.g. USDC).
    pub token: Address,
    /// The only address that can capture or release.
    pub merchant: Address,
    /// Amount approved by the payer, in the token's smallest unit.
    pub amount: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct GuardParams {
    pub token: Address,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum HoldStatus {
    Active,
    Captured,
    Released,
    Expired,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Hold {
    pub rule_id: u32,
    pub token: Address,
    pub merchant: Address,
    pub authorized: i128,
    pub captured: i128,
    pub valid_until: u32,
    pub released: bool,
}

impl Hold {
    pub fn status(&self, e: &Env) -> HoldStatus {
        if self.released {
            HoldStatus::Released
        } else if self.captured >= self.authorized {
            HoldStatus::Captured
        } else if self.valid_until < e.ledger().sequence() {
            HoldStatus::Expired
        } else {
            HoldStatus::Active
        }
    }

    pub fn remaining(&self) -> i128 {
        self.authorized - self.captured
    }
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Guard {
    pub token: Address,
    pub rule_id: u32,
}

#[contracttype]
pub(crate) enum Key {
    Hold(Address, u32),
    HoldIds(Address),
    Guard(Address),
}

pub fn get_hold(e: &Env, account: &Address, rule_id: u32) -> Option<Hold> {
    let key = Key::Hold(account.clone(), rule_id);
    let h = e.storage().persistent().get(&key);
    if h.is_some() {
        e.storage().persistent().extend_ttl(&key, EXTEND_THRESHOLD, EXTEND_TO);
    }
    h
}

pub fn set_hold(e: &Env, account: &Address, hold: &Hold) {
    let key = Key::Hold(account.clone(), hold.rule_id);
    e.storage().persistent().set(&key, hold);
    e.storage().persistent().extend_ttl(&key, EXTEND_THRESHOLD, EXTEND_TO);
}

pub fn remove_hold(e: &Env, account: &Address, rule_id: u32) {
    e.storage().persistent().remove(&Key::Hold(account.clone(), rule_id));
    let ids = hold_ids(e, account);
    let mut kept = Vec::new(e);
    for id in ids.iter() {
        if id != rule_id {
            kept.push_back(id);
        }
    }
    set_hold_ids(e, account, &kept);
}

pub fn hold_ids(e: &Env, account: &Address) -> Vec<u32> {
    let key = Key::HoldIds(account.clone());
    match e.storage().persistent().get(&key) {
        Some(ids) => {
            e.storage().persistent().extend_ttl(&key, EXTEND_THRESHOLD, EXTEND_TO);
            ids
        }
        None => Vec::new(e),
    }
}

fn set_hold_ids(e: &Env, account: &Address, ids: &Vec<u32>) {
    let key = Key::HoldIds(account.clone());
    if ids.is_empty() {
        e.storage().persistent().remove(&key);
    } else {
        e.storage().persistent().set(&key, ids);
        e.storage().persistent().extend_ttl(&key, EXTEND_THRESHOLD, EXTEND_TO);
    }
}

pub fn add_hold_id(e: &Env, account: &Address, rule_id: u32) {
    let mut ids = hold_ids(e, account);
    if ids.len() >= MAX_HOLDS_PER_ACCOUNT {
        panic_with_error!(e, ArrhaError::TooManyHolds);
    }
    ids.push_back(rule_id);
    set_hold_ids(e, account, &ids);
}

/// All holds of an account, in creation order. Bounded by `MAX_HOLDS_PER_ACCOUNT`.
pub fn holds(e: &Env, account: &Address) -> Vec<Hold> {
    let mut out = Vec::new(e);
    for id in hold_ids(e, account).iter() {
        if let Some(h) = get_hold(e, account, id) {
            out.push_back(h);
        }
    }
    out
}

/// Sum of the remaining amounts of all active holds.
pub fn held_total(e: &Env, account: &Address) -> i128 {
    let mut total = 0i128;
    for h in holds(e, account).iter() {
        if h.status(e) == HoldStatus::Active {
            total = total
                .checked_add(h.remaining())
                .unwrap_or_else(|| panic_with_error!(e, ArrhaError::InvalidAmount));
        }
    }
    total
}

pub fn get_guard(e: &Env, account: &Address) -> Option<Guard> {
    let key = Key::Guard(account.clone());
    let g = e.storage().persistent().get(&key);
    if g.is_some() {
        e.storage().persistent().extend_ttl(&key, EXTEND_THRESHOLD, EXTEND_TO);
    }
    g
}

pub fn set_guard(e: &Env, account: &Address, guard: &Guard) {
    let key = Key::Guard(account.clone());
    e.storage().persistent().set(&key, guard);
    e.storage().persistent().extend_ttl(&key, EXTEND_THRESHOLD, EXTEND_TO);
}

pub fn remove_guard(e: &Env, account: &Address) {
    e.storage().persistent().remove(&Key::Guard(account.clone()));
}
