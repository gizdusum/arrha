use soroban_sdk::contracterror;

/// Every way the factory refuses a call. Codes are stable.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum FactoryError {
    /// `deploy` was called with no signer: the wallet could never authorize anything.
    NoSigners = 1,
    /// The configuration is missing. Cannot happen: the constructor always sets it.
    NotConfigured = 2,
}
