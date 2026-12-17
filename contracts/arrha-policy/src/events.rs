//! Events a wallet or merchant can index to follow every hold without reading storage.
//! Topics start with `"arrha"`, then the event name, then the indexed addresses.
use soroban_sdk::{contractevent, Address};

/// A payer approved a hold: the hold rule was added to the account.
#[contractevent(topics = ["arrha", "hold_created"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct HoldCreated {
    /// The payer's smart account.
    #[topic]
    pub account: Address,
    /// The only address that can capture or release this hold.
    #[topic]
    pub merchant: Address,
    /// Context rule id of the hold.
    pub rule_id: u32,
    /// Token the hold is in.
    pub token: Address,
    /// Amount the payer approved, in the token's smallest unit.
    pub amount: i128,
    /// Last ledger (inclusive) at which the merchant can capture.
    pub valid_until: u32,
}

/// A merchant captured part or all of a hold.
#[contractevent(topics = ["arrha", "hold_captured"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct HoldCaptured {
    /// The payer's smart account.
    #[topic]
    pub account: Address,
    /// The merchant that captured.
    #[topic]
    pub merchant: Address,
    /// Context rule id of the hold.
    pub rule_id: u32,
    /// Amount captured by this call.
    pub amount: i128,
    /// Sum of all captures of this hold so far.
    pub captured_total: i128,
    /// Amount the merchant can still capture.
    pub remaining: i128,
}

/// A merchant voided the rest of a hold; it is free for the payer again.
#[contractevent(topics = ["arrha", "hold_released"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct HoldReleased {
    /// The payer's smart account.
    #[topic]
    pub account: Address,
    /// The merchant that released.
    #[topic]
    pub merchant: Address,
    /// Context rule id of the hold.
    pub rule_id: u32,
    /// Amount voided and returned to the payer's free balance.
    pub released: i128,
}

/// The guard was installed on the payer's default rule.
#[contractevent(topics = ["arrha", "guard_installed"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct GuardInstalled {
    /// The payer's smart account.
    #[topic]
    pub account: Address,
    /// Context rule id of the payer's default rule.
    pub rule_id: u32,
    /// Token the guard protects.
    pub token: Address,
}

/// The guard record was deleted because the account uninstalled the policy from the
/// guard rule. The guard itself rejects that removal, so this only fires if the account
/// bypasses its own policies.
#[contractevent(topics = ["arrha", "guard_removed"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct GuardRemoved {
    /// The payer's smart account.
    #[topic]
    pub account: Address,
    /// Context rule id the guard was on.
    pub rule_id: u32,
}
