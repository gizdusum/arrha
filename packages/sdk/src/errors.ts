/**
 * Error codes of the Arrha policy and of the OpenZeppelin smart account, and a decoder
 * that finds them in whatever an RPC call threw.
 */
import { StrKey, xdr } from "@stellar/stellar-sdk";

/** `ArrhaError` codes of `contracts/arrha-policy/src/error.rs`, by name. */
export const ARRHA_ERRORS = {
  NotInstalled: 1,
  InvalidInstall: 2,
  GuardMissing: 3,
  InvalidDuration: 4,
  InvalidAmount: 5,
  WrongCall: 6,
  MerchantNotSigned: 7,
  OverCapture: 8,
  HoldClosed: 9,
  BelowHeld: 10,
  BlockedWhileHeld: 11,
  Forbidden: 12,
  BadArgs: 13,
  GuardExists: 14,
  Unauthorized: 15,
  InsufficientFunds: 16,
  TooManyHolds: 17,
  Overflow: 18,
} as const;

/** Name of an {@link ARRHA_ERRORS} code. */
export type ArrhaErrorName = keyof typeof ARRHA_ERRORS;

/** `SmartAccountError` codes of OpenZeppelin `stellar-accounts` 0.8.0, by name. */
export const ACCOUNT_ERRORS = {
  ContextRuleNotFound: 3000,
  UnvalidatedContext: 3002,
  ExternalVerificationFailed: 3003,
  NoSignersAndPolicies: 3004,
  PastValidUntil: 3005,
  SignerNotFound: 3006,
  DuplicateSigner: 3007,
  PolicyNotFound: 3008,
  DuplicatePolicy: 3009,
  TooManySigners: 3010,
  TooManyPolicies: 3011,
  MathOverflow: 3012,
  KeyDataTooLarge: 3013,
  ContextRuleIdsLengthMismatch: 3014,
  NameTooLong: 3015,
  UnauthorizedSigner: 3016,
  DelegatedSignerIsContextContract: 3017,
  SelfDelegatedSigner: 3018,
} as const;

/** Name of an {@link ACCOUNT_ERRORS} code. */
export type AccountErrorName = keyof typeof ACCOUNT_ERRORS;

/** What {@link decodeArrhaError} found. */
export type DecodedError =
  | { readonly kind: "arrha"; readonly code: number; readonly name: ArrhaErrorName }
  | { readonly kind: "account"; readonly code: number; readonly name: AccountErrorName }
  /** The account rejected authorization and no attributable cause was found. */
  | { readonly kind: "auth-rejected" }
  /** Anything else, including a contract error raised by some other contract. */
  | { readonly kind: "unknown"; readonly message: string };

/** Which contracts' errors {@link decodeArrhaError} may attribute. */
export interface DecodeContext {
  /** The Arrha policy: codes 1–18 count only when this contract raised them. */
  readonly policy?: string;
  /** The smart account: codes 3000–3018 count only when this contract raised them. */
  readonly account?: string;
}

const byCode = <K extends string>(table: Record<K, number>): Map<number, K> =>
  new Map(Object.entries<number>(table).map(([k, v]) => [v, k as K]));
const ARRHA_BY_CODE = byCode(ARRHA_ERRORS);
const ACCOUNT_BY_CODE = byCode(ACCOUNT_ERRORS);

/** A diagnostic error event: `contract:C…, topics:[error, Error(Contract, #N)]`. */
const ATTRIBUTED = /contract:(C[A-Z2-7]{55}), topics:\[error, Error\(Contract, #(\d+)\)\]/g;
const AUTH_REJECTED = "Error(Auth, InvalidAction)";

/** Text of anything thrown: RPC clients sometimes throw plain objects. */
export function errorText(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  try {
    // JSON.stringify returns undefined for functions and symbols despite its type.
    const json = JSON.stringify(e) as string | undefined;
    return typeof json === "string" ? json : String(e);
  } catch {
    return String(e);
  }
}

/**
 * A failed simulation or transaction, with the diagnostic events the RPC returned
 * alongside the error text (base64 `DiagnosticEvent`s). RPC error strings usually omit
 * the events, and only the events say which contract raised an error: throw this (or
 * any object with a `diagnosticEvents: string[]` field) so {@link decodeArrhaError} can
 * attribute codes.
 *
 * @example
 * ```ts
 * if (rpc.Api.isSimulationError(sim))
 *   throw new ChainCallError(sim.error, sim.events.map((e) => e.toXdr("base64")));
 * ```
 */
export class ChainCallError extends Error {
  /** Base64 `xdr.DiagnosticEvent`s, innermost call first as the RPC returns them. */
  readonly diagnosticEvents: readonly string[];
  constructor(message: string, diagnosticEvents: readonly string[]) {
    super(message);
    this.name = "ChainCallError";
    this.diagnosticEvents = diagnosticEvents;
  }
}

/** `[contract, code]` of every contract error event in `e.diagnosticEvents`, in order. */
function errorEvents(e: unknown): [string, number][] {
  if (typeof e !== "object" || e === null || !("diagnosticEvents" in e)) return [];
  const events: unknown = e.diagnosticEvents;
  if (!Array.isArray(events)) return [];
  const out: [string, number][] = [];
  for (const b64 of events) {
    if (typeof b64 !== "string") continue;
    let ev: xdr.ContractEvent;
    try {
      ev = xdr.DiagnosticEvent.fromXdr(b64, "base64").event;
    } catch {
      continue;
    }
    const id = ev.contractId;
    if (id === null) continue;
    const [first, second] = ev.body.v0.topics; // v0 is the only body arm
    if (first?.type !== "scvSymbol" || first.sym.toString() !== "error") continue;
    if (second?.type !== "scvError" || second.error.type !== "sceContract") continue;
    out.push([StrKey.encodeContract(Buffer.from(id.toBytes())), second.error.contractCode]);
  }
  return out;
}

/**
 * Find the Arrha or account error in an RPC error, a simulation error or a diagnostic
 * event log. A code counts only when a diagnostic event shows it was raised by the
 * contract named in `ctx`: contract error numbers are per contract, and the token's own
 * `#10` (insufficient balance) must not read as the policy's `BelowHeld`. Events come
 * from `e.diagnosticEvents` (see {@link ChainCallError}) or, failing that, from a
 * diagnostic log in the error text. Without such an event the result is `unknown` (or
 * `auth-rejected` for an opaque auth failure). The first attributable event wins: the
 * innermost contract reports first.
 *
 * @example
 * ```ts
 * decodeArrhaError(simulationError, { policy: TESTNET_POLICY_ID, account });
 * // { kind: "arrha", code: 8, name: "OverCapture" }
 * ```
 */
export function decodeArrhaError(e: unknown, ctx: DecodeContext = {}): DecodedError {
  const text = errorText(e);
  const raised: [string, number][] = [
    ...errorEvents(e),
    ...[...text.matchAll(ATTRIBUTED)].map((m): [string, number] => [m[1] ?? "", Number(m[2])]),
  ];
  for (const [contract, code] of raised) {
    const arrha = ARRHA_BY_CODE.get(code);
    if (arrha !== undefined && contract === ctx.policy) return { kind: "arrha", code, name: arrha };
    const account = ACCOUNT_BY_CODE.get(code);
    if (account !== undefined && contract === ctx.account)
      return { kind: "account", code, name: account };
  }
  if (text.includes(AUTH_REJECTED)) return { kind: "auth-rejected" };
  return { kind: "unknown", message: text.slice(0, 500) };
}

/** Codes of {@link ArrhaSdkError}. */
export type SdkErrorCode =
  | "INVALID_PARAMS"
  | "INVALID_XDR"
  | "ADDRESS_MISMATCH"
  | "UNEXPECTED_AUTH"
  | "NOT_ONE_INVOCATION"
  | "RETRY_NOT_REBUILT"
  | "RETRY_TIMEOUT"
  | "NETWORK_NOT_ALLOWED";

/**
 * A caller mistake the SDK refuses to encode (bad address, non-positive amount, …) or a
 * wait that ran out. Chain rejections are not thrown as this; see {@link decodeArrhaError}.
 *
 * @example
 * ```ts
 * try { buildCapture({ account, token, to, amount: 0n }); }
 * catch (e) { if (e instanceof ArrhaSdkError && e.code === "INVALID_PARAMS") … }
 * ```
 */
export class ArrhaSdkError extends Error {
  /** Stable machine code; the message is for people. */
  readonly code: SdkErrorCode;

  constructor(code: SdkErrorCode, message: string) {
    super(message);
    this.name = "ArrhaSdkError";
    this.code = code;
  }
}

/**
 * Codes of {@link ArrhaClientError}, by whether repeating the same call with the same ids is
 * safe and may succeed (`true`) or needs a decision first (`false`).
 */
export const CLIENT_ERRORS = {
  /** A parameter is malformed. */
  INVALID_PARAMS: false,
  /** Not Stellar testnet: the passphrase in the config, or the network the RPC serves. */
  NETWORK_NOT_ALLOWED: false,
  /** The reference was used before with another amount, expiry or name. */
  REFERENCE_CONFLICT: false,
  /** No hold was requested under this reference. */
  REFERENCE_UNKNOWN: false,
  /** The payer's hold for this reference has not been accepted yet. */
  HOLD_NOT_LINKED: false,
  /** The reference already has another hold, or the hold another reference. */
  HOLD_ALREADY_LINKED: false,
  /** The request's expiry has passed, so its hold is not accepted any more. */
  REQUEST_EXPIRED: false,
  /** The hold is real but not what was requested (amount, length, or already used). */
  HOLD_DIFFERS: false,
  /** The hold did not pass `verifyHold`; `reason` says which check. */
  HOLD_REFUSED: false,
  /** The capture is larger than what is left. */
  AMOUNT_ABOVE_REMAINING: false,
  /** The operation id was used before with another amount. */
  OPERATION_CONFLICT: false,
  /** The operation expired unused and a later one took its place. */
  OPERATION_SUPERSEDED: false,
  /** The chain changed in a way the journal cannot explain. See `resolveCapture`. */
  OUTCOME_UNKNOWN: false,
  /** The event cursor is older than what the RPC still keeps. */
  EVENTS_GAP: false,
  /** A stored record does not parse. */
  STORE_CORRUPT: false,
  /** Another operation on this hold is not settled yet. */
  OPERATION_IN_PROGRESS: true,
  /** The signed call can no longer land and moved nothing. Repeating it signs a new one. */
  OPERATION_EXPIRED: true,
  /** The submitter refused the call. The signed call may still be sent again. */
  SUBMISSION_REFUSED: true,
  /** Sent, or maybe sent, and not visible on chain yet. */
  OUTCOME_PENDING: true,
  /** The RPC failed, lagged or answered with something that does not decode. */
  CHAIN_READ_FAILED: true,
  /** The merchant's signer failed or returned a signature that does not fit. */
  SIGNING_FAILED: true,
  /** The store failed or kept changing under us. */
  STORE_FAILED: true,
} as const;

/** A code of {@link CLIENT_ERRORS}. */
export type ClientErrorCode = keyof typeof CLIENT_ERRORS;

/**
 * What the merchant client and the hold feed throw. Branch on `code`; `message` is for logs.
 *
 * @example
 * ```ts
 * try { await merchant.capture("BOOKING-1", { id: "checkout", amount }); }
 * catch (e) { if (e instanceof ArrhaClientError && e.retryable) requeue(); else throw e; }
 * ```
 */
export class ArrhaClientError extends Error {
  /** Stable machine code. */
  readonly code: ClientErrorCode;
  /** True if the same call with the same ids is safe to repeat and may succeed. */
  readonly retryable: boolean;
  /** More detail: a `VerifyReason` for `HOLD_REFUSED`, the submitter's for `SUBMISSION_REFUSED`. */
  readonly reason: string | null;

  constructor(
    code: ClientErrorCode,
    message: string,
    opts: { readonly reason?: string; readonly cause?: unknown } = {},
  ) {
    super(message, opts.cause === undefined ? undefined : { cause: opts.cause });
    this.name = "ArrhaClientError";
    this.code = code;
    this.retryable = CLIENT_ERRORS[code];
    this.reason = opts.reason ?? null;
  }
}

/**
 * Thrown by a `Submitter` when it knows this submission did not go through (a relay refusal,
 * a failed simulation, a failed transaction). Throw anything else when the answer was lost:
 * the client then keeps watching the chain. A wrong guess is safe either way, because the
 * client never signs a second capture while the first could still land.
 *
 * @example
 * ```ts
 * if (!answer.success) throw new SubmissionRefusedError(answer.reason, answer.error);
 * ```
 */
export class SubmissionRefusedError extends Error {
  /** The submitter's own stable code, e.g. a relay `reason`. */
  readonly reason: string;
  constructor(reason: string, message: string) {
    super(message);
    this.name = "SubmissionRefusedError";
    this.reason = reason;
  }
}
