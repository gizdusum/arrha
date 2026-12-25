/**
 * Every way the relay or faucet can refuse a request, as a closed catalogue.
 *
 * - `reason` is a stable, specific machine code (safe to branch on, never reworded).
 * - `code` is the coarse category the HTTP layer maps to a status and that
 *   smart-account-kit's `RelayerClient` surfaces as `errorCode`.
 * - `message` is the user-facing text, kept apart from both codes.
 */

/** Coarse categories, aligned with smart-account-kit's `RelayerErrorCodes` where they overlap. */
export type DenyCode =
  | "INVALID_PARAMS"
  | "INVALID_XDR"
  | "UNAUTHORIZED"
  | "INVALID_AUTH"
  | "FEE_LIMIT_EXCEEDED"
  | "RATE_LIMITED"
  | "SIMULATION_FAILED"
  | "ONCHAIN_FAILED"
  | "UNAVAILABLE";

interface ReasonSpec {
  readonly code: DenyCode;
  readonly message: string;
}

/** The catalogue. Adding a reason is a reviewed change; removing one breaks clients. */
export const DENY_REASONS = {
  // request shape
  METHOD_NOT_ALLOWED: { code: "INVALID_PARAMS", message: "Use POST." },
  BODY_TOO_LARGE: { code: "INVALID_PARAMS", message: "The request body is too large." },
  BODY_NOT_JSON: { code: "INVALID_PARAMS", message: "The request body is not valid JSON." },
  BODY_INVALID: { code: "INVALID_PARAMS", message: "Expected {func, auth[]} or {xdr} as base64." },
  FAUCET_BODY_INVALID: {
    code: "INVALID_PARAMS",
    message: "Expected {address} with a C… wallet address.",
  },
  ORIGIN_NOT_ALLOWED: { code: "UNAUTHORIZED", message: "This origin may not use the relay." },
  // XDR
  XDR_INVALID: { code: "INVALID_XDR", message: "The XDR could not be decoded." },
  ENVELOPE_UNSUPPORTED: { code: "INVALID_XDR", message: "Unsupported transaction envelope type." },
  OPERATION_COUNT: { code: "UNAUTHORIZED", message: "Exactly one operation is allowed." },
  OPERATION_NOT_INVOKE: {
    code: "UNAUTHORIZED",
    message: "Only contract invocations are sponsored.",
  },
  // auth entries
  AUTH_TOO_MANY: { code: "UNAUTHORIZED", message: "Too many authorization entries." },
  AUTH_SOURCE_ACCOUNT: {
    code: "UNAUTHORIZED",
    message: "Source-account authorization is never sponsored.",
  },
  AUTH_ADDRESS_UNSUPPORTED: {
    code: "UNAUTHORIZED",
    message: "Only account and contract addresses may authorize.",
  },
  AUTH_FOR_SPONSOR: {
    code: "UNAUTHORIZED",
    message: "Authorization entries may not name the sponsor.",
  },
  AUTH_EXPIRED: { code: "INVALID_AUTH", message: "An authorization entry has expired." },
  AUTH_TOO_LONG: { code: "INVALID_AUTH", message: "An authorization entry is valid for too long." },
  AUTH_EXPIRES_TOO_SOON: {
    code: "INVALID_AUTH",
    message: "An authorization entry expires too soon to land on chain. Sign again.",
  },
  CONTRACT_SIGNER_NOT_SPONSORED: {
    code: "UNAUTHORIZED",
    message: "Fees are not covered for a merchant whose address is a contract (C…).",
  },
  AUTH_NOT_FOR_CALL: {
    code: "UNAUTHORIZED",
    message: "An authorization entry does not match this call.",
  },
  AUTH_ACCOUNT_MISSING: {
    code: "UNAUTHORIZED",
    message: "The wallet's authorization entry is missing.",
  },
  // what is being called
  HOST_FUNCTION_NOT_SPONSORED: {
    code: "UNAUTHORIZED",
    message: "This kind of host function is not sponsored.",
  },
  CONTRACT_UNKNOWN: { code: "UNAUTHORIZED", message: "Calls to this contract are not sponsored." },
  FUNCTION_NOT_SPONSORED: { code: "UNAUTHORIZED", message: "This function is not sponsored." },
  ARGS_INVALID: { code: "UNAUTHORIZED", message: "The call arguments are malformed." },
  AMOUNT_NOT_POSITIVE: { code: "UNAUTHORIZED", message: "The amount must be positive." },
  // wallet creation
  WALLET_NOT_FROM_FACTORY: {
    code: "UNAUTHORIZED",
    message: "Wallets are created only through the Arrha factory.",
  },
  WALLET_SALT: { code: "UNAUTHORIZED", message: "The wallet salt must be 32 bytes." },
  WALLET_SIGNER: { code: "UNAUTHORIZED", message: "Wallets must have exactly one passkey signer." },
  WALLET_AUTH_UNEXPECTED: {
    code: "UNAUTHORIZED",
    message: "Wallet creation takes no signatures.",
  },
  // policies
  POLICY_COUNT: {
    code: "UNAUTHORIZED",
    message: "Exactly one policy, the Arrha policy, is allowed.",
  },
  POLICY_NOT_ARRHA: { code: "UNAUTHORIZED", message: "Only the Arrha policy may be installed." },
  POLICY_PARAMS: { code: "UNAUTHORIZED", message: "The Arrha policy parameters are malformed." },
  // hold rule
  RULE_CONTEXT: {
    code: "UNAUTHORIZED",
    message: "A hold rule must apply to the USDC contract only.",
  },
  RULE_NAME: { code: "UNAUTHORIZED", message: "The hold rule name must be a short string." },
  RULE_EXPIRY_MISSING: { code: "UNAUTHORIZED", message: "A hold rule must expire." },
  RULE_EXPIRY_RANGE: { code: "UNAUTHORIZED", message: "The hold expiry is out of range." },
  RULE_PROTECTED: {
    code: "UNAUTHORIZED",
    message: "The wallet's default rule carries the guard and cannot be removed.",
  },
  RULE_SIGNER: { code: "UNAUTHORIZED", message: "A hold rule needs exactly one merchant signer." },
  HOLD_MERCHANT_MISMATCH: {
    code: "UNAUTHORIZED",
    message: "The hold merchant must be the rule's signer.",
  },
  HOLD_TOKEN: { code: "UNAUTHORIZED", message: "Holds must be in the configured USDC." },
  // spend / capture / release
  EXECUTE_TARGET: {
    code: "UNAUTHORIZED",
    message: "Wallet spends must transfer the configured USDC.",
  },
  TRANSFER_FROM: { code: "UNAUTHORIZED", message: "The transfer must come from the wallet." },
  TRANSFER_RECIPIENT: { code: "UNAUTHORIZED", message: "The recipient is not valid." },
  CAPTURE_SIGNATURE: {
    code: "UNAUTHORIZED",
    message: "A capture must be signed by one merchant on one hold rule.",
  },
  CAPTURE_SIGNER_NOT_RECIPIENT: {
    code: "UNAUTHORIZED",
    message: "Only the paid merchant may sign a capture.",
  },
  RELEASE_AUTH_MISSING: {
    code: "UNAUTHORIZED",
    message: "A release needs the merchant's authorization.",
  },
  // chain state
  NOT_ARRHA_WALLET: {
    code: "UNAUTHORIZED",
    message: "This is not an Arrha wallet (one the Arrha factory deployed).",
  },
  HOLD_NOT_FOUND: { code: "UNAUTHORIZED", message: "No such hold." },
  HOLD_WRONG_MERCHANT: { code: "UNAUTHORIZED", message: "The signer is not this hold's merchant." },
  HOLD_ACTIVE: {
    code: "UNAUTHORIZED",
    message: "Only the rule of a captured, released or expired hold can be removed.",
  },
  CHAIN_STATE_UNAVAILABLE: {
    code: "UNAVAILABLE",
    message: "Could not verify chain state. Try again.",
  },
  // pipeline
  RATE_LIMIT_IP: {
    code: "RATE_LIMITED",
    message: "Too many requests from this network. Try again later.",
  },
  REMOVAL_IN_FLIGHT: {
    code: "RATE_LIMITED",
    message: "This hold's removal was just sent. Wait a minute for it to land before trying again.",
  },
  RATE_LIMIT_WALLET: {
    code: "RATE_LIMITED",
    message: "Too many requests for this wallet. Try again later.",
  },
  RATE_LIMIT_FAILURES: {
    code: "RATE_LIMITED",
    message: "Too many rejected requests. Try again in a minute.",
  },
  RATE_LIMIT_GLOBAL: {
    code: "RATE_LIMITED",
    message: "The sponsor is busy. Try again later.",
  },
  RATE_LIMIT_WALLET_CREATION: {
    code: "RATE_LIMITED",
    message: "Too many new wallets right now. Try again later.",
  },
  FEE_BUDGET_EXHAUSTED: {
    code: "RATE_LIMITED",
    message: "The sponsor's daily fee budget is used up. Try again tomorrow.",
  },
  FEE_OVER_CEILING: {
    code: "FEE_LIMIT_EXCEEDED",
    message:
      "This step costs more than the demo covers right now. Nothing was sent. Please try again in a minute; if it keeps happening, let us know.",
  },
  ASSEMBLY_MISMATCH: {
    code: "UNAUTHORIZED",
    message: "The prepared transaction differs from the checked call.",
  },
  SIMULATION_ERROR: {
    code: "SIMULATION_FAILED",
    message: "The network rejected the call in simulation.",
  },
  SIMULATION_NEEDS_RESTORE: {
    code: "SIMULATION_FAILED",
    message: "The call needs archived state restored first.",
  },
  SUBMIT_REJECTED: { code: "ONCHAIN_FAILED", message: "The network rejected the transaction." },
  TX_FAILED: { code: "ONCHAIN_FAILED", message: "The transaction failed on chain." },
  NOT_LANDED: {
    code: "UNAVAILABLE",
    message: "The network did not take this transaction and never will. Try again.",
  },
  NETWORK_UNAVAILABLE: {
    code: "UNAVAILABLE",
    message: "The Stellar network is unavailable. Try again.",
  },
  NETWORK_BUSY: { code: "UNAVAILABLE", message: "The network is busy. Try again." },
  NOT_CONFIGURED: { code: "UNAVAILABLE", message: "This service is not configured." },
  FACTORY_UNTRUSTED: {
    code: "UNAVAILABLE",
    message: "The configured wallet factory does not run the Arrha factory code.",
  },
  INTERNAL: { code: "UNAVAILABLE", message: "Something went wrong. Try again." },
  // faucet
  FAUCET_ALREADY_GIVEN: {
    code: "RATE_LIMITED",
    message: "This wallet already received test USDC.",
  },
  FAUCET_TOPUP_TOO_SOON: {
    code: "RATE_LIMITED",
    message: "This wallet was topped up a short while ago. Try again in a few hours.",
  },
  FAUCET_LIMIT_IP: {
    code: "RATE_LIMITED",
    message: "The faucet limit for this network is reached today.",
  },
  FAUCET_LIMIT_TOTAL: { code: "RATE_LIMITED", message: "The faucet's daily limit is reached." },
  FAUCET_WALLET_NOT_SPONSORED: {
    code: "UNAUTHORIZED",
    message: "The faucet only serves wallets created through this relay.",
  },
  FAUCET_PRICE_TOO_HIGH: {
    code: "UNAVAILABLE",
    message: "Test USDC is too expensive on the testnet DEX right now. Try again later.",
  },
  FAUCET_XLM_BUDGET: {
    code: "UNAVAILABLE",
    message: "The faucet's daily budget is used up. Try again tomorrow.",
  },
  FAUCET_REFILL_FAILED: {
    code: "UNAVAILABLE",
    message: "The faucet could not buy test USDC. Try again later.",
  },
} as const satisfies Record<string, ReasonSpec>;

/** A stable, specific refusal code. */
export type DenyReason = keyof typeof DENY_REASONS;

/** A refusal. `detail` carries diagnostic text (e.g. a simulation error), never secrets. */
export interface Denied {
  readonly ok: false;
  readonly reason: DenyReason;
  readonly code: DenyCode;
  readonly message: string;
  readonly detail?: string;
}

/**
 * Build a refusal from the catalogue.
 *
 * @example
 * ```ts
 * const d = deny("WALLET_SIGNER");
 * d.code;    // "UNAUTHORIZED"
 * d.message; // "Wallets must use the Smart Account Kit account code."
 * ```
 */
export function deny(reason: DenyReason, detail?: string): Denied {
  const spec: ReasonSpec = DENY_REASONS[reason];
  return {
    ok: false,
    reason,
    code: spec.code,
    message: spec.message,
    ...(detail === undefined ? {} : { detail: detail.slice(0, 300) }),
  };
}

/**
 * Type guard for refusals in a union with a success value.
 *
 * @example
 * ```ts
 * const r = decodeRelayBody(body);
 * if (isDenied(r)) return r.reason;
 * ```
 */
export function isDenied(value: { readonly ok: boolean }): value is Denied {
  return !value.ok;
}

/**
 * Thrown at start-up when configuration is missing or malformed; the handlers then
 * refuse every request with `NOT_CONFIGURED`.
 *
 * @example
 * ```ts
 * try {
 *   loadConfig(readEnv());
 * } catch (e) {
 *   if (e instanceof RelayConfigError) console.error(e.code, e.message); // "CONFIG_INVALID" …
 * }
 * ```
 */
export class RelayConfigError extends Error {
  /** Stable code for logs and tests. */
  readonly code = "CONFIG_INVALID";

  /**
   * @example
   * ```ts
   * throw new RelayConfigError("ARRHA_POLICY_ID: must be a C… contract id");
   * ```
   */
  constructor(message: string) {
    super(message);
    this.name = "RelayConfigError";
  }
}
