use soroban_sdk::{contracttype, panic_with_error, Address, Env, Vec};

use crate::error::ArrhaError;

/// Rule id of the payer's default rule: the first rule the account constructor creates.
pub const GUARD_RULE_ID: u32 = 0;
/// Ledgers per day at the ~5 s target close time.
pub const DAY_IN_LEDGERS: u32 = 17_280;
/// Longest hold a payer can approve: 31 days (card networks allow ~30 days for lodging).
pub const MAX_HOLD_LEDGERS: u32 = 31 * DAY_IN_LEDGERS;
/// TTL every entry is extended to on read or write: longer than the longest hold, so a
/// hold entry cannot be archived while the hold can still be captured.
pub const EXTEND_TO: u32 = MAX_HOLD_LEDGERS + 2 * DAY_IN_LEDGERS;
/// Extend only when the remaining TTL falls below this, so most reads write nothing.
pub const EXTEND_THRESHOLD: u32 = EXTEND_TO - DAY_IN_LEDGERS;
const _: () = assert!(EXTEND_THRESHOLD > MAX_HOLD_LEDGERS);
/// Upper bound on stored holds per account (active or closed, until the payer removes
/// the rule). Keeps the guard's held-total loop inside the transaction budget.
pub const MAX_HOLDS_PER_ACCOUNT: u32 = 14;

/// Install parameters the account passes to `install`; the variant picks the role.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum InstallParams {
    /// Install a hold on a `CallContract(token)` rule signed only by the merchant.
    Hold(HoldParams),
    /// Install the guard on the payer's `Default` rule (once per account).
    Guard(GuardParams),
}

/// What the payer approves when creating a hold.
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

/// Guard configuration.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct GuardParams {
    /// The token whose held balance the guard protects; every hold must use it.
    pub token: Address,
}

/// Lifecycle state of a hold. Only `Active` holds count toward the held total.
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum HoldStatus {
    /// The merchant can still capture the remaining amount.
    Active,
    /// The full approved amount has been captured.
    Captured,
    /// The merchant voided the remaining amount.
    Released,
    /// The expiry ledger has passed; nothing more can be captured.
    Expired,
}

/// A hold as stored by the policy. Invariant: `0 <= captured <= authorized`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Hold {
    /// Id of the account's context rule that carries this hold.
    pub rule_id: u32,
    /// Token the hold is in.
    pub token: Address,
    /// The only address that can capture or release.
    pub merchant: Address,
    /// Amount the payer approved, in the token's smallest unit (> 0).
    pub authorized: i128,
    /// Sum of all captures so far; never exceeds `authorized`.
    pub captured: i128,
    /// Last ledger (inclusive) at which the merchant can capture.
    pub valid_until: u32,
    /// Set once the merchant voids the remaining amount.
    pub released: bool,
}

impl Hold {
    /// Current state at the env's ledger.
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

    /// Amount the merchant can still capture (0 once fully captured). Cannot underflow:
    /// `captured <= authorized` is kept by capture, and both are non-negative.
    pub fn remaining(&self) -> i128 {
        self.authorized.saturating_sub(self.captured)
    }
}

/// The guard as stored for an account.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Guard {
    /// Token the guard protects.
    pub token: Address,
    /// Id of the payer's `Default` rule the guard is installed on.
    pub rule_id: u32,
}

/// Storage keys. Every entry is per account, so one deployment serves all wallets.
#[contracttype]
pub(crate) enum Key {
    /// Persistent: one hold, by account and rule id.
    Hold(Address, u32),
    /// Persistent: rule ids of the account's stored holds, in creation order.
    HoldIds(Address),
    /// Persistent: the account's guard.
    Guard(Address),
    /// Temporary: outflows (spends and captures) approved in the current ledger.
    Outflow(Address),
    /// Temporary: the last ledger in which the guard approved a signer removal.
    SignerRemoval(Address),
}

/// Sum of the account's own outflows (`transfer` / `burn` from the account) approved
/// during one ledger: payer spends approved by the guard and merchant captures approved
/// through a hold rule.
///
/// `__check_auth` sees every context of an auth entry before any of them runs, so the
/// balance read for a spend does not yet reflect the other spends approved with it, and
/// a capture already lowers the held total before its transfer runs. The guard and
/// `install` therefore subtract this sum from the balance. It also counts
/// spends that already ran in an earlier transaction of the same ledger, which makes
/// the check stricter than needed (it may reject a spend that would fit) but never
/// looser.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub(crate) struct Outflow {
    /// Ledger sequence the sum belongs to; any other ledger means zero.
    pub ledger: u32,
    /// Sum of approved outflows in that ledger.
    pub amount: i128,
}

/// Reads a hold and extends its TTL.
pub fn get_hold(e: &Env, account: &Address, rule_id: u32) -> Option<Hold> {
    let key = Key::Hold(account.clone(), rule_id);
    let h = e.storage().persistent().get(&key);
    if h.is_some() {
        e.storage()
            .persistent()
            .extend_ttl(&key, EXTEND_THRESHOLD, EXTEND_TO);
    }
    h
}

/// Writes a hold and extends its TTL.
pub fn set_hold(e: &Env, account: &Address, hold: &Hold) {
    let key = Key::Hold(account.clone(), hold.rule_id);
    e.storage().persistent().set(&key, hold);
    e.storage()
        .persistent()
        .extend_ttl(&key, EXTEND_THRESHOLD, EXTEND_TO);
}

/// Deletes a hold and its id from the account's list.
pub fn remove_hold(e: &Env, account: &Address, rule_id: u32) {
    e.storage()
        .persistent()
        .remove(&Key::Hold(account.clone(), rule_id));
    let ids = hold_ids(e, account);
    let mut kept = Vec::new(e);
    for id in ids.iter() {
        if id != rule_id {
            kept.push_back(id);
        }
    }
    set_hold_ids(e, account, &kept);
}

/// Rule ids of the account's stored holds, in creation order; extends the list's TTL.
pub fn hold_ids(e: &Env, account: &Address) -> Vec<u32> {
    let key = Key::HoldIds(account.clone());
    match e.storage().persistent().get(&key) {
        Some(ids) => {
            e.storage()
                .persistent()
                .extend_ttl(&key, EXTEND_THRESHOLD, EXTEND_TO);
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
        e.storage()
            .persistent()
            .extend_ttl(&key, EXTEND_THRESHOLD, EXTEND_TO);
    }
}

/// Appends a hold id; fails with `TooManyHolds` past `MAX_HOLDS_PER_ACCOUNT`.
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
                .unwrap_or_else(|| panic_with_error!(e, ArrhaError::Overflow));
        }
    }
    total
}

/// Outflows the guard approved for the account in the current ledger (see [`Outflow`]).
pub fn pending_outflow(e: &Env, account: &Address) -> i128 {
    let o: Option<Outflow> = e.storage().temporary().get(&Key::Outflow(account.clone()));
    match o {
        Some(o) if o.ledger == e.ledger().sequence() => o.amount,
        _ => 0,
    }
}

/// Adds an approved outflow to the current ledger's sum. Temporary storage is enough:
/// only the current ledger's value is ever read, and the minimum TTL outlives it.
pub fn add_outflow(e: &Env, account: &Address, amount: i128) {
    let total = pending_outflow(e, account)
        .checked_add(amount)
        .unwrap_or_else(|| panic_with_error!(e, ArrhaError::Overflow));
    let o = Outflow {
        ledger: e.ledger().sequence(),
        amount: total,
    };
    e.storage()
        .temporary()
        .set(&Key::Outflow(account.clone()), &o);
}

/// Claims the account's one signer removal of this ledger; `false` if it is already used.
/// Temporary storage is enough, as for [`add_outflow`].
pub fn claim_signer_removal(e: &Env, account: &Address) -> bool {
    let key = Key::SignerRemoval(account.clone());
    let now = e.ledger().sequence();
    if e.storage().temporary().get(&key) == Some(now) {
        return false;
    }
    e.storage().temporary().set(&key, &now);
    true
}

/// Reads the account's guard and extends its TTL.
pub fn get_guard(e: &Env, account: &Address) -> Option<Guard> {
    let key = Key::Guard(account.clone());
    let g = e.storage().persistent().get(&key);
    if g.is_some() {
        e.storage()
            .persistent()
            .extend_ttl(&key, EXTEND_THRESHOLD, EXTEND_TO);
    }
    g
}

/// Writes the account's guard and extends its TTL.
pub fn set_guard(e: &Env, account: &Address, guard: &Guard) {
    let key = Key::Guard(account.clone());
    e.storage().persistent().set(&key, guard);
    e.storage()
        .persistent()
        .extend_ttl(&key, EXTEND_THRESHOLD, EXTEND_TO);
}

/// Deletes the account's guard record.
pub fn remove_guard(e: &Env, account: &Address) {
    e.storage()
        .persistent()
        .remove(&Key::Guard(account.clone()));
}
