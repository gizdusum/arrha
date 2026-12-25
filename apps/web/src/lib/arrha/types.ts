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
  /**
   * An action on this hold from this browser that may still land (`chain/guarded-send.ts`): no
   * screen may start another one or say what became of it. Absent once the chain settles it.
   */
  pending?: PendingAction;
}

export type PendingKind = "approve" | "capture" | "release" | "send" | "remove";

export interface PendingAction {
  kind: PendingKind;
  /** When it was sent, or when its answer was lost (ms, this device's clock). */
  at: number;
  /** A send: what it was, and the sends there before it, so a page can tell when it lands. */
  send?: { to: string; amount: Amount; known: string[] };
}

/** A send of this browser that this browser never saw the end of. */
export interface OpenSend extends PendingAction {
  send: NonNullable<PendingAction["send"]>;
  /** True once it is certain: it can no longer land, and a later read of the chain lacks it. */
  neverLanded: boolean;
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
  /** ISO time it happened, or null when this browser does not know it. Never a made-up time. */
  at: string | null;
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

/** One of the payer's own sends (never a merchant capture), as the chain shows it. */
export interface TransferRecord {
  to: string;
  amount: Amount;
  /** ISO time the ledger closed. */
  at: string;
  txHash: string;
}

export interface TxResult {
  txHash: string;
}

/**
 * An unsigned call as `@arrha/sdk`'s builders make it, base64 XDR. A signer must produce
 * exactly this call (same host function) or sign nothing.
 */
export interface ExpectedCall {
  readonly contractId: string;
  readonly functionName: string;
  readonly args: readonly string[];
  readonly hostFunction: string;
}

/** A call ready for the relay: host function and signed auth entries, base64. */
export interface SignedCall {
  func: string;
  auth: string[];
}

/** What a merchant signer needs to authorize a capture through the hold's rule. */
export interface CaptureAuthInput {
  /** Auth entries from simulation (recording mode), base64. */
  entries: string[];
  /** The capture, from `@arrha/sdk` `buildCapture`. */
  expected: ExpectedCall;
  account: string;
  ruleId: number;
  /** Latest ledger from a reader the merchant trusts; signatures expire shortly after. */
  latestLedger: number;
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
   * Sign the approval of a hold, without sending it:
   * `add_context_rule(CallContract(token), name, Some(valid_until), [Delegated(merchant)],
   *   {policy: Hold{amount, merchant, token}})`, on the payer's rule 0. The wallet builds the
   * call itself and signs only if it equals `expected` (`@arrha/sdk` `buildHoldRule`).
   * One passkey prompt per call, so a retry asks again.
   */
  signHoldRule(params: HoldRuleParams, expected: ExpectedCall): Promise<SignedCall>;
  /**
   * Sign a spend, without sending it. Always `execute(token, "transfer", [account, to,
   * amount])` (`@arrha/sdk` `buildSpend`), never a direct `token.transfer`: while holds
   * exist the guard rejects direct outflows.
   */
  signSpend(token: string, to: string, amount: Amount, expected: ExpectedCall): Promise<SignedCall>;
  /**
   * Sign the removal of a closed hold's rule, without sending it:
   * `remove_context_rule(ruleId)` on the payer's rule 0 (`@arrha/sdk` `buildRemoveRule`).
   */
  signRemoveRule(ruleId: number, expected: ExpectedCall): Promise<SignedCall>;
}

/**
 * The merchant's signing capability (a `Delegated` G-address signer on the hold
 * rule).
 */
export interface MerchantSigner {
  address: string;
  /**
   * A capture's auth entries: the account's entry through hold rule `ruleId` plus the
   * merchant's own entry for the account's `__check_auth` (`@arrha/sdk` `authorizeForRule`).
   * Refuses anything but exactly `expected`.
   */
  authorizeCapture(input: CaptureAuthInput): Promise<string[]>;
  /** Signs the merchant's own auth entry (a release), base64 in and out. */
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
  /**
   * `hold.captured` as the merchant's screen showed it when they decided. If the chain has
   * another figure the charge is refused before anything is sent: an earlier one landed unseen
   * (Android retest, 24 Dec: $20 charged twice from a stale screen).
   */
  capturedSeen: Amount;
}

export interface ListHoldsFilter {
  payer?: string;
  merchant?: string;
  status?: HoldStatus[];
  /**
   * Only the newest so many requests this browser knows, approved or not, each read as
   * `getHold` reads it: an approval made on another device counts too.
   */
  recent?: number;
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
  /**
   * One hold, for the desk's side: while it is still a request, this also looks for its approval
   * on chain, since the guest may approve on another device. Meant to be polled.
   */
  getHold(holdId: string): Promise<HoldRecord | null>;
  /**
   * Whether transaction `txHash` is on chain and succeeded: the only proof that a charge whose
   * answer was lost is this desk's own (`HoldError.txHash`). False when it cannot be read.
   */
  landed(txHash: string): Promise<boolean>;
  /** Off-chain: merchant withdraws a request the payer has not answered. */
  cancelRequest(holdId: string): Promise<HoldRecord>;

  /**
   * Payer approves: installs the hold rule signed with `payer.signHoldRule`.
   * Fails if the available balance is lower than the amount (the guard would
   * also reject it on chain).
   */
  approveHold(holdId: string, payer: PayerSigner): Promise<HoldRecord>;
  /**
   * Off-chain: payer refuses the request. The chain is read first: it fails when the hold is
   * there already, and while an approval from this browser may still land.
   */
  declineHold(holdId: string, payer: string): Promise<HoldRecord>;

  /**
   * Merchant capture: `token.transfer(account -> merchant, amount)` signed by
   * the merchant, authorized by the hold rule (`contextRuleIds: [ruleId]`).
   * Up to the remaining authorized amount, before expiry only.
   */
  capture(input: CaptureInput, merchant: MerchantSigner): Promise<HoldRecord>;
  /** Merchant void: `policy.release(account, ruleId)` signed by the merchant. */
  release(holdId: string, merchant: MerchantSigner, capturedSeen: Amount): Promise<HoldRecord>;
  /** A send of this wallet from this browser that may still land; no second one goes till then. */
  pendingSend(account: string): PendingAction | null;
  /** The last send without a known end, also once it can no longer land; `listTransfers` settles it. */
  openSend(account: string): OpenSend | null;
  /** The reader was told that it never landed. */
  forgetSend(account: string): void;

  listHolds(filter?: ListHoldsFilter): Promise<HoldRecord[]>;
  /**
   * Why the last `listHolds(filter)` may miss new holds although it resolved (the search for
   * new ones keeps failing), or null. The holds it did list are current.
   */
  listWarning?(filter: ListHoldsFilter): string | null;
  /** Whether a reset of the test network took holds this merchant's desk has not read about. */
  lostHolds?(merchant: string): boolean;
  lostHoldsSeen?(merchant: string): void;
  getBalances(account: string, token: string): Promise<Balances>;
  /**
   * Payer spend signed with `payer.signSpend`. Fails if it would take the
   * balance below the held total.
   */
  payerTransfer(payer: PayerSigner, token: string, to: string, amount: Amount): Promise<TxResult>;
  /**
   * Payer clean-up: removes the rule of a hold that is captured in full, released or expired
   * (`remove_context_rule`, signed with `payer.signRemoveRule`), so it stops counting toward
   * the account's hold limit. Refuses an active hold; the policy refuses it on chain too.
   */
  removeClosedHold(holdId: string, payer: PayerSigner): Promise<TxResult>;
  /**
   * The payer's own sends of `token`, newest first, read from the chain so another device sees
   * them too: `transfer` events from the account, minus the ones a merchant capture made (those
   * carry a `hold_captured` event in the same transaction). RPC keeps about 7 days of events.
   * Rejects when the chain cannot be read; it never resolves to an empty list instead.
   */
  listTransfers(account: string, token: string): Promise<TransferRecord[]>;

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
  | "WRONG_SIGNER"
  /** Sent, but not confirmed yet (or not visible on chain yet); it may still land. */
  | "PENDING"
  /** The hold is not as the screen showed it; nothing was sent. */
  | "CHANGED"
  /** A release that is not confirmed: it may be pressed again at once. */
  | "RELEASE_AGAIN";

export class HoldError extends Error {
  readonly code: HoldErrorCode;
  /** PENDING: the transaction that may still land, when its hash is known. */
  readonly txHash: string | null;
  constructor(code: HoldErrorCode, message: string, txHash: string | null = null) {
    super(message);
    this.code = code;
    this.txHash = txHash;
    this.name = "HoldError";
  }
}
