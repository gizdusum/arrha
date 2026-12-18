/**
 * Typed failures of the chain layer. `code` is stable for callers and tests; `message` is for
 * people and keeps the network's own detail (the same-ledger retry rule reads it).
 */
export type ChainErrorCode =
  /** Not the network this app runs on. */
  | "NOT_TESTNET"
  /** A read-only simulation failed or returned nothing. */
  | "READ_FAILED"
  /** Simulating a call to sign failed. */
  | "SIMULATION_FAILED"
  /** The network asked for something other than the expected call or authorizations. */
  | "UNEXPECTED_SHAPE"
  /** An authorization entry is for another signer, or cannot be signed by this one. */
  | "WRONG_SIGNER"
  /** The transaction was included and failed. */
  | "TX_FAILED"
  /** The transaction was sent but not seen confirmed in time; it may still land. */
  | "NOT_CONFIRMED"
  /** No new ledger closed while waiting to retry. */
  | "NO_NEW_LEDGER"
  /** Testnet merchant setup (friendbot, trustline) failed. */
  | "SETUP_FAILED"
  /** A merchant USDC payment (settlement to Fystack) was refused or failed. */
  | "PAYMENT_FAILED";

export class ChainError extends Error {
  readonly code: ChainErrorCode;
  constructor(code: ChainErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "ChainError";
    this.code = code;
  }
}
