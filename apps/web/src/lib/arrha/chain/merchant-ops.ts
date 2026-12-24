/**
 * Merchant actions on a hold: verify, capture, release. Signed by the merchant's key and sent
 * through the relay.
 *
 * - Never captures a hold that fails `@arrha/sdk` `verifyHold` (`verify.ts`), and stops at the
 *   request's expiry
 *   time even if the chain would still allow a capture (ledger pace, `ledger-time.ts`).
 * - Sends through the relay with the SDK's same-ledger retry (`send.ts`); a refusal is explained
 *   from the policy's own error (`decodeArrhaError`) or, failing that, from the hold as read.
 * - A capture counts only once confirmed **and** visible in `hold.captured`; the final release
 *   is sent only after that, and counts only once `hold.released` shows it.
 */
import { decodeArrhaError } from "@arrha/sdk";
import { formatUsdc } from "../amount.ts";
import { EARLIER_TRY, mayHaveBeenSent } from "../sent.ts";
import { HoldError, type HoldVerification, type MerchantSigner } from "../types.ts";
import type { BackendDeps } from "./backend-deps.ts";
import type { ChainSession } from "./chain-session.ts";
import type { LocalStore } from "./local-store.ts";
import { type ChainHold, chainHoldStatus } from "./reader.ts";
import { chainId } from "./records.ts";
import type { RelayResult } from "./relay-client.ts";
import { verifyErrorCode, verifyMessage } from "./verify.ts";
import { holdStateKey, mayReuseCheck, VerificationCache } from "./verify-cache.ts";
import { fill, msg } from "../../i18n/translate.ts";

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
  private readonly sent: Pick<LocalStore, "markSent" | "mayStillLand">;
  private readonly now: () => Date;
  private readonly verified: VerificationCache;

  constructor(d: BackendDeps, session: ChainSession, sent: LocalStore, now: () => Date) {
    this.d = d;
    this.sent = sent;
    this.session = session;
    this.now = now;
    this.verified = new VerificationCache(() => this.now().getTime());
  }

  /** Captures `amount`; returns once the hold shows it. */
  async capture(
    target: HoldTarget,
    amount: bigint,
    merchant: MerchantSigner,
  ): Promise<MerchantEvent> {
    const { account, ruleId, request } = target;
    if (amount <= 0n) {
      throw new HoldError("INVALID_AMOUNT", msg("Capture amount must be greater than zero"));
    }
    if (request && this.now() >= request.expiresAt) {
      throw new HoldError("EXPIRED", msg("This hold's expiry time has passed"));
    }
    const check = await this.d.verifier.verifyHold({
      account,
      ruleId,
      merchant: merchant.address,
      ...(request ? { amount: request.amount } : {}),
    });
    if (!check.ok) {
      throw new HoldError(
        verifyErrorCode(check.reason),
        fill(msg("Not captured: {reason}"), { reason: verifyMessage(check.reason) }),
      );
    }
    this.verified.forget(chainId(account, ruleId));
    const before = check.hold.captured;
    this.refuseWhilePending(account, ruleId, before);

    let res: RelayResult;
    try {
      res = await this.d.sender.send(
        () => this.d.merchantCalls.capture(merchant, account, ruleId, amount),
        "merchant",
      );
    } catch (e) {
      // Unknown fate stays unknown: the hold as read now may be from before the charge lands.
      if (mayHaveBeenSent(e)) throw this.pending(account, ruleId, before, e);
      throw await this.explainCaptureFailure(account, ruleId, amount, e);
    }
    await this.session.confirm(res.hash, res.status).catch((e: unknown) => {
      throw mayHaveBeenSent(e) ? this.pending(account, ruleId, before, e) : e;
    });
    const after = await this.d.reads.getHold(account, ruleId).catch(() => null);
    if (!after || after.captured < before + amount) {
      this.sent.markSent(chainId(account, ruleId), before.toString());
      throw new HoldError(
        "PENDING",
        fill(
          msg(
            "The capture ({hash}) is confirmed but the hold does not show it yet. Refresh before trying again.",
          ),
          { hash: res.hash },
        ),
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
    return this.submitRelease(merchant, account, ruleId, hold.captured);
  }

  async release(target: HoldTarget, merchant: MerchantSigner): Promise<MerchantEvent> {
    const { account, ruleId } = target;
    const hold = await this.d.reads.getHold(account, ruleId);
    if (!hold) throw new HoldError("NOT_FOUND", msg("Hold not found on chain"));
    if (hold.merchant !== merchant.address) {
      throw new HoldError("WRONG_SIGNER", msg("Only the hold's merchant can release"));
    }
    const status = chainHoldStatus(hold, (await this.session.clock(true)).latest);
    if (status !== "active") throw new HoldError("BAD_STATE", `Hold is ${status}`);
    this.refuseWhilePending(account, ruleId, hold.captured);
    return this.submitRelease(merchant, account, ruleId, hold.captured);
  }

  /**
   * Whether an active hold passes the merchant-side checks. A passed check is reused while the
   * hold's on-chain state is unchanged and it is not near its end (`verify-cache.ts`); a failed
   * one is checked again.
   */
  async verification(
    account: string,
    hold: ChainHold,
    latest: number,
    requestAmount: bigint | null,
  ): Promise<HoldVerification> {
    const status = chainHoldStatus(hold, latest);
    if (status !== "active") return { state: "unchecked" };
    const key = chainId(account, hold.rule_id);
    const stateKey = holdStateKey(hold, status, requestAmount);
    const cached = mayReuseCheck(hold, latest) ? this.verified.get(key, stateKey) : null;
    if (cached) return cached;
    const check = this.verified.begin(key);
    const r = await this.d.verifier.verifyHold({
      account,
      ruleId: hold.rule_id,
      merchant: hold.merchant,
      ...(requestAmount === null ? {} : { amount: requestAmount }),
    });
    const result: HoldVerification = r.ok
      ? { state: "verified", at: this.now().toISOString() }
      : { state: "failed", reason: verifyMessage(r.reason) };
    this.verified.put(key, stateKey, result, check);
    return result;
  }

  /** A charge or release that may still land keeps the next one waiting: two could both land. */
  private refuseWhilePending(account: string, ruleId: number, captured: bigint): void {
    if (this.sent.mayStillLand(chainId(account, ruleId), captured.toString()))
      throw new HoldError("PENDING", EARLIER_TRY);
  }

  private pending(account: string, ruleId: number, captured: bigint, e: HoldError): HoldError {
    this.sent.markSent(chainId(account, ruleId), captured.toString());
    return e;
  }

  private async submitRelease(
    merchant: MerchantSigner,
    account: string,
    ruleId: number,
    captured: bigint,
  ): Promise<MerchantEvent> {
    let res: RelayResult;
    try {
      res = await this.d.sender.send(
        () => this.d.merchantCalls.release(merchant, account, ruleId),
        "merchant",
      );
      this.verified.forget(chainId(account, ruleId));
      await this.session.confirm(res.hash, res.status);
    } catch (e) {
      throw mayHaveBeenSent(e) ? this.pending(account, ruleId, captured, e) : e;
    }
    const after = await this.d.reads.getHold(account, ruleId).catch(() => null);
    if (!after?.released) {
      throw new HoldError(
        "PENDING",
        fill(
          msg(
            "The release ({hash}) is confirmed but the hold does not show it yet. Refresh before trying again.",
          ),
          { hash: res.hash },
        ),
      );
    }
    return { kind: "released", amount: after.authorized - after.captured, txHash: res.hash };
  }

  /**
   * Turns a refused capture into a message that says why: from the policy's own error when the
   * chain shows which contract raised it (`decodeArrhaError`), else from the hold as read now.
   */
  private async explainCaptureFailure(
    account: string,
    ruleId: number,
    amount: bigint,
    e: unknown,
  ): Promise<Error> {
    let hold: ChainHold | null = null;
    let latest = 0;
    try {
      hold = await this.d.reads.getHold(account, ruleId);
      latest = (await this.session.clock(true)).latest;
    } catch {
      // Explained from the error alone.
    }
    const remaining = hold ? hold.authorized - hold.captured : null;
    const overCapture = () =>
      new HoldError(
        "OVER_CAPTURE",
        remaining === null
          ? msg("The network refused the capture: it is larger than what is left of the hold")
          : fill(
              msg(
                "The network refused the capture: it is larger than what is left of the hold ({amount} USDC)",
              ),
              { amount: formatUsdc(remaining) },
            ),
      );

    const d = decodeArrhaError(e, { policy: this.d.reads.cfg.policyId, account });
    if (d.kind === "arrha" && d.name === "OverCapture") return overCapture();
    if (d.kind === "arrha" && d.name === "HoldClosed") {
      return new HoldError("BAD_STATE", msg("The network refused the capture: the hold is closed"));
    }
    if (d.kind === "arrha" && (d.name === "WrongCall" || d.name === "MerchantNotSigned")) {
      return new HoldError("WRONG_SIGNER", msg("The network refused the capture as not yours"));
    }
    if (d.kind === "account" && d.name === "PastValidUntil") {
      return new HoldError("EXPIRED", msg("The network refused the capture: the hold has expired"));
    }
    if (hold) {
      const status = chainHoldStatus(hold, latest);
      if (status === "expired") {
        return new HoldError(
          "EXPIRED",
          msg("The network refused the capture: the hold has expired"),
        );
      }
      if (status !== "active") {
        return new HoldError("BAD_STATE", `The network refused the capture: the hold is ${status}`);
      }
      if (remaining !== null && amount > remaining) return overCapture();
    }
    return e instanceof Error ? e : new HoldError("BAD_STATE", msg("The capture failed"));
  }
}
