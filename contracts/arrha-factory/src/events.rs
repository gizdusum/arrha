//! Events a wallet indexer can follow. Topics start with `"arrha"`.
use soroban_sdk::{contractevent, Address};

/// The factory deployed a guarded Arrha wallet.
#[contractevent(topics = ["arrha", "account_deployed"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AccountDeployed {
    /// The new smart account.
    #[topic]
    pub account: Address,
    /// Number of signers on its rule 0.
    pub signers: u32,
}
