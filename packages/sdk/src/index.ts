/**
 * @arrha/sdk — merchant-side SDK (scaffold).
 *
 * Status: types only. createHold / capture / release / getHold are not
 * implemented yet; they depend on the architecture decided in the spike
 * (docs/spike-results.md).
 */

/** Amounts are in the token's smallest unit (USDC SAC: 7 decimals). */
export type Amount = bigint;

export type HoldStatus = "pending" | "active" | "captured" | "released" | "expired";

export interface Hold {
  /** Unique hold id (hex). */
  id: string;
  /** Payer smart account (C... address). */
  payer: string;
  /** Merchant settlement address (G... or C...). */
  merchant: string;
  /** Token contract (USDC SAC). */
  token: string;
  /** Amount the payer approved. */
  authorized: Amount;
  /** Amount captured so far. Never exceeds `authorized`. */
  captured: Amount;
  /** Ledger after which no capture is possible. */
  expiresAtLedger: number;
  status: HoldStatus;
}

export const SDK_STATUS = "scaffold" as const;
