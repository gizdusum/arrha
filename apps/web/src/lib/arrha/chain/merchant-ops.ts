/**
 * Merchant actions on a hold: verify, capture, release. Signed by the merchant's key and sent
 * through the relay.
 *
 * - Never captures a hold that fails {@link HoldVerifier}, and stops at the request's expiry
 *   time even if the chain would still allow a capture (ledger pace, `ledger-time.ts`).
 * - A capture counts only once confirmed **and** visible in `hold.captured`; the final release
 *   is sent only after that, and counts only once `hold.released` shows it.
 */
import { formatUsdc } from "../amount.ts";
import { HoldError, type HoldVerification, type MerchantSigner } from "../types.ts";
import type { BackendDeps } from "./backend-deps.ts";
import type { ChainSession } from "./chain-session.ts";
import { type ChainHold, chainHoldStatus } from "./reader.ts";
import { chainId } from "./records.ts";
import type { RelayResult } from "./relay-client.ts";
import { retryOnceNextLedger } from "./retry.ts";

/** How long a verification result is reused before the chain is read again. */
const VERIFY_TTL_MS = 20_000;

/** A hold to act on, and what this browser knows of its request. */
export interface HoldTarget {
  account: string;
  ruleId: number;
  /** The request's amount and expiry time, when this browser has the request. */
  request: { amount: bigint; expiresAt: Date } | null;
}

/** What a merchant action did on chain, for the history. */
export interface MerchantEvent {
  kind: "captured" | "released";
  amount: bigint;
  txHash: string;
}

export class MerchantOps {
  private readonly d: BackendDeps;
  private readonly session: ChainSession;
  private readonly now: () => Date;
  private readonly verified = new Map<string, { at: number; result: HoldVerification }>();

  constructor(d: BackendDeps, session: ChainSession, now: () => Date) {
    this.d = d;
    this.session = session;
    this.now = now;
  }

  /** Captures `amount`; returns once the hold shows it. */
  async capture(
    target: HoldTarget,
    amount: bigint,
    merchant: MerchantSigner,
  ): Promise<MerchantEvent> {
    const { account, ruleId, request } = target;
    if (amount <= 0n) {
      throw new HoldError("INVALID_AMOUNT", "Capture amount must be greater than zero");
    }
    if (request && this.now() >= request.expiresAt) {
      throw new HoldError("EXPIRED", "This hold's expiry time has passed");
    }
    const check = await this.d.verifier.verifyHold({
      account,
      ruleId,
      merchant: merchant.address,
      token: this.d.reads.cfg.token,
      policyId: this.d.reads.cfg.policyId,
      ...(request ? { amount: request.amount } : {}),
    });
    if (!check.ok) {
      throw new HoldError(
        check.reason === "HOLD_MISMATCH" || check.reason === "RULE_MISMATCH"
          ? "WRONG_SIGNER"
          : "BAD_STATE",
        `This hold could not be verified on chain: ${check.detail}`,
      );
    }
    this.verified.delete(chainId(account, ruleId));
    const before = check.hold.captured;

    let res: RelayResult;
    try {
      res = await retryOnceNextLedger(async () => {
        const call = await this.d.merchantCalls.capture(merchant, account, ruleId, amount);
        return this.d.relay.submit(call.func, call.auth);
      }, this.d.waitForNextLedger);
    } catch (e) {
      throw await this.explainCaptureFailure(account, ruleId, amount, e);
    }
    await this.session.confirm(res.hash, res.status);
    const after = await this.d.reads.getHold(account, ruleId);
    if (!after || after.captured < before + amount) {
      throw new HoldError(
        "PENDING",
        `The capture (${res.hash}) is confirmed but the hold does not show it yet. Refresh before trying again.`,
      );
    }
    return { kind: "captured", amount, txHash: res.hash };
  }

  /** After a final capture: releases what is left, if the hold is still active. */
  async releaseRest(target: HoldTarget, merchant: MerchantSigner): Promise<MerchantEvent | null> {
    const { account, ruleId } = target;
    const hold = await this.d.reads.getHold(account, ruleId);
    const { latest } = await this.session.clock(true);
    if (!hold || chainHoldStatus(hold, latest) !== "active") return null;
    return this.submitRelease(merchant, account, ruleId);
  }

  async release(target: HoldTarget, merchant: MerchantSigner): Promise<MerchantEvent> {
    const { account, ruleId } = target;
    const hold = await this.d.reads.getHold(account, ruleId);
    if (!hold) throw new HoldError("NOT_FOUND", "Hold not found on chain");
    if (hold.merchant !== merchant.address) {
      throw new HoldError("WRONG_SIGNER", "Only the hold's merchant can release");
    }
    const status = chainHoldStatus(hold, (await this.session.clock(true)).latest);
    if (status !== "active") throw new HoldError("BAD_STATE", `Hold is ${status}`);
    return this.submitRelease(merchant, account, ruleId);
  }

  /** Whether an active hold passes the merchant-side checks (cached briefly). */
  async verification(
    account: string,
    hold: ChainHold,
    latest: number,
    requestAmount: bigint | null,
  ): Promise<HoldVerification> {
    if (chainHoldStatus(hold, latest) !== "active") return { state: "unchecked" };
    const key = chainId(account, hold.rule_id);
    const cached = this.verified.get(key);
    if (cached && this.now().getTime() - cached.at < VERIFY_TTL_MS) return cached.result;
    const r = await this.d.verifier.verifyHold({
      account,
      ruleId: hold.rule_id,
      merchant: hold.merchant,
      token: this.d.reads.cfg.token,
      policyId: this.d.reads.cfg.policyId,
      ...(requestAmount === null ? {} : { amount: requestAmount }),
    });
    const result: HoldVerification = r.ok
      ? { state: "verified", at: this.now().toISOString() }
      : { state: "failed", reason: r.detail };
    this.verified.set(key, { at: this.now().getTime(), result });
    return result;
  }

  private async submitRelease(
    merchant: MerchantSigner,
    account: string,
    ruleId: number,
  ): Promise<MerchantEvent> {
    const call = await this.d.merchantCalls.release(merchant, account, ruleId);
    const res = await this.d.relay.submit(call.func, call.auth);
    this.verified.delete(chainId(account, ruleId));
    await this.session.confirm(res.hash, res.status);
    const after = await this.d.reads.getHold(account, ruleId);
    if (!after?.released) {
      throw new HoldError(
        "PENDING",
        `The release (${res.hash}) is confirmed but the hold does not show it yet. Refresh before trying again.`,
      );
    }
    return { kind: "released", amount: after.authorized - after.captured, txHash: res.hash };
  }

  /** Turns a refused capture into a message that says why, read back from the chain. */
  private async explainCaptureFailure(
    account: string,
    ruleId: number,
    amount: bigint,
    e: unknown,
  ): Promise<Error> {
    try {
      const hold = await this.d.reads.getHold(account, ruleId);
      const { latest } = await this.session.clock(true);
      if (hold) {
        const remaining = hold.authorized - hold.captured;
        const status = chainHoldStatus(hold, latest);
        if (status === "expired") {
          return new HoldError("EXPIRED", "The network refused the capture: the hold has expired");
        }
        if (status !== "active") {
          return new HoldError(
            "BAD_STATE",
            `The network refused the capture: the hold is ${status}`,
          );
        }
        if (amount > remaining) {
          return new HoldError(
            "OVER_CAPTURE",
            `The network refused the capture: it is larger than what is left of the hold (${formatUsdc(remaining)} USDC)`,
          );
        }
      }
    } catch {
      // Fall through to the original error.
    }
    return e instanceof Error ? e : new HoldError("BAD_STATE", "The capture failed");
  }
}
