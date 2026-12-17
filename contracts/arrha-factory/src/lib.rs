//! # Arrha factory
//!
//! Deploys Arrha wallets and vouches for them. Every wallet it deploys runs the pinned
//! Smart Account Kit account wasm, and its constructor installs exactly one policy: the
//! Arrha guard for the pinned token, on rule 0. The wasm hash, policy and token are set
//! once at factory construction and cannot change.
//!
//! Why it exists: the Arrha policy cannot read the account's rules (contract re-entry),
//! so a guard added to an existing account would not know about unguarded rules or
//! token allowances created before it. Such an account can pass every per-hold check and
//! still drain held funds. Only an account created with the guard in its constructor is
//! safe, and only the deployer can know that. [`ArrhaFactory::is_arrha_account`] is that
//! record; a merchant checks it before trusting a hold (`packages/sdk`, `verifyHold`).
//!
//! The account address is derived from the caller's salt **and** the signers, so nobody
//! can take a wallet's address first with other signers.
#![no_std]

mod contract;
mod error;
mod events;
mod storage;

pub use contract::{ArrhaFactory, ArrhaFactoryClient};
pub use error::FactoryError;
pub use events::AccountDeployed;
pub use storage::{Config, GuardParams, InstallParams};

#[cfg(test)]
mod test;
