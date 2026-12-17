/**
 * @arrha/sdk: merchant-side SDK for Arrha holds. Built on Stellar.
 *
 * - {@link verifyHold}: the fail-closed check a merchant runs before trusting a hold.
 * - Builders ({@link buildHoldRule}, {@link buildCapture}, {@link buildRelease},
 *   {@link buildSpend}): unsigned invocations with the exact contract encoding.
 * - {@link authorizeForRule}: auth entries for a `Delegated` signer (V1 and V2).
 * - {@link decodeArrhaError}, {@link withNextLedgerRetry}: errors and the same-ledger rule.
 *
 * XDR crosses this API as base64. Amounts are `bigint` in the token's smallest unit.
 * Testnet only.
 */
export {
  DAY_IN_LEDGERS,
  GUARD_RULE_ID,
  KIT_ACCOUNT_WASM_HASH,
  MAX_HOLDS_PER_ACCOUNT,
  MAX_HOLD_LEDGERS,
  READ_ONLY_SOURCE,
  TESTNET_POLICY_ID,
} from "./constants.ts";
export {
  ACCOUNT_ERRORS,
  ARRHA_ERRORS,
  ArrhaSdkError,
  decodeArrhaError,
  errorText,
  type AccountErrorName,
  type ArrhaErrorName,
  type DecodedError,
  type SdkErrorCode,
} from "./errors.ts";
export { createRpcReader, type ChainReader, type RpcReaderOptions } from "./reader.ts";
export {
  VerifyHoldParamsSchema,
  verifyHold,
  type VerifiedHold,
  type VerifyHoldParams,
  type VerifyReason,
  type VerifyResult,
} from "./verify.ts";
export {
  CaptureParamsSchema,
  HoldRuleParamsSchema,
  ReleaseParamsSchema,
  TransferParamsSchema,
  buildCapture,
  buildHoldRule,
  buildRelease,
  buildSpend,
  guardInstallParams,
  holdInstallParams,
  type ArrhaCall,
  type Invocation,
  type SignedBy,
} from "./builders.ts";
export { addressCredentials, authorizeForRule, type AuthorizeForRuleParams } from "./auth.ts";
export { withNextLedgerRetry, type RetryOptions } from "./retry.ts";
export {
  ContextRuleSchema,
  HoldRecordSchema,
  type ContextRule,
  type HoldRecord,
} from "./schemas.ts";
