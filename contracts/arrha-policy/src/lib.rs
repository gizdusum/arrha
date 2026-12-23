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
//!   new rules, removal of the guard, changes to a rule that is not stored yet, account
//!   upgrades, any account function it does not know and direct calls to this policy. New holds may only reserve the free (unheld) balance.
//!
//! The balance check holds per transaction, not just per call: `__check_auth` sees
//! every context of an auth entry before any of them runs, so the guard keeps a
//! per-ledger sum of the outflows it approved and subtracts it (see
//! `storage::Outflow`). Within one ledger this can reject a spend that would fit; it
//! never lets one through that would not.
//!
//! ## What the stored state proves
//!
//! `install` cannot read the account's rules (that would be contract re-entry), so it
//! trusts the rule the account passes in. Any contract that authorizes itself can
//! therefore create hold records here. **`get_hold`, `held_total` and the events are
//! not proof of a hold on their own.** A merchant must also check the account
//! on chain: its wasm is the Smart Account Kit account wasm, rule 0 is `Default` with
//! this policy, and the hold's rule is `CallContract(token)` with only
//! `Delegated(merchant)` as signer, only this policy and the same `valid_until`. The
//! full checklist is in `docs/threat-model.md`.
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
