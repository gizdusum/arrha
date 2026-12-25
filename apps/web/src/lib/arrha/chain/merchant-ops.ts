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
 * - A release is tried again by itself for {@link RELEASE_WITHIN_MS}: the policy frees the rest at
 *   most once, so a repeat can do no harm. A charge is never repeated.
 */
import { decodeArrhaError } from "@arrha/sdk";
import { formatUsdc } from "../amount.ts";
import {
  EARLIER_TRY,
  HOLD_CHANGED,
  mayHaveBeenSent,
  notSent,
  RELEASE_AGAIN,
  RELEASE_WITHIN_MS,
} from "../sent.ts";
import { HoldError, type HoldVerification, type MerchantSigner } from "../types.ts";
import type { BackendDeps } from "./backend-deps.ts";
import type { ChainSession } from "./chain-session.ts";
import type { GuardedSender } from "./guarded-send.ts";
import { type ChainHold, chainHoldStatus } from "./reader.ts";
import { chainId } from "./records.ts";
import { verifyBeforeCapture, verifyErrorCode, verifyMessage } from "./verify.ts";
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

const RELEASE_TRIES = 5;
const RELEASE_PAUSE_MS = 1_000;
/** The one read after a refusal that asks whether the hold is over. */
const LAST_LOOK_MS = 3_000;
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** `p`, or `RELEASE_AGAIN` after `ms`: a fee sponsor that does not answer is not waited for. */
async function within<T>(p: Promise<T>, ms: number, onLate?: () => void): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      onLate?.();
      reject(new HoldError("RELEASE_AGAIN", RELEASE_AGAIN));
    }, ms);
  });
  return Promise.race([p, late]).finally(() => {
    clearTimeout(timer);
  });
}

/**
 * No answer, or a refusal of the moment. A contract's or the relay's real refusal is final, and so
 * is a charge that may still land (`EARLIER_TRY`): a release waits for it.
 */
function mayReleaseAgain(e: unknown): boolean {
  if (e instanceof HoldError)
    return e.code === "RELEASE_AGAIN" || (mayHaveBeenSent(e) && e.message !== EARLIER_TRY);
  return notSent(e) || isNoConnection(e);
}

/** A read before the release that got no answer: the SDK's HTTP client, or `fetch`. */
function isNoConnection(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  return (
    e instanceof TypeError || "isAxiosError" in e || /timeout|network error|fetch/i.test(e.message)
  );
}

export class MerchantOps {
  private readonly d: BackendDeps;
  private readonly session: ChainSession;
  private readonly guard: GuardedSender;
  private readonly now: () => Date;
  private readonly verified: VerificationCache;

  constructor(d: BackendDeps, session: ChainSession, guard: GuardedSender, now: () => Date) {
    this.d = d;
    this.guard = guard;
    this.session = session;
    this.now = now;
    this.verified = new VerificationCache(() => this.now().getTime());
  }

  /**
   * Captures `amount`; returns once the hold shows it. `seen` is the captured figure the
   * merchant decided on: with another one on chain nothing is signed or sent.
   */
  async capture(
    target: HoldTarget,
    amount: bigint,
    seen: bigint,
    merchant: MerchantSigner,
  ): Promise<MerchantEvent> {
    const { account, ruleId, request } = target;
    if (amount <= 0n) {
      throw new HoldError("INVALID_AMOUNT", msg("Capture amount must be greater than zero"));
    }
    if (request && this.now() >= request.expiresAt) {
      throw new HoldError("EXPIRED", msg("This hold's expiry time has passed"));
    }
    const check = await verifyBeforeCapture(
      this.d.verifier,
      {
        account,
        ruleId,
        merchant: merchant.address,
        ...(request ? { amount: request.amount } : {}),
      },
      this.d.sleep,
    );
    if (!check.ok) {
      throw new HoldError(
        verifyErrorCode(check.reason),
        fill(msg("Not captured: {reason}"), { reason: verifyMessage(check.reason) }),
      );
    }
    this.verified.forget(chainId(account, ruleId));
    const before = check.hold.captured;
    if (before !== seen) throw new HoldError("CHANGED", HOLD_CHANGED);
    const key = chainId(account, ruleId);

    let res: { hash: string; rev: number };
    try {
      res = await this.guard.run({
        key,
        figure: before.toString(),
        kind: "capture",
        sign: () => this.d.merchantCalls.capture(merchant, account, ruleId, amount),
        signer: "merchant",
      });
    } catch (e) {
      // Unknown fate stays unknown: the hold as read now may be from before the charge lands.
      if (mayHaveBeenSent(e)) throw e;
      throw await this.explainCaptureFailure(account, ruleId, amount, e);
    }
    const after = await this.d.reads.getHold(account, ruleId).catch(() => null);
    if (!after || after.captured < before + amount) {
      throw new HoldError(
        "PENDING",
        fill(
          msg(
            "The capture ({hash}) is confirmed but the hold does not show it yet. Refresh before trying again.",
          ),
          { hash: res.hash },
        ),
        res.hash,
      );
    }
    this.guard.settle(key, res.rev);
    return { kind: "captured", amount, txHash: res.hash };
  }

  /** After a final capture: releases what is left, if the hold is still active. */
  async releaseRest(
    target: HoldTarget,
    merchant: MerchantSigner,
    captured: bigint,
  ): Promise<MerchantEvent | null> {
    return this.releaseUntilShown(merchant, target.account, target.ruleId, captured);
  }

  /** Frees what is left; `seen` as in {@link capture}: the merchant agreed to free that much. */
  async release(
    target: HoldTarget,
    merchant: MerchantSigner,
    seen: bigint,
  ): Promise<MerchantEvent | null> {
    const { account, ruleId } = target;
    const hold = await this.d.reads.getHold(account, ruleId);
    if (!hold) throw new HoldError("NOT_FOUND", msg("Hold not found on chain"));
    if (hold.merchant !== merchant.address) {
      throw new HoldError("WRONG_SIGNER", msg("Only the hold's merchant can release"));
    }
    const status = chainHoldStatus(hold, (await this.session.clock(true)).latest);
    if (status !== "active") throw new HoldError("BAD_STATE", `Hold is ${status}`);
    if (hold.captured !== seen) throw new HoldError("CHANGED", HOLD_CHANGED);
    return this.releaseUntilShown(merchant, account, ruleId, seen);
  }

  /**
   * Sends the release until the hold shows its end, however it ended; null when it was over without
   * an answer to this call (the history gets its transaction from the chain's events). A real
   * refusal is thrown at once; anything else ends in `RELEASE_AGAIN` after {@link RELEASE_WITHIN_MS}.
   * `seen`: the captured figure the merchant agreed to.
   */
  private async releaseUntilShown(
    merchant: MerchantSigner,
    account: string,
    ruleId: number,
    seen: bigint,
  ): Promise<MerchantEvent | null> {
    const until = this.now().getTime() + RELEASE_WITHIN_MS;
    const left = () => until - this.now().getTime();
    // Over: a try that is still running sends nothing more and leaves every mark alone.
    const over = { cut: false };
    const once = async (): Promise<MerchantEvent | null> => {
      const hold = await this.d.reads.getHold(account, ruleId);
      const { latest } = await this.session.clock(true);
      if (!hold || chainHoldStatus(hold, latest) !== "active") return null;
      // A smaller figure is a node that is behind: read again.
      if (hold.captured < seen) throw new HoldError("RELEASE_AGAIN", RELEASE_AGAIN);
      if (hold.captured !== seen) throw new HoldError("CHANGED", HOLD_CHANGED);
      return this.submitRelease(merchant, account, ruleId, hold.captured, () => !over.cut);
    };
    for (let tries = 1; ; tries += 1) {
      try {
        return await within(once(), left(), () => {
          over.cut = true;
        });
      } catch (e) {
        if (!mayReleaseAgain(e)) {
          // Refused because it is over already: an earlier try landed without its answer.
          if (!(e instanceof HoldError) && (await this.isOver(account, ruleId))) return null;
          throw e;
        }
        if (over.cut || tries >= RELEASE_TRIES || left() <= RELEASE_PAUSE_MS) {
          over.cut = true;
          throw new HoldError("RELEASE_AGAIN", RELEASE_AGAIN);
        }
      }
      await (this.d.sleep ?? pause)(RELEASE_PAUSE_MS);
    }
  }

  /** Whether the chain shows the hold as closed; false when it cannot be read soon. */
  private async isOver(account: string, ruleId: number): Promise<boolean> {
    const look = async () => {
      const hold = await this.d.reads.getHold(account, ruleId);
      return hold !== null && (hold.released || hold.captured >= hold.authorized);
    };
    return within(look(), LAST_LOOK_MS).catch(() => false);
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

  private async submitRelease(
    merchant: MerchantSigner,
    account: string,
    ruleId: number,
    captured: bigint,
    wanted: () => boolean,
  ): Promise<MerchantEvent> {
    const key = chainId(account, ruleId);
    const res = await this.guard.run({
      key,
      figure: captured.toString(),
      kind: "release",
      repeatable: true,
      wanted,
      sign: () => this.d.merchantCalls.release(merchant, account, ruleId),
      signer: "merchant",
    });
    this.verified.forget(key);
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
    if (wanted()) this.guard.settle(key, res.rev);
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
