use soroban_sdk::contracterror;

/// Every way the policy rejects a call. Codes are stable: clients match on them.
/// Inside `__check_auth` the host reports them as `Error(Auth, InvalidAction)`; the code
/// is in the diagnostic events.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum ArrhaError {
    /// No hold or guard is installed for this account and rule.
    NotInstalled = 1,
    /// Install parameters do not match the context rule they are installed on.
    InvalidInstall = 2,
    /// A hold needs the guard on the payer's default rule first.
    GuardMissing = 3,
    /// Hold duration is missing, in the past, or longer than `MAX_HOLD_LEDGERS`.
    InvalidDuration = 4,
    /// Amount must be greater than zero.
    InvalidAmount = 5,
    /// The call is not `token.transfer(account, merchant, amount)`.
    WrongCall = 6,
    /// The merchant did not sign.
    MerchantNotSigned = 7,
    /// Capture would exceed the held amount.
    OverCapture = 8,
    /// The hold is released, fully captured or expired.
    HoldClosed = 9,
    /// The payer's outflow would leave less than the held total.
    BelowHeld = 10,
    /// The action is blocked while a hold is active.
    BlockedWhileHeld = 11,
    /// The action is never allowed on an Arrha-guarded account.
    Forbidden = 12,
    /// Arguments could not be decoded.
    BadArgs = 13,
    /// The guard is already installed on another rule.
    GuardExists = 14,
    /// Not every signer of the payer's rule authenticated.
    Unauthorized = 15,
    /// The account's free (unheld) balance is smaller than the new hold.
    InsufficientFunds = 16,
    /// The account already has `MAX_HOLDS_PER_ACCOUNT` holds stored.
    TooManyHolds = 17,
    /// An amount sum does not fit in `i128`.
    Overflow = 18,
}
