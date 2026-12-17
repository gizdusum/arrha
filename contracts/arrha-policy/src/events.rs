use soroban_sdk::{contractevent, Address};

/// A payer approved a hold (the hold rule was installed).
#[contractevent(topics = ["arrha", "hold_created"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct HoldCreated {
    #[topic]
    pub account: Address,
    #[topic]
    pub merchant: Address,
    pub rule_id: u32,
    pub token: Address,
    pub amount: i128,
    pub valid_until: u32,
}

/// A merchant captured part or all of a hold.
#[contractevent(topics = ["arrha", "hold_captured"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct HoldCaptured {
    #[topic]
    pub account: Address,
    #[topic]
    pub merchant: Address,
    pub rule_id: u32,
    pub amount: i128,
    pub captured_total: i128,
    pub remaining: i128,
}

/// A merchant released the rest of a hold.
#[contractevent(topics = ["arrha", "hold_released"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct HoldReleased {
    #[topic]
    pub account: Address,
    #[topic]
    pub merchant: Address,
    pub rule_id: u32,
    pub released: i128,
}

/// The guard was installed on the payer's default rule.
#[contractevent(topics = ["arrha", "guard_installed"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct GuardInstalled {
    #[topic]
    pub account: Address,
    pub rule_id: u32,
    pub token: Address,
}

/// The guard was removed (only possible while nothing is held).
#[contractevent(topics = ["arrha", "guard_removed"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct GuardRemoved {
    #[topic]
    pub account: Address,
    pub rule_id: u32,
}
