/**
 * Payer actions, each signed with the payer's passkey and confirmed on chain before it counts:
 * approving a hold (a context rule with the Hold policy) and spending through `execute`.
 *
 * A request is approved at most once: before installing a hold rule, and after a failed
 * attempt whose answer may have been lost, the payer's holds are searched for the rule named
 * after the request, and an existing one is adopted.
 */
import { formatUsdc } from "../amount.ts";
import { type Balances, HoldError, type PayerSigner, type TxResult } from "../types.ts";
import type { BackendDeps } from "./backend-deps.ts";
import type { ChainSession } from "./chain-session.ts";
import { holdRuleName } from "./encoding.ts";
import { holdWindow } from "./ledger-time.ts";
import type { ChainHold } from "./reader.ts";
import type { SharedRequest } from "./requests.ts";
import { retryOnceNextLedger } from "./retry.ts";

export class PayerOps {
  private readonly d: BackendDeps;
  private readonly session: ChainSession;
  private readonly now: () => Date;

  constructor(d: BackendDeps, session: ChainSession, now: () => Date) {
    this.d = d;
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

    const amount = BigInt(request.amount);
    const { available } = await this.balances(payer.address);
    if (available < amount) {
      throw new HoldError(
        "INSUFFICIENT_FUNDS",
        `Available balance (${formatUsdc(available)} USDC) is lower than the hold amount`,
      );
    }
    const window = holdWindow(
      new Date(request.expiresAt),
      this.now(),
      await this.session.clock(true),
    );

    let res: TxResult & { ruleId: number };
    try {
      res = await retryOnceNextLedger(
        () =>
          payer.addHoldRule({
            token: request.token,
            merchant: request.merchant,
            amount,
            validUntilLedger: window.validUntil,
            name: holdRuleName(request.id),
          }),
        this.d.waitForNextLedger,
      );
      await this.session.confirm(res.txHash);
    } catch (e) {
      // The answer may be lost while the rule landed: adopt it rather than invite a second one.
      const landed = await this.findHoldForRequest(payer.address, request).catch(() => null);
      if (landed) return { hold: landed };
      throw e;
    }

    // The chain, not the simulation, says which hold now exists.
    const hold = await this.d.reads.getHold(payer.address, res.ruleId);
    if (hold?.merchant !== request.merchant || hold.authorized !== amount) {
      throw new HoldError(
        "PENDING",
        "The approval was confirmed but the hold does not show yet. Refresh before trying again.",
      );
    }
    return { hold, txHash: res.txHash };
  }

  /** Spends free funds through `account.execute`; the relay refuses direct transfers. */
  async transfer(payer: PayerSigner, token: string, to: string, amount: bigint): Promise<TxResult> {
    if (amount <= 0n) throw new HoldError("INVALID_AMOUNT", "Amount must be greater than zero");
    if (to === payer.address) throw new HoldError("INVALID_AMOUNT", "Cannot send to yourself");
    if (!/^[GC][A-Z2-7]{55}$/.test(to)) {
      throw new HoldError("INVALID_AMOUNT", "That is not a Stellar address");
    }
    const { available } = await this.balances(payer.address);
    if (amount > available) {
      throw new HoldError("INSUFFICIENT_FUNDS", "That would dip into funds held for a merchant");
    }
    const res = await retryOnceNextLedger(
      () => payer.executeTransfer(token, to, amount),
      this.d.waitForNextLedger,
    );
    await this.session.confirm(res.txHash);
    return res;
  }

  /** The payer's live hold made for `request` (matched by rule name), if there is one. */
  private async findHoldForRequest(
    payer: string,
    request: SharedRequest,
  ): Promise<ChainHold | null> {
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
