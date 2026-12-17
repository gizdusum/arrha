/**
 * ScVal encodings for Arrha calls. Every function returns base64 XDR so values cross module
 * boundaries as strings (stellar-sdk can load twice in a Next.js bundle); the receiving module
 * decodes with its own copy.
 *
 * The install params follow the contract's `contracttype` layout, checked against the
 * deployed wasm's spec in `encoding.test.ts`:
 *   InstallParams::Hold(HoldParams{token, merchant, amount}) → Vec[Symbol("Hold"), Map{amount, merchant, token}]
 *   InstallParams::Guard(GuardParams{token})                 → Vec[Symbol("Guard"), Map{token}]
 * Struct fields are map entries keyed by symbol, sorted by name.
 */
import { Address, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import type { Amount } from "../types.ts";

/** Ledgers close about every 5 s on testnet. */
export const SECONDS_PER_LEDGER = 5;
/** The policy refuses holds longer than 31 days (`MAX_HOLD_LEDGERS`). */
export const MAX_HOLD_LEDGERS = 31 * 17_280;
/** Context rule names are at most 20 UTF-8 bytes (`MAX_NAME_SIZE` in the account). */
export const MAX_RULE_NAME_BYTES = 20;

const sym = (s: string) => xdr.ScVal.scvSymbol(s);
const addr = (a: string) => Address.fromString(a).toScVal();
const field = (key: string, val: xdr.ScVal) => new xdr.ScMapEntry({ key: sym(key), val });

/** An i128 ScVal. Token amounts must be i128; a bare bigint would encode as u64. */
export function i128(amount: Amount): xdr.ScVal {
  return nativeToScVal(amount, { type: "i128" });
}

export function holdInstallParamsScVal(p: {
  token: string;
  merchant: string;
  amount: Amount;
}): xdr.ScVal {
  return xdr.ScVal.scvVec([
    sym("Hold"),
    xdr.ScVal.scvMap([
      field("amount", i128(p.amount)),
      field("merchant", addr(p.merchant)),
      field("token", addr(p.token)),
    ]),
  ]);
}

/** `InstallParams::Hold`, base64. */
export function holdInstallParams(p: { token: string; merchant: string; amount: Amount }): string {
  return holdInstallParamsScVal(p).toXdr("base64");
}

/** `InstallParams::Guard`, base64. Installed once, as the constructor policy on rule 0. */
export function guardInstallParams(token: string): string {
  return xdr.ScVal.scvVec([sym("Guard"), xdr.ScVal.scvMap([field("token", addr(token))])]).toXdr(
    "base64",
  );
}

/** Arguments of `token.transfer(from, to, amount)`, base64 each. */
export function transferArgs(from: string, to: string, amount: Amount): string[] {
  return [addr(from), addr(to), i128(amount)].map((v) => v.toXdr("base64"));
}

/**
 * Name of the context rule that carries a hold. It ties the on-chain rule to the merchant's
 * request, so the merchant console can match them; at most 20 bytes.
 */
export function holdRuleName(requestId: string): string {
  const name = `arrha ${requestId}`;
  if (new TextEncoder().encode(name).length > MAX_RULE_NAME_BYTES) {
    throw new Error(`Request id ${requestId} is too long for a rule name`);
  }
  return name;
}

/** The request id in a rule name made by {@link holdRuleName}, or null. */
export function requestIdFromRuleName(name: string): string | null {
  const m = /^arrha ([A-Za-z0-9_-]{1,14})$/.exec(name);
  return m?.[1] ?? null;
}

/**
 * The last ledger at which a hold can be captured, for a wall-clock expiry. Rounds down, so
 * the hold never outlives what the payer was shown; capped at the policy's 31 days.
 */
export function validUntilLedger(expiresAt: Date, now: Date, latestLedger: number): number {
  const seconds = Math.floor((expiresAt.getTime() - now.getTime()) / 1000);
  if (seconds < SECONDS_PER_LEDGER) throw new Error("The hold expiry is already past");
  const ledgers = Math.min(Math.floor(seconds / SECONDS_PER_LEDGER), MAX_HOLD_LEDGERS);
  return latestLedger + ledgers;
}
