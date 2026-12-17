/**
 * Error codes of the Arrha policy and of the OpenZeppelin smart account, and a decoder
 * that finds them in whatever an RPC call threw.
 */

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
  /** The account rejected authorization; the cause is only in diagnostic events. */
  | { readonly kind: "auth-rejected" }
  | { readonly kind: "unknown"; readonly message: string };

const byCode = <K extends string>(table: Record<K, number>): Map<number, K> =>
  new Map(Object.entries<number>(table).map(([k, v]) => [v, k as K]));
const ARRHA_BY_CODE = byCode(ARRHA_ERRORS);
const ACCOUNT_BY_CODE = byCode(ACCOUNT_ERRORS);

const CONTRACT_ERROR = /Error\(Contract, #(\d+)\)/g;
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
 * Find the Arrha or account error in an RPC error, a simulation error string or a
 * diagnostic event log. The first `Error(Contract, #N)` whose code is an Arrha (1–18)
 * or account (3000–3018) code wins: the innermost contract reports first in host logs.
 *
 * Contract error codes are per contract: a small code raised by another contract (a
 * token, say) would also decode as an Arrha error. Use it on calls that go through an
 * Arrha wallet or the Arrha policy.
 *
 * @example
 * ```ts
 * decodeArrhaError(new Error("HostError: Error(Contract, #16)"));
 * // { kind: "arrha", code: 16, name: "InsufficientFunds" }
 * ```
 */
export function decodeArrhaError(e: unknown): DecodedError {
  const text = errorText(e);
  for (const m of text.matchAll(CONTRACT_ERROR)) {
    const code = Number(m[1]);
    const arrha = ARRHA_BY_CODE.get(code);
    if (arrha !== undefined) return { kind: "arrha", code, name: arrha };
    const account = ACCOUNT_BY_CODE.get(code);
    if (account !== undefined) return { kind: "account", code, name: account };
  }
  if (text.includes(AUTH_REJECTED)) return { kind: "auth-rejected" };
  return { kind: "unknown", message: text.slice(0, 500) };
}

/** Codes of {@link ArrhaSdkError}. */
export type SdkErrorCode = "INVALID_PARAMS" | "INVALID_XDR" | "RETRY_TIMEOUT";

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
