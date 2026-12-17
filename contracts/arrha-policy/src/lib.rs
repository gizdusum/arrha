//! # Arrha policy
//!
//! Card-style holds (authorize → capture → release/expiry) for a token on Stellar,
//! enforced inside the payer's own OpenZeppelin smart account. Funds never leave the
//! payer's account until a merchant captures them.
//!
//! One contract, two roles, chosen by the context rule it is installed on:
//!
//! - **Hold** (on a `CallContract(token)` rule whose only signer is the merchant):
//!   lets the merchant call `token.transfer(account, merchant, amount)` until the
//!   rule's `valid_until`, for at most the held amount in total. Partial captures are
//!   allowed. The merchant voids the rest with [`ArrhaPolicy::release`].
//! - **Guard** (on the payer's `Default` rule): requires every signer of that rule
//!   (the OZ account leaves signer checks on rules with policies to the policies).
//!   While any hold is active, rejects payer actions that would break it (spending
//!   below the held total, changing hold rules). Always rejects `approve`, unguarded
//!   new rules, removal of the guard, account upgrades and direct calls to this
//!   policy. New holds may only reserve the free (unheld) balance.
//!
//! See `docs/spike-results.md` for why the design looks like this, and
//! `docs/threat-model.md` for the attack cases the tests cover.
#![no_std]

mod contract;
mod error;
mod events;
mod guard;
mod hold;
mod storage;

pub use contract::{ArrhaPolicy, ArrhaPolicyClient};
pub use error::ArrhaError;
pub use events::*;
pub use storage::{GuardParams, Hold, HoldParams, HoldStatus, InstallParams, MAX_HOLD_LEDGERS};

#[cfg(test)]
mod test;
