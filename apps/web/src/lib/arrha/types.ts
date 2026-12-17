/**
 * The one interface the web app uses for every hold operation.
 *
 * Design (spike GO, docs/spike-results.md): the payer keeps funds in their own
 * OpenZeppelin passkey smart account. One Arrha policy contract plays two roles:
 * - hold: installed on a context rule `CallContract(token)` with the merchant as
 *   `Delegated` signer. It limits recipient, amount, total of partial captures
 *   and expiry (`valid_until`).
 * - guard: installed on the account's default rule at creation. It keeps
 *   `balance >= held_total`, blocks removing active holds, blocks `approve`,
 *   and forces payer spends through `account.execute` while holds exist.
 *
 * Pages only talk to `HoldBackend`. Today it is `MockHoldBackend`; the real
 * implementation maps each method to the calls documented below.
 *
 * Boundary rule: Stellar XDR crosses module boundaries as base64 strings only,
 * never as SDK objects. stellar-sdk can be loaded twice in a Next.js bundle,
 * which breaks `instanceof` checks on XDR classes.
 */

/** USDC amounts in the token's smallest unit (USDC SAC: 7 decimals). */
export type Amount = bigint;

export type HoldStatus =
  /** Merchant asked for a hold; payer has not answered. Off-chain only. */
  | "requested"
  /** Payer refused the request. Nothing was installed. */
  | "declined"
  /** Merchant withdrew the request before the payer answered. Off-chain only. */
  | "cancelled"
  /** Hold rule installed on the payer's account; funds are reserved. */
  | "active"
  /** Merchant captured; any remainder went back to the payer. */
  | "captured"
  /** Merchant released the remaining hold (`policy.release`). */
  | "released"
  /** `valid_until` passed; the rule can no longer authorize captures. */
  | "expired";

export interface HoldRecord {
  id: string;
  /** Merchant settlement address (G... or C...). Becomes the rule's `Delegated` signer. */
  merchant: string;
  /** Display name shown to the payer, e.g. "Hotel Galata, front desk". */
  merchantName: string;
  /** Free-text merchant reference (booking number, room). */
  reference: string;
  /** Token contract the hold applies to (USDC SAC). */
  token: string;
  /** Payer smart account (C...). Unknown until the payer answers. */
  payer: string | null;
  /**
   * Context rule id on the payer's account that carries this hold.
   * Set on approval; the merchant passes it as `contextRuleIds` when capturing.
   */
  ruleId: number | null;
  /** Amount the merchant asked for and the payer approved. Hard ceiling. */
  authorized: Amount;
  /** Sum of captures so far. Never exceeds `authorized`. */
  captured: Amount;
  /** After this moment no capture is possible. */
  expiresAt: string;
  /** The rule's `valid_until` ledger, once installed. null in the mock. */
  validUntilLedger: number | null;
  createdAt: string;
  updatedAt: string;
  status: HoldStatus;
  /**
   * Merchant-side proof that the hold is real (docs/threat-model.md, four checks). The
   * merchant console shows a hold as valid, and allows capture, only when "verified".
   */
  verification: HoldVerification;
  /** Chronological log, for history views. */
  events: HoldEvent[];
}

export type HoldVerification =
  /** All four on-chain checks passed at `at`. */
  | { state: "verified"; at: string }
  /** A check failed; `reason` is for people. Never capture against it. */
  | { state: "failed"; reason: string }
  /** Not checked: not an active on-chain hold, or the mock backend (nothing on chain). */
  | { state: "unchecked" };

export type HoldEventKind =
  "requested" | "approved" | "declined" | "cancelled" | "captured" | "released" | "expired";

export interface HoldEvent {
  kind: HoldEventKind;
  at: string;
  /** Amount moved or affected by this event, if any. */
  amount?: Amount;
  /** Testnet transaction hash, once a real backend submits one. */
  txHash?: string;
}

export interface Balances {
  /** `token.balance(account)`. */
  total: Amount;
  /** `policy.held_total(account)`: sum of active holds (authorized - captured). */
  held: Amount;
  /** total - held: what the payer can spend through `execute`. */
  available: Amount;
}

/** Parameters of the hold rule the payer installs when approving. */
export interface HoldRuleParams {
  /** Context: `CallContract(token)`. */
  token: string;
  /** Sole signer: `Delegated(merchant)`. */
  merchant: string;
  /** Policy install params: `Hold { amount, merchant, token }`. */
  amount: Amount;
  /** Rule `valid_until` ledger. */
  validUntilLedger: number;
  /** Rule name, e.g. "arrha:<holdId>". */
  name: string;
}

export interface TxResult {
  txHash: string;
}

/**
 * The payer's wallet, handed to the backend by the guest wallet page.
 * Every method is signed by the payer's passkey. Only plain values cross
 * this boundary (strings, bigint, numbers, base64 XDR).
 *
 * There is deliberately no `approve`: the guard always rejects token
 * allowances on Arrha wallets.
 */
export interface PayerSigner {
  /** Payer smart account (C...). */
  address: string;
  /**
   * Install a hold:
   * `kit.rules.add(CallContract(token), name, [Delegated(merchant)],
   *   {policy: Hold{amount, merchant, token}}, valid_until)`.
   */
  addHoldRule(params: HoldRuleParams): Promise<TxResult & { ruleId: number }>;
  /**
   * Payer spend. Always `kit.execute(token, "transfer", [account, to, amount])`,
   * never a direct `token.transfer`: while holds exist the guard rejects direct
   * outflows (it cannot read the balance while the token is on the call stack).
   */
  executeTransfer(token: string, to: string, amount: Amount): Promise<TxResult>;
  /**
   * Sign one Soroban authorization entry.
   * @param authEntryB64 base64 `SorobanAuthorizationEntry` (may carry V2 address credentials)
   * @returns base64 signed `SorobanAuthorizationEntry`
   */
  signAuthEntry(authEntryB64: string): Promise<string>;
}

/**
 * The merchant's signing capability (a `Delegated` G-address signer on the hold
 * rule). Signs the merchant's own auth entry for a capture or release.
 */
export interface MerchantSigner {
  address: string;
  signAuthEntry(authEntryB64: string): Promise<string>;
}

export interface CreateHoldRequestInput {
  merchant: string;
  merchantName: string;
  reference: string;
  token: string;
  amount: Amount;
  expiresAt: Date;
}

export interface CaptureInput {
  holdId: string;
  amount: Amount;
  /**
   * true (default): after capturing, release the remainder (`policy.release`),
   * like a hotel checkout. false: keep the rest held for later captures.
   */
  final?: boolean;
}

export interface ListHoldsFilter {
  payer?: string;
  merchant?: string;
  status?: HoldStatus[];
}

export type BackendKind = "mock" | "smart-account";

export interface HoldBackend {
  readonly kind: BackendKind;
  /** true when nothing touches the chain. The UI shows a "Mock" badge. */
  readonly isMock: boolean;

  /** Off-chain: store the request so the payer can open it from a link. */
  createHoldRequest(input: CreateHoldRequestInput): Promise<HoldRecord>;
  /** Query string (without "?") of the link the payer opens for a request. */
  shareQuery(hold: HoldRecord): string;
  /** The request a shared link points to (it may come from another device), or null. */
  openSharedRequest(query: URLSearchParams): Promise<HoldRecord | null>;
  getHold(holdId: string): Promise<HoldRecord | null>;
  /** Off-chain: merchant withdraws a request the payer has not answered. */
  cancelRequest(holdId: string): Promise<HoldRecord>;

  /**
   * Payer approves: installs the hold rule via `payer.addHoldRule`.
   * Fails if the available balance is lower than the amount (the guard would
   * also reject it on chain).
   */
  approveHold(holdId: string, payer: PayerSigner): Promise<HoldRecord>;
  /** Off-chain: payer refuses the request. */
  declineHold(holdId: string, payer: string): Promise<HoldRecord>;

  /**
   * Merchant capture: `token.transfer(account -> merchant, amount)` signed by
   * the merchant, authorized by the hold rule (`contextRuleIds: [ruleId]`).
   * Up to the remaining authorized amount, before expiry only.
   */
  capture(input: CaptureInput, merchant: MerchantSigner): Promise<HoldRecord>;
  /** Merchant void: `policy.release(account, ruleId)` signed by the merchant. */
  release(holdId: string, merchant: MerchantSigner): Promise<HoldRecord>;

  listHolds(filter?: ListHoldsFilter): Promise<HoldRecord[]>;
  getBalances(account: string, token: string): Promise<Balances>;
  /**
   * Payer spend through `payer.executeTransfer`. Fails if it would take the
   * balance below the held total.
   */
  payerTransfer(payer: PayerSigner, token: string, to: string, amount: Amount): Promise<TxResult>;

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
  | "WRONG_SIGNER";

export class HoldError extends Error {
  readonly code: HoldErrorCode;
  constructor(code: HoldErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = "HoldError";
  }
}
