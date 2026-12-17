/**
 * @arrha/sdk: merchant-side SDK for Arrha holds. Built on Stellar.
 *
 * - {@link verifyHold}: the fail-closed check a merchant runs before trusting a hold.
 * - Builders ({@link buildHoldRule}, {@link buildCapture}, {@link buildRelease},
 *   {@link buildSpend}, {@link buildRemoveRule}): unsigned invocations with the exact contract encoding.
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
  FACTORY_WASM_HASH,
  TESTNET_FACTORY_ID,
  TESTNET_POLICY_ID,
  TESTNET_USDC_ID,
} from "./constants.ts";
export {
  ACCOUNT_ERRORS,
  ARRHA_ERRORS,
  ArrhaSdkError,
  ChainCallError,
  decodeArrhaError,
  errorText,
  type DecodeContext,
  type AccountErrorName,
  type ArrhaErrorName,
  type DecodedError,
  type SdkErrorCode,
} from "./errors.ts";
export {
  createRpcReader,
  type AtLedger,
  type ChainReader,
  type RpcReaderOptions,
} from "./reader.ts";
export {
  DEFAULT_MAX_LEDGER_SPREAD,
  DEFAULT_MIN_LEDGERS_LEFT,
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
  RemoveRuleParamsSchema,
  TransferParamsSchema,
  buildCapture,
  buildHoldRule,
  buildRelease,
  buildRemoveRule,
  buildSpend,
  guardInstallParams,
  holdInstallParams,
  type ArrhaCall,
  type Invocation,
  type SignedBy,
} from "./builders.ts";
export {
  DEFAULT_AUTH_LEDGERS,
  MAX_AUTH_LEDGERS,
  addressCredentials,
  authorizeForRule,
  type AuthorizeForRuleParams,
} from "./auth.ts";
export { withNextLedgerRetry, type RetryAttempt, type RetryOptions } from "./retry.ts";
export {
  ContextRuleSchema,
  FactoryConfigSchema,
  HoldListSchema,
  HoldRecordSchema,
  decodeReturn,
  type ContextRule,
  type HoldRecord,
} from "./schemas.ts";
export {
  WalletParamsSchema,
  WalletSignerSchema,
  buildWalletAddress,
  buildWalletDeploy,
  walletAddress,
  walletStatus,
  type WalletParams,
  type WalletSigner,
  type WalletStatus,
} from "./wallet.ts";
