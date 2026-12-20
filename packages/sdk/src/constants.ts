/**
 * Values the SDK checks against. They name exactly what was audited by the tests in
 * `contracts/arrha-policy` and deployed in `docs/testnet.md`.
 */

/** Wasm hash of the Smart Account Kit 0.11.1 account contract every Arrha wallet runs. */
export const KIT_ACCOUNT_WASM_HASH =
  "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1";

/** The `arrha-policy` contract on testnet (`docs/testnet.md`). Testnet only. */
export const TESTNET_POLICY_ID = "CAZ3BY4SDRJSNDXB6N3RRL2UDPB4RGPHUIIEI3PYFZRGE644IMMKTPCO";

/** Circle's testnet USDC, as a Stellar Asset Contract. Testnet only. */
export const TESTNET_USDC_ID = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";

/**
 * The `arrha-factory` on testnet, pinned to {@link KIT_ACCOUNT_WASM_HASH},
 * {@link TESTNET_POLICY_ID} and {@link TESTNET_USDC_ID} (`docs/testnet.md`). Testnet only.
 */
export const TESTNET_FACTORY_ID = "CAAXCL6R3ITX4MZ7DQAWI3PVWENQVUVROGBJ2OSXA2VJWAALHC7LAEA4";

/** Wasm hash of `arrha-factory` as uploaded to testnet, for deploying more factories. */
export const FACTORY_WASM_HASH = "1179ee0f17667be798cb00841c3a04a1e4ae9a647638edf5ac2370b5c7904ca8";

/** Ledgers in one day at the 5-second close time the contract assumes. */
export const DAY_IN_LEDGERS = 17_280;

/** Longest hold the policy accepts: 31 days, counted from the install ledger. */
export const MAX_HOLD_LEDGERS = 31 * DAY_IN_LEDGERS;

/** Most holds the policy stores per account (closed holds count until their rule is removed). */
export const MAX_HOLDS_PER_ACCOUNT = 14;

/** Context rule id of the payer's guarded `Default` rule on every Arrha wallet. */
export const GUARD_RULE_ID = 0;

/**
 * Source account for read-only simulations. Simulation does not load it, so it need not
 * exist; it is the all-zero key stellar-sdk uses for the same purpose.
 */
export const READ_ONLY_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
