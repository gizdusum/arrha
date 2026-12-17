/**
 * The one interface the web app uses for every hold operation.
 *
 * The app must not care which on-chain design wins the spike (smart-account
 * policies or escrow contract). Each design ships as one `HoldBackend`
 * implementation; pages only ever talk to this interface.
 *
 * Boundary rule: anything that crosses into or out of a backend as Stellar
 * XDR is a base64 string, never an SDK object. stellar-sdk can be loaded twice
 * in a Next.js bundle, which breaks `instanceof` checks on XDR classes.
 */

/** USDC amounts in the token's smallest unit (USDC SAC: 7 decimals). */
export type Amount = bigint;

export type HoldStatus =
  /** Merchant asked for a hold; payer has not answered. */
  | "requested"
  /** Payer refused the request. Nothing was ever locked. */
  | "declined"
  /** Payer signed; funds are held for the merchant until expiry. */
  | "active"
  /** Merchant captured; any remainder went back to the payer. */
  | "captured"
  /** Merchant released the whole hold without capturing. */
  | "released"
  /** Expiry passed; nothing more can be captured. */
  | "expired";

export interface HoldRecord {
  id: string;
  /** Merchant settlement address (G... or C...). */
  merchant: string;
  /** Display name shown to the payer, e.g. "Hotel Galata, front desk". */
  merchantName: string;
  /** Free-text merchant reference (booking number, room). */
  reference: string;
  /** Payer smart account (C...). Unknown until the payer answers. */
  payer: string | null;
  /** Amount the merchant asked for and the payer approved. Hard ceiling. */
  authorized: Amount;
  /** Sum of captures so far. Never exceeds `authorized`. */
  captured: Amount;
  /** After this moment no capture is possible. */
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  status: HoldStatus;
  /** Chronological log, for history views. */
  events: HoldEvent[];
}

export type HoldEventKind = "requested" | "approved" | "declined" | "captured" | "released" | "expired";

export interface HoldEvent {
  kind: HoldEventKind;
  at: string;
  /** Amount moved or affected by this event, if any. */
  amount?: Amount;
  /** Testnet transaction hash, once a real backend submits one. */
  txHash?: string;
}

export interface Balances {
  /** Everything in the payer's account. */
  total: Amount;
  /** Reserved for active holds (authorized - captured). */
  held: Amount;
  /** total - held: what the payer can spend freely. */
  available: Amount;
}

/**
 * The payer's signing capability, handed to the backend by the wallet.
 * XDR crosses this boundary as base64 only.
 */
export interface PayerSigner {
  /** Payer smart account (C...). */
  address: string;
  /**
   * Sign one Soroban authorization entry.
   * @param authEntryB64 base64 `SorobanAuthorizationEntry` (may carry V2 address credentials)
   * @returns base64 signed `SorobanAuthorizationEntry`
   */
  signAuthEntry(authEntryB64: string): Promise<string>;
}

export interface CreateHoldRequestInput {
  merchant: string;
  merchantName: string;
  reference: string;
  amount: Amount;
  expiresAt: Date;
}

export interface CaptureInput {
  holdId: string;
  amount: Amount;
  /**
   * true (default): close the hold and return the remainder to the payer,
   * like a hotel checkout. false: keep the rest held for later captures.
   */
  final?: boolean;
}

export interface ListHoldsFilter {
  payer?: string;
  merchant?: string;
  status?: HoldStatus[];
}

export type BackendKind = "mock" | "smart-account" | "escrow";

export interface HoldBackend {
  readonly kind: BackendKind;
  /** true when nothing touches the chain. The UI shows a "Mock" badge. */
  readonly isMock: boolean;

  createHoldRequest(input: CreateHoldRequestInput): Promise<HoldRecord>;
  getHold(holdId: string): Promise<HoldRecord | null>;
  /** Payer approves with their own signature. Fails if available balance is too low. */
  approveHold(holdId: string, signer: PayerSigner): Promise<HoldRecord>;
  declineHold(holdId: string, payer: string): Promise<HoldRecord>;
  /** Merchant takes up to the remaining authorized amount, before expiry only. */
  capture(input: CaptureInput): Promise<HoldRecord>;
  /** Merchant gives the whole remaining hold back to the payer. */
  release(holdId: string): Promise<HoldRecord>;
  listHolds(filter?: ListHoldsFilter): Promise<HoldRecord[]>;
  getBalances(account: string): Promise<Balances>;
  /** Notifies when any hold changes (other tab, other persona). Returns unsubscribe. */
  subscribe(listener: () => void): () => void;
}

export type HoldErrorCode =
  | "NOT_FOUND"
  | "BAD_STATE"
  | "EXPIRED"
  | "OVER_CAPTURE"
  | "INSUFFICIENT_FUNDS"
  | "INVALID_AMOUNT"
  | "WRONG_PAYER";

export class HoldError extends Error {
  readonly code: HoldErrorCode;
  constructor(code: HoldErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = "HoldError";
  }
}
