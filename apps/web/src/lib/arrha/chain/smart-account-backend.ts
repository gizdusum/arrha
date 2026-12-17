/**
 * SmartAccountHoldBackend: holds on Stellar testnet through the Arrha policy.
 *
 * | Method            | On chain                                                                   |
 * | ----------------- | -------------------------------------------------------------------------- |
 * | createHoldRequest | nothing; the request travels in the share link (`requests.ts`)            |
 * | approveHold       | payer passkey: `account.add_context_rule(CallContract(token), …, Hold{…})` |
 * | capture           | merchant: `token.transfer(account → merchant)` under the hold rule        |
 * | release           | merchant: `policy.release(account, rule_id)`                               |
 * | payerTransfer     | payer passkey: `account.execute(token, "transfer", …)`, never a direct one |
 * | getBalances       | `token.balance` and `policy.held_total`                                    |
 * | listHolds         | `policy.get_holds` (payer), `hold_created` events + `get_hold` (merchant)  |
 *
 * The relay (`/api/relay`) pays every fee. Modules:
 * - `payer-ops.ts` approve (at most once per request) and spend, `merchant-ops.ts` verify,
 *   capture and release. Both confirm on chain before anything counts (`chain-session.ts`) and
 *   retry same-ledger rejections once (`retry.ts`); a transaction of unknown fate is never resent.
 * - `ledger-time.ts` sizes expiry in slow ledgers, so a hold ends by the time shown.
 * - `local-store.ts` keeps requests and the merchant's scan in this browser; `records.ts` turns
 *   them and the chain's holds into `HoldRecord`s; `merchant-scan.ts` finds the merchant's holds.
 */
import {
  type Balances,
  type CaptureInput,
  type CreateHoldRequestInput,
  type HoldBackend,
  HoldError,
  type HoldRecord,
  type ListHoldsFilter,
  type MerchantSigner,
  type PayerSigner,
  type TxResult,
} from "../types.ts";
import type { BackendDeps } from "./backend-deps.ts";
import { ChainSession } from "./chain-session.ts";
import { MAX_HOLD_MS } from "./ledger-time.ts";
import { LocalStore, type StoredRequest } from "./local-store.ts";
import { type HoldTarget, type MerchantEvent, MerchantOps } from "./merchant-ops.ts";
import { scanMerchantHolds } from "./merchant-scan.ts";
import { PayerOps } from "./payer-ops.ts";
import type { ChainHold } from "./reader.ts";
import { chainRecord, parseChainId, requestRecord } from "./records.ts";
import {
  type SharedRequest,
  cleanText,
  decodeRequest,
  encodeRequest,
  newRequestId,
} from "./requests.ts";

export type { BackendDeps, BackendReads } from "./backend-deps.ts";
export type { KeyValueStore } from "./local-store.ts";

export class SmartAccountHoldBackend implements HoldBackend {
  readonly kind = "smart-account" as const;
  readonly isMock = false;

  private readonly d: BackendDeps;
  private readonly now: () => Date;
  private readonly local: LocalStore;
  private readonly session: ChainSession;
  private readonly payer: PayerOps;
  private readonly merchant: MerchantOps;
  private readonly listeners = new Set<() => void>();

  constructor(deps: BackendDeps) {
    this.d = deps;
    this.now = deps.now ?? (() => new Date());
    this.local = new LocalStore(deps.store, this.now);
    this.session = new ChainSession(deps.reads, this.now);
    this.payer = new PayerOps(deps, this.session, this.now);
    this.merchant = new MerchantOps(deps, this.session, this.now);
  }

  get token(): string {
    return this.d.reads.cfg.token;
  }

  /** Re-read local state; call when another tab changed it. */
  reload(): void {
    this.local.reload();
    this.emit();
  }

  // ----------------------------------------------------------------- requests

  createHoldRequest(input: CreateHoldRequestInput): Promise<HoldRecord> {
    if (input.amount <= 0n) {
      return Promise.reject(new HoldError("INVALID_AMOUNT", "Amount must be greater than zero"));
    }
    const ms = input.expiresAt.getTime() - this.now().getTime();
    if (ms <= 0) return Promise.reject(new HoldError("EXPIRED", "Expiry must be in the future"));
    if (ms > MAX_HOLD_MS) {
      return Promise.reject(new HoldError("BAD_STATE", "A hold can last at most 31 days"));
    }
    if (input.token !== this.token) {
      return Promise.reject(new HoldError("BAD_STATE", "Holds are in testnet USDC only"));
    }
    const request: SharedRequest = {
      v: 1,
      id: newRequestId(),
      merchant: input.merchant,
      merchantName: cleanText(input.merchantName, 60),
      reference: cleanText(input.reference, 40),
      token: input.token,
      amount: input.amount.toString(),
      expiresAt: input.expiresAt.toISOString(),
    };
    const s = this.local.addRequest(request);
    this.emit();
    return Promise.resolve(requestRecord(s));
  }

  shareQuery(hold: HoldRecord): string {
    const stored = this.local.request(hold.id);
    if (!stored) throw new HoldError("NOT_FOUND", "Only a request made here can be shared");
    return new URLSearchParams({ req: encodeRequest(stored.request) }).toString();
  }

  async openSharedRequest(query: URLSearchParams): Promise<HoldRecord | null> {
    const request = decodeRequest(query.get("req"));
    if (request?.token !== this.token) return null;
    this.local.addRequest(request);
    return this.getHold(request.id);
  }

  cancelRequest(holdId: string): Promise<HoldRecord> {
    return this.closeRequest(holdId, "cancelled", null);
  }

  declineHold(holdId: string, payer: string): Promise<HoldRecord> {
    return this.closeRequest(holdId, "declined", payer);
  }

  private closeRequest(
    holdId: string,
    status: "cancelled" | "declined",
    payer: string | null,
  ): Promise<HoldRecord> {
    const s = this.local.request(holdId);
    if (!s) return Promise.reject(new HoldError("NOT_FOUND", "Hold request not found"));
    if (s.status !== "requested") {
      return Promise.reject(new HoldError("BAD_STATE", `Request is ${s.status}`));
    }
    this.local.update(s, { status, payer }, { kind: status });
    this.emit();
    return Promise.resolve(requestRecord(s));
  }

  // ------------------------------------------------------------------ payer

  async approveHold(holdId: string, payer: PayerSigner): Promise<HoldRecord> {
    const s = this.local.request(holdId);
    if (!s) throw new HoldError("NOT_FOUND", "Hold request not found");
    if (s.status !== "requested") throw new HoldError("BAD_STATE", `Request is ${s.status}`);
    if (new Date(s.request.expiresAt) <= this.now()) {
      throw new HoldError("EXPIRED", "This request has expired");
    }
    const { hold, txHash } = await this.payer.approve(s.request, payer);
    this.local.update(
      s,
      { status: "approved", payer: payer.address, ruleId: hold.rule_id },
      { kind: "approved", amount: s.request.amount, ...(txHash ? { txHash } : {}) },
    );
    this.emit();
    return this.record(payer.address, hold, s, { state: "unchecked" }, true);
  }

  async payerTransfer(
    payer: PayerSigner,
    token: string,
    to: string,
    amount: bigint,
  ): Promise<TxResult> {
    if (token !== this.token)
      throw new HoldError("BAD_STATE", "Only testnet USDC can be sent here");
    const res = await this.payer.transfer(payer, token, to, amount);
    this.emit();
    return res;
  }

  getBalances(account: string, token: string): Promise<Balances> {
    if (token !== this.token) return Promise.reject(new HoldError("BAD_STATE", "Unknown token"));
    return this.payer.balances(account);
  }

  // --------------------------------------------------------------- merchant

  async capture(input: CaptureInput, merchant: MerchantSigner): Promise<HoldRecord> {
    const { target, stored } = this.locate(input.holdId);
    // Each step is logged as soon as the chain shows it, so a failed release never hides the
    // capture before it.
    this.log(stored, await this.merchant.capture(target, input.amount, merchant));
    if (input.final ?? true) {
      const released = await this.merchant.releaseRest(target, merchant);
      if (released) this.log(stored, released);
    }
    return this.mustGet(input.holdId);
  }

  async release(holdId: string, merchant: MerchantSigner): Promise<HoldRecord> {
    const { target, stored } = this.locate(holdId);
    this.log(stored, await this.merchant.release(target, merchant));
    return this.mustGet(holdId);
  }

  // ---------------------------------------------------------------- listing

  async getHold(holdId: string): Promise<HoldRecord | null> {
    const stored = this.local.request(holdId) ?? null;
    if (stored && (stored.status !== "approved" || !stored.payer || stored.ruleId === null)) {
      return requestRecord(stored);
    }
    const where =
      stored?.payer && stored.ruleId !== null
        ? { account: stored.payer, ruleId: stored.ruleId }
        : parseChainId(holdId);
    if (!where) return null;
    const hold = await this.d.reads.getHold(where.account, where.ruleId);
    if (!hold) return null;
    const s = stored ?? this.local.requestFor(where.account, where.ruleId);
    const { latest } = await this.session.clock();
    const verification = await this.merchant.verification(
      where.account,
      hold,
      latest,
      s ? BigInt(s.request.amount) : null,
    );
    return this.record(where.account, hold, s, verification);
  }

  async listHolds(filter: ListHoldsFilter = {}): Promise<HoldRecord[]> {
    let records: HoldRecord[];
    if (filter.payer !== undefined) records = await this.payerHolds(filter.payer);
    else if (filter.merchant !== undefined) records = await this.merchantHolds(filter.merchant);
    else {
      records = this.local
        .requests()
        .filter((s) => s.status !== "approved")
        .map(requestRecord);
    }
    const statuses = filter.status;
    if (statuses) records = records.filter((h) => statuses.includes(h.status));
    return records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  private async payerHolds(payer: string): Promise<HoldRecord[]> {
    const holds = await this.d.reads.getHolds(payer);
    const onChain = await Promise.all(
      holds.map((hold) =>
        this.record(payer, hold, this.local.requestFor(payer, hold.rule_id), {
          state: "unchecked",
        }),
      ),
    );
    const declined = this.local
      .requests()
      .filter((s) => s.status === "declined" && s.payer === payer)
      .map(requestRecord);
    return [...onChain, ...declined];
  }

  private async merchantHolds(merchant: string): Promise<HoldRecord[]> {
    const { latest } = await this.session.clock();
    const refs = await scanMerchantHolds(this.d.reads, this.local, merchant, latest);
    const out: HoldRecord[] = [];
    const seen = new Set<string>();
    for (const ref of refs) {
      const hold = await this.d.reads.getHold(ref.account, ref.ruleId);
      if (hold?.merchant !== merchant) continue;
      const stored =
        (ref.requestId ? this.local.request(ref.requestId) : undefined) ??
        this.local.requestFor(ref.account, ref.ruleId);
      if (stored) seen.add(stored.request.id);
      const verification = await this.merchant.verification(
        ref.account,
        hold,
        latest,
        stored ? BigInt(stored.request.amount) : null,
      );
      out.push(await this.record(ref.account, hold, stored ?? null, verification));
    }
    for (const s of this.local.requests()) {
      if (s.request.merchant !== merchant || seen.has(s.request.id)) continue;
      if (s.status === "approved") continue; // on chain but not indexed yet; next scan
      out.push(requestRecord(s));
    }
    return out;
  }

  // ---------------------------------------------------------------- helpers

  private async record(
    account: string,
    hold: ChainHold,
    stored: StoredRequest | null,
    verification: HoldRecord["verification"],
    freshClock = false,
  ): Promise<HoldRecord> {
    return chainRecord({
      account,
      hold,
      stored,
      clock: await this.session.clock(freshClock),
      now: this.now(),
      verification,
    });
  }

  private locate(holdId: string): { target: HoldTarget; stored: StoredRequest | null } {
    let where: { account: string; ruleId: number } | null;
    let stored = this.local.request(holdId) ?? null;
    if (stored) {
      if (stored.status !== "approved" || stored.payer === null || stored.ruleId === null) {
        throw new HoldError("BAD_STATE", `Request is ${stored.status}`);
      }
      where = { account: stored.payer, ruleId: stored.ruleId };
    } else {
      where = parseChainId(holdId);
      if (!where) throw new HoldError("NOT_FOUND", "Hold not found");
      stored = this.local.requestFor(where.account, where.ruleId);
    }
    const request = stored
      ? { amount: BigInt(stored.request.amount), expiresAt: new Date(stored.request.expiresAt) }
      : null;
    return { target: { ...where, request }, stored };
  }

  private async mustGet(holdId: string): Promise<HoldRecord> {
    this.emit();
    const h = await this.getHold(holdId);
    if (!h) throw new HoldError("NOT_FOUND", "Hold not found");
    return h;
  }

  private log(stored: StoredRequest | null, e: MerchantEvent): void {
    if (stored) {
      this.local.update(
        stored,
        {},
        { kind: e.kind, amount: e.amount.toString(), txHash: e.txHash },
      );
    }
    this.emit();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const l of this.listeners) l();
  }
}
