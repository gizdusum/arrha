/**
 * Payer actions, each signed with the payer's passkey and confirmed on chain before it counts:
 * approving a hold (a context rule with the Hold policy) and spending through `execute`.
 *
 * A request is approved at most once: before installing a hold rule, and after a failed
 * attempt whose answer may have been lost, the payer's holds are searched for the rule named
 * after the request, and an existing one is adopted.
 */
import { buildHoldRule, buildRemoveRule, buildSpend } from "@arrha/sdk";
import { formatUsdc } from "../amount.ts";
import {
  type Balances,
  HoldError,
  type HoldRuleParams,
  type PayerSigner,
  type TxResult,
} from "../types.ts";
import type { BackendDeps } from "./backend-deps.ts";
import type { ChainSession } from "./chain-session.ts";
import { holdRuleName } from "./encoding.ts";
import { holdWindow } from "./ledger-time.ts";
import type { GuardedSender } from "./guarded-send.ts";
import { type ChainHold, chainHoldStatus } from "./reader.ts";
import type { SharedRequest } from "./requests.ts";
import { fill, msg } from "../../i18n/translate.ts";

export const approvalKey = (requestId: string) => `approve:${requestId}`;
export const sendKey = (account: string) => `send:${account}`;
export const removalKey = (account: string, ruleId: number) =>
  `remove:${account}:${String(ruleId)}`;

export class PayerOps {
  private readonly d: BackendDeps;
  private readonly session: ChainSession;
  private readonly guard: GuardedSender;
  private readonly now: () => Date;
  /** Removals sent from this tab whose fate is not known yet: `account:ruleId` to hash. */
  private readonly sentRemovals = new Map<string, string>();

  constructor(d: BackendDeps, session: ChainSession, guard: GuardedSender, now: () => Date) {
    this.d = d;
    this.guard = guard;
    this.session = session;
    this.now = now;
  }

  async balances(account: string): Promise<Balances> {
    const [total, held] = await Promise.all([
      this.d.reads.balance(account),
      this.d.reads.heldTotal(account),
    ]);
    const available = total > held ? total - held : 0n;
    return { total, held, available };
  }

  /**
   * Installs the hold for `request`, or finds the one an earlier attempt installed.
   * Returns the hold as the chain shows it, and the transaction hash if this call made it.
   */
  async approve(
    request: SharedRequest,
    payer: PayerSigner,
  ): Promise<{ hold: ChainHold; txHash?: string }> {
    const earlier = await this.findHoldForRequest(payer.address, request);
    if (earlier) return { hold: earlier };
    // A second approval while the first may still land would make a second hold.
    const key = approvalKey(request.id);
    this.guard.refuse(key, "");

    const amount = BigInt(request.amount);
    const { available } = await this.balances(payer.address);
    if (available < amount) {
      throw new HoldError(
        "INSUFFICIENT_FUNDS",
        fill(msg("Available balance ({amount} USDC) is lower than the hold amount"), {
          amount: formatUsdc(available),
        }),
      );
    }
    const window = holdWindow(
      new Date(request.expiresAt),
      this.now(),
      await this.session.clock(true),
    );

    const params: HoldRuleParams = {
      token: request.token,
      merchant: request.merchant,
      amount,
      validUntilLedger: window.validUntil,
      name: holdRuleName(request.id),
    };
    // The exact call the passkey may sign; the wallet must build the same one.
    const call = buildHoldRule({
      account: payer.address,
      policy: this.d.reads.cfg.policyId,
      ...params,
    });
    let sent: { hash: string; rev: number };
    try {
      sent = await this.guard.run({
        key,
        figure: "",
        kind: "approve",
        sign: () => payer.signHoldRule(params, call),
        signer: "payer",
      });
    } catch (e) {
      // The answer may be lost while the rule landed: adopt it rather than invite a second one.
      const landed = await this.findHoldForRequest(payer.address, request).catch(() => null);
      if (!landed) throw e;
      this.guard.settle(key);
      return { hold: landed };
    }

    // The chain, not the simulation, says which hold now exists.
    const hold = await this.findHoldForRequest(payer.address, request).catch(() => null);
    if (!hold) {
      throw new HoldError(
        "PENDING",
        msg(
          "The approval was confirmed but the hold does not show yet. Refresh before trying again.",
        ),
      );
    }
    this.guard.settle(key, sent.rev);
    return { hold, txHash: sent.hash };
  }

  /**
   * Spends free funds through `account.execute`; the relay refuses direct transfers. `known`:
   * the hashes of the wallet's sends before this one, or null when they could not be read. A new
   * one like it on chain settles a send whose answer was lost (the balance does not: a charge or
   * a top-up moves it too).
   */
  async transfer(
    payer: PayerSigner,
    token: string,
    to: string,
    amount: bigint,
    known: string[] | null,
  ): Promise<TxResult> {
    if (amount <= 0n)
      throw new HoldError("INVALID_AMOUNT", msg("Amount must be greater than zero"));
    if (to === payer.address) throw new HoldError("INVALID_AMOUNT", msg("Cannot send to yourself"));
    if (!/^[GC][A-Z2-7]{55}$/.test(to)) {
      throw new HoldError("INVALID_AMOUNT", msg("That is not a Stellar address"));
    }
    const { available } = await this.balances(payer.address);
    const key = sendKey(payer.address);
    this.guard.refuse(key, "");
    if (amount > available) {
      throw new HoldError(
        "INSUFFICIENT_FUNDS",
        msg("That would dip into funds held for a merchant"),
      );
    }
    const call = buildSpend({ account: payer.address, token, to, amount });
    const { hash, rev } = await this.guard.run({
      key,
      figure: "",
      kind: "send",
      note: { to, amount: amount.toString(), ...(known ? { known } : {}) },
      sign: () => payer.signSpend(token, to, amount, call),
      signer: "payer",
    });
    this.guard.settle(key, rev);
    return { txHash: hash };
  }

  /**
   * Removes the rule of a closed hold. The chain is read first: the hold must be the payer's
   * and no longer active, and it must be gone from the chain once the removal is confirmed.
   * A removal sent earlier from this tab is polled first and never sent twice while it may
   * still land (the relay also refuses a second one for a minute); after a reload the mark of
   * `guarded-send.ts` does the same.
   */
  async removeClosedRule(payer: PayerSigner, ruleId: number): Promise<TxResult> {
    const key = `${payer.address}:${String(ruleId)}`;
    const mark = removalKey(payer.address, ruleId);
    const earlier = this.sentRemovals.get(key);
    let landed: string | null = null;
    if (earlier) {
      try {
        await this.session.confirm(earlier);
        landed = earlier;
      } catch (e) {
        // Still unknown: wait for it rather than pay for a second one.
        if (e instanceof HoldError && e.code === "PENDING") throw e;
        // It failed on chain: nothing landed, so it may be sent again below.
      }
      this.sentRemovals.delete(key);
      this.guard.settle(mark);
    }
    const hold = await this.d.reads.getHold(payer.address, ruleId);
    if (!hold && landed) return { txHash: landed };
    if (!hold) throw new HoldError("NOT_FOUND", msg("This hold is not on the chain any more"));
    const { latest } = await this.session.clock(true);
    const status = chainHoldStatus(hold, latest);
    if (status === "active") {
      throw new HoldError("BAD_STATE", msg("An active hold cannot be removed"));
    }
    const call = buildRemoveRule({ account: payer.address, ruleId });
    const res = await this.guard.run({
      key: mark,
      figure: "",
      kind: "remove",
      sign: () => payer.signRemoveRule(ruleId, call),
      signer: "payer",
      onSent: (hash) => this.sentRemovals.set(key, hash),
    });
    this.sentRemovals.delete(key);
    if (await this.d.reads.getHold(payer.address, ruleId)) {
      throw new HoldError(
        "PENDING",
        fill(
          msg(
            "The removal ({hash}) is confirmed but the hold still shows. Refresh before trying again.",
          ),
          { hash: res.hash },
        ),
      );
    }
    this.guard.settle(mark, res.rev);
    return { txHash: res.hash };
  }

  /** The payer's live hold made for `request` (matched by rule name), if there is one. */
  async findHoldForRequest(payer: string, request: SharedRequest): Promise<ChainHold | null> {
    const name = holdRuleName(request.id);
    for (const h of await this.d.reads.getHolds(payer)) {
      if (h.released || h.merchant !== request.merchant || h.token !== request.token) continue;
      if (h.authorized !== BigInt(request.amount)) continue;
      try {
        if ((await this.d.reads.contextRule(payer, h.rule_id)).name === name) return h;
      } catch {
        // Rule gone: not this request's live hold.
      }
    }
    return null;
  }
}
