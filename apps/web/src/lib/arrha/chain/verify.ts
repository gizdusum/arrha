/**
 * Merchant-side hold verification through `@arrha/sdk` `verifyHold`: before the console shows
 * a hold as valid, and before every capture, the chain must show a hold the merchant can rely
 * on (docs/threat-model.md, "What a merchant must check before trusting a hold"). `get_hold`,
 * `held_total` and `hold_created` events are reported by the account and prove nothing alone.
 *
 * The factory, policy and token come from this app's own configuration, never from a shared
 * request link. On top of the SDK's checks, a hold made for a request this browser knows must
 * be for exactly the requested amount.
 */
import { type ChainReader, type VerifyReason, verifyHold } from "@arrha/sdk";
import type { HoldErrorCode } from "../types.ts";
import { msg } from "../../i18n/translate.ts";

export interface VerifyHoldInput {
  account: string;
  ruleId: number;
  merchant: string;
  /** If set, the hold must be for exactly this amount. */
  amount?: bigint;
}

/** The SDK's reasons, plus a hold for another amount than the request asked for. */
export type VerifyFailure = VerifyReason | "AMOUNT_MISMATCH";

export type VerifyHoldResult =
  | { ok: true; hold: { amount: bigint; captured: bigint; validUntilLedger: number } }
  | { ok: false; reason: VerifyFailure; detail: string };

/** What the merchant console needs; tests fake it. */
export interface HoldVerifier {
  verifyHold(input: VerifyHoldInput): Promise<VerifyHoldResult>;
}

/** The merchant's trusted setup: from this app's config only. */
export interface TrustedSetup {
  factory: string;
  policy: string;
  token: string;
}

/** {@link HoldVerifier} on `@arrha/sdk` `verifyHold`, with its default margins. */
export class SdkHoldVerifier implements HoldVerifier {
  private readonly reader: ChainReader;
  private readonly setup: TrustedSetup;

  constructor(reader: ChainReader, setup: TrustedSetup) {
    this.reader = reader;
    this.setup = setup;
  }

  async verifyHold(input: VerifyHoldInput): Promise<VerifyHoldResult> {
    const r = await verifyHold(this.reader, {
      account: input.account,
      ruleId: input.ruleId,
      merchant: input.merchant,
      token: this.setup.token,
      policy: this.setup.policy,
      factory: this.setup.factory,
    });
    if (!r.ok) return { ok: false, reason: r.reason, detail: r.detail };
    if (input.amount !== undefined && r.hold.amount !== input.amount) {
      return { ok: false, reason: "AMOUNT_MISMATCH", detail: "hold amount differs from request" };
    }
    const { amount, captured, validUntilLedger } = r.hold;
    return { ok: true, hold: { amount, captured, validUntilLedger } };
  }
}

/** Waits between looks: about 6 s, time for a lagging node to catch up a few ledgers' reads. */
const LOOK_AGAIN_MS = [1_000, 2_000, 3_000] as const;
/** Not an answer about the hold: a read failed, or RPC nodes answered from ledgers too far apart. */
const NOT_READ: ReadonlySet<VerifyFailure> = new Set<VerifyFailure>([
  "READ_FAILED",
  "INCONSISTENT_READS",
]);

/**
 * The check before a capture. When the network could not be read, the whole check runs again, a
 * few times over some seconds: each look stands alone and must pass in full, and a refusal is
 * final at once. Nothing is signed or sent yet, so looking again can move nothing.
 */
export async function verifyBeforeCapture(
  verifier: HoldVerifier,
  input: VerifyHoldInput,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<VerifyHoldResult> {
  let check = await verifier.verifyHold(input);
  for (const ms of LOOK_AGAIN_MS) {
    if (check.ok || !NOT_READ.has(check.reason)) break;
    await sleep(ms);
    check = await verifier.verifyHold(input);
  }
  return check;
}

/** A failed check, for the merchant: what it means and what to do. */
export function verifyMessage(reason: VerifyFailure): string {
  switch (reason) {
    case "INVALID_PARAMS":
      return msg("This hold reference is not valid.");
    case "READ_FAILED":
    case "INCONSISTENT_READS":
      return msg("The network could not be read reliably just now. Try again in a moment.");
    case "FACTORY_NOT_ARRHA":
    case "FACTORY_MISMATCH":
      return msg(
        "This app's wallet factory setting is not the Arrha factory. Check the configuration before trusting any hold.",
      );
    case "ACCOUNT_NOT_KIT":
    case "NOT_FACTORY_ACCOUNT":
      return msg(
        "The payer's wallet was not created by the Arrha wallet factory, so its hold cannot be trusted.",
      );
    case "GUARD_MISSING":
    case "GUARD_TOKEN_MISMATCH":
      return msg(
        "The payer's wallet is not protected by the Arrha guard for this token, so the held funds could be moved.",
      );
    case "UNEXPECTED_RULE":
      return msg(
        "The payer's wallet has a rule that is not an Arrha hold and could move the held funds. Do not ship against this hold.",
      );
    case "RULE_NOT_FOUND":
    case "RULE_WRONG_TYPE":
    case "RULE_SIGNERS_MISMATCH":
    case "RULE_POLICIES_MISMATCH":
    case "RULE_EXPIRY_MISMATCH":
      return msg("The hold's rule in the payer's wallet is not an Arrha hold for you.");
    case "HOLD_NOT_FOUND":
      return msg("No hold is recorded for this rule.");
    case "HOLD_MISMATCH":
      return msg("This hold is for another merchant or token.");
    case "AMOUNT_MISMATCH":
      return msg("The hold is for a different amount than you requested.");
    case "HOLD_RELEASED":
      return msg("This hold has been released.");
    case "HOLD_CAPTURED":
      return msg("This hold has been captured in full.");
    case "HOLD_EXPIRED":
      return msg("This hold has expired.");
    case "HOLD_EXPIRES_TOO_SOON":
      return msg("This hold ends in less than about 10 minutes, too soon to rely on.");
    case "BALANCE_BELOW_HELD":
      return msg(
        "The payer's wallet holds less than its active holds add up to, so this hold may not be fully capturable.",
      );
  }
}

/** The HoldError code for a failed check before a capture. */
export function verifyErrorCode(reason: VerifyFailure): HoldErrorCode {
  return ERROR_CODES[reason] ?? "BAD_STATE";
}

const ERROR_CODES: Partial<Record<VerifyFailure, HoldErrorCode>> = {
  HOLD_MISMATCH: "WRONG_SIGNER",
  RULE_SIGNERS_MISMATCH: "WRONG_SIGNER",
  HOLD_EXPIRED: "EXPIRED",
  HOLD_EXPIRES_TOO_SOON: "EXPIRED",
  HOLD_NOT_FOUND: "NOT_FOUND",
};
