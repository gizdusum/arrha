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
 * | removeClosedHold  | payer passkey: `account.remove_context_rule(rule_id)` of a closed hold     |
 * | listTransfers     | token `transfer` events from the account, minus `hold_captured` txs        |
 *
 * The relay (`/api/relay`) pays every fee. Modules:
 * - `payer-ops.ts` approve (at most once per request) and spend, `merchant-ops.ts` verify,
 *   capture and release. Both confirm on chain before anything counts (`chain-session.ts`) and
 *   retry same-ledger rejections once (`retry.ts`); a transaction of unknown fate is never resent.
 * - `ledger-time.ts` sizes expiry in slow ledgers, so a hold ends by the time shown.
 * - `local-store.ts` keeps requests and the merchant's scan in this browser; `records.ts` turns
 *   them and the chain's holds into `HoldRecord`s; `merchant-scan.ts` finds the merchant's holds.
 *
 * Merchant and payer are usually on two devices, so a request this browser still has as
 * "requested" may have been approved elsewhere. When the chain shows a hold whose rule names the
 * request and whose merchant, token and amount are the request's, the request is marked approved
 * here (`adopt`). Expiry binds through the capture itself, which stops at the request's time.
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
  type TransferRecord,
  type OpenSend,
  type PendingAction,
  type TxResult,
} from "../types.ts";
import { closedAt } from "../closed-at.ts";
import type { BackendDeps } from "./backend-deps.ts";
import { ChainSession } from "./chain-session.ts";
import { requestIdFromRuleName } from "./encoding.ts";
import { GuardedSender } from "./guarded-send.ts";
import { MAX_HOLD_MS } from "./ledger-time.ts";
import { type HoldRef, LocalStore, type SentMark, type StoredRequest } from "./local-store.ts";
import { type HoldTarget, type MerchantEvent, MerchantOps } from "./merchant-ops.ts";
import { scanMerchantHolds } from "./merchant-scan.ts";
import { PayerOps, approvalKey, sendKey } from "./payer-ops.ts";
import type { ChainHold, OutgoingTransferEvent } from "./reader.ts";
import {
  chainId,
  chainRecord,
  holdIsOver,
  parseChainId,
  removedHoldRecord,
  requestRecord,
  unseenHoldRecord,
} from "./records.ts";
import {
  type SharedRequest,
  cleanText,
  decodeRequest,
  encodeRequest,
  newRequestId,
} from "./requests.ts";
import { afterCharge, RELEASE_WITHIN_MS, SETTLE_MS } from "../sent.ts";
import { msg } from "../../i18n/translate.ts";

export type { BackendDeps, BackendReads } from "./backend-deps.ts";
export type { KeyValueStore } from "./local-store.ts";

/** How far back the first read of a wallet's sends looks: about 7 days, RPC's event window. */
export const TRANSFER_LOOKBACK_LEDGERS = 120_960;

/** The device's clock and the network's can differ by this much. */
const CLOCK_SKEW_MS = 5 * 60_000;

/** Past this age a send is not judged: an RPC may keep the chain's events for a day only. */
const JUDGE_WITHIN_MS = 86_400_000;

const APPROVAL_ON_ITS_WAY = msg(
  "An approval may have been sent and may still land, so the request stays open until the test network shows it or rules it out.",
);

/** Merchant scans that may fail in a row (15 s apart) before the desk is told. */
export const SCAN_FAILURES_TOLERATED = 2;

/** A guest needs longer than this to approve, so a request this new is not searched for. */
const TOO_NEW_MS = 3_000;
/** How long a read of a request waits for the search; a later answer tells every screen itself. */
const LOOK_WAIT_MS = 4_000;

/** What has been read of one wallet's sends; later reads start where this one stopped. */
interface TransferScan {
  fromLedger: number;
  transfers: OutgoingTransferEvent[];
  captureTxs: Set<string>;
}

/** The hold already shows the charge, so its transaction is there at once or it is another's. */
const PROOF_WITHIN_MS = 6_000;

export class SmartAccountHoldBackend implements HoldBackend {
  readonly kind = "smart-account" as const;
  readonly isMock = false;

  private readonly d: BackendDeps;
  private readonly now: () => Date;
  private readonly local: LocalStore;
  private readonly session: ChainSession;
  private readonly guard: GuardedSender;
  private readonly payer: PayerOps;
  private readonly merchant: MerchantOps;
  private readonly listeners = new Set<() => void>();
  private readonly transferScans = new Map<string, TransferScan>();
  /** Sends the chain does not have, by account: when each was marked. */
  private readonly neverLanded = new Map<string, number>();
  /** Merchant scans that failed in a row, per merchant. */
  private readonly scanFailures = new Map<string, number>();
  /** The search for approvals running now, per merchant: when it began, or null if it failed. */
  private readonly looks = new Map<string, Promise<number | null>>();
  /** Requests past their end that a later search did not find: nothing can still land. */
  private readonly unapproved = new Set<string>();
  /** Holds named after a request here but with other terms. A hold's terms never change. */
  private readonly strangers = new Set<string>();

  constructor(deps: BackendDeps) {
    this.d = deps;
    this.now = deps.now ?? (() => new Date());
    this.local = new LocalStore(deps.store, this.now);
    this.session = new ChainSession(deps.reads, this.now);
    this.guard = new GuardedSender(deps.sender, this.session, this.local);
    this.payer = new PayerOps(deps, this.session, this.guard, this.now);
    this.merchant = new MerchantOps(deps, this.session, this.guard, this.now);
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
      return Promise.reject(
        new HoldError("INVALID_AMOUNT", msg("Amount must be greater than zero")),
      );
    }
    const ms = input.expiresAt.getTime() - this.now().getTime();
    if (ms <= 0)
      return Promise.reject(new HoldError("EXPIRED", msg("Expiry must be in the future")));
    if (ms > MAX_HOLD_MS) {
      return Promise.reject(new HoldError("BAD_STATE", msg("A hold can last at most 31 days")));
    }
    if (input.token !== this.token) {
      return Promise.reject(new HoldError("BAD_STATE", msg("Holds are in testnet USDC only")));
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
    if (!stored) throw new HoldError("NOT_FOUND", msg("Only a request made here can be shared"));
    return new URLSearchParams({ req: encodeRequest(stored.request) }).toString();
  }

  async openSharedRequest(query: URLSearchParams): Promise<HoldRecord | null> {
    const request = decodeRequest(query.get("req"));
    if (request?.token !== this.token) return null;
    // A new request tells the wallet at once: its first read may have run before the request
    // was stored, and the next poll is 15 s away (live, 22 Dec: the last result stayed on screen
    // as the current state). A link opened before is no change, so no extra reads.
    const known = this.local.request(request.id) !== undefined;
    this.local.addRequest(request);
    if (!known) this.emit();
    // The guest's side: it finds its holds in the account, not by searching the events.
    const h = await this.readHold(request.id, false);
    return h && this.withPending(h);
  }

  async cancelRequest(holdId: string): Promise<HoldRecord> {
    // The guest may have approved on their own device already: then there is a hold to release.
    // Without an answer from the chain nobody knows, so the request stays open.
    const s = this.local.request(holdId);
    if (s?.status === "requested") await this.reconcile(s, true, true);
    if (s?.status === "approved") {
      throw new HoldError(
        "BAD_STATE",
        msg("The payer has already approved this hold; release it instead"),
      );
    }
    return this.closeRequest(holdId, "cancelled", null);
  }

  async declineHold(holdId: string, payer: string): Promise<HoldRecord> {
    // The hold may be there already: approved a moment ago, here or on another device.
    const s = this.local.request(holdId);
    const hold =
      s?.status === "requested" ? await this.payer.findHoldForRequest(payer, s.request) : null;
    if (s && hold) {
      this.adopt(s, payer, hold);
      throw new HoldError(
        "BAD_STATE",
        msg("This hold is already approved, so it can no longer be declined"),
      );
    }
    return this.closeRequest(holdId, "declined", payer);
  }

  /**
   * Closes a request nobody approved. The caller read the chain just now and found no hold; while
   * an approval from this browser may still land that proves nothing, so it is refused (Android
   * retest, 24 Dec: "Nothing was held", and the hold landed).
   */
  private closeRequest(
    holdId: string,
    status: "cancelled" | "declined",
    payer: string | null,
  ): HoldRecord {
    const s = this.local.request(holdId);
    if (!s) throw new HoldError("NOT_FOUND", msg("Hold request not found"));
    if (s.status !== "requested") throw new HoldError("BAD_STATE", `Request is ${s.status}`);
    if (this.local.pending(approvalKey(holdId), "")) {
      throw new HoldError("PENDING", APPROVAL_ON_ITS_WAY);
    }
    this.local.update(s, { status, payer }, { kind: status });
    this.emit();
    return requestRecord(s);
  }

  // ------------------------------------------------------------------ payer

  async approveHold(holdId: string, payer: PayerSigner): Promise<HoldRecord> {
    const s = this.local.request(holdId);
    if (!s) throw new HoldError("NOT_FOUND", msg("Hold request not found"));
    if (s.status !== "requested") throw new HoldError("BAD_STATE", `Request is ${s.status}`);
    if (new Date(s.request.expiresAt) <= this.now()) {
      throw new HoldError("EXPIRED", msg("This request has expired"));
    }
    const { hold, txHash } = await this.telling(this.payer.approve(s.request, payer));
    this.local.update(
      s,
      { status: "approved", payer: payer.address, ruleId: hold.rule_id },
      { kind: "approved", amount: s.request.amount, ...(txHash ? { txHash } : {}) },
    );
    // The hold is on chain: from here the approval has succeeded. The record's fresh ledger
    // read only refines it, so a failed read must not turn a done approval into an error that
    // nobody sees (the request leaves the screen on `emit`). Built before `emit`, so the
    // caller's receipt comes from this result (Android QA round 2, 22 Dec).
    const done = await this.record(payer.address, hold, s, { state: "unchecked" }, true).catch(() =>
      requestRecord(s),
    );
    this.emit();
    return done;
  }

  async payerTransfer(
    payer: PayerSigner,
    token: string,
    to: string,
    amount: bigint,
  ): Promise<TxResult> {
    if (token !== this.token)
      throw new HoldError("BAD_STATE", msg("Only testnet USDC can be sent here"));
    // The sends as they are now: they settle an earlier one, and tell this one from it later.
    const sends = await this.listTransfers(payer.address, token).catch(() => null);
    const known =
      sends?.filter((s) => s.to === to && s.amount === amount).map((s) => s.txHash) ?? null;
    const res = await this.telling(this.payer.transfer(payer, token, to, amount, known));
    this.emit();
    return res;
  }

  pendingSend(account: string): PendingAction | null {
    const mark = this.local.pending(sendKey(account), "");
    if (!mark) return null;
    const { at, to, amount, known } = mark;
    if (to === undefined || amount === undefined || !known) return { kind: "send", at };
    return { kind: "send", at, send: { to, amount: BigInt(amount), known } };
  }

  openSend(account: string): OpenSend | null {
    const mark = this.unsettledSend(account);
    if (!mark?.known || mark.to === undefined || mark.amount === undefined) return null;
    const { at, to, amount, known } = mark;
    const neverLanded = this.neverLanded.get(account) === at;
    return { kind: "send", at, send: { to, amount: BigInt(amount), known }, neverLanded };
  }

  forgetSend(account: string): void {
    this.guard.settle(sendKey(account));
    this.emit();
  }

  private unsettledSend(account: string): SentMark | null {
    const mark = this.local.unsettled(sendKey(account));
    return mark && this.now().getTime() - mark.at < JUDGE_WITHIN_MS ? mark : null;
  }

  /**
   * The ledger a read must reach to rule out this account's open send, or null while it may still
   * land (or there is none). Asked for before that read.
   */
  private async ruleOutFrom(account: string): Promise<{ at: number; ledger: number } | null> {
    const mark = this.unsettledSend(account);
    if (!mark?.known || this.neverLanded.get(account) === mark.at) return null;
    if (this.now().getTime() - mark.at < SETTLE_MS) return null;
    return { at: mark.at, ledger: (await this.session.clock(true)).latest };
  }

  /** Settles a send whose answer was lost once the chain lists one like it that is new. */
  private settleSend(account: string, transfers: readonly OutgoingTransferEvent[]): void {
    const mark = this.unsettledSend(account);
    const known = mark?.known;
    if (!mark || !known) return;
    const landed = transfers.some(
      (s) =>
        s.to === mark.to &&
        s.amount.toString() === mark.amount &&
        !known.includes(s.txHash) &&
        Date.parse(s.at) >= mark.at - CLOCK_SKEW_MS,
    );
    if (landed) this.guard.settle(sendKey(account), mark.rev);
  }

  async removeClosedHold(holdId: string, payer: PayerSigner): Promise<TxResult> {
    const stored = this.local.request(holdId) ?? null;
    const where =
      stored?.payer && stored.ruleId !== null
        ? { account: stored.payer, ruleId: stored.ruleId }
        : parseChainId(holdId);
    if (!where) throw new HoldError("NOT_FOUND", msg("Hold not found"));
    if (where.account !== payer.address) {
      throw new HoldError("WRONG_SIGNER", msg("Only the payer's own wallet can remove its holds"));
    }
    const res = await this.payer.removeClosedRule(payer, where.ruleId);
    this.emit();
    return res;
  }

  async listTransfers(account: string, token: string): Promise<TransferRecord[]> {
    if (token !== this.token) throw new HoldError("BAD_STATE", msg("Unknown token"));
    let scan = this.transferScans.get(account);
    if (!scan) {
      const { latest } = await this.session.clock();
      scan = {
        fromLedger: Math.max(1, latest - TRANSFER_LOOKBACK_LEDGERS),
        transfers: [],
        captureTxs: new Set(),
      };
    }
    const ruling = await this.ruleOutFrom(account);
    // A failed read throws before anything is kept, so the next call reads the same range again.
    const res = await this.d.reads.outgoingTransfers(account, scan.fromLedger);
    const seen = new Set(scan.transfers.map((t) => `${t.txHash}|${t.to}|${String(t.amount)}`));
    const next: TransferScan = {
      fromLedger: Math.max(scan.fromLedger, res.latestLedger),
      transfers: [
        ...scan.transfers,
        ...res.transfers.filter((t) => !seen.has(`${t.txHash}|${t.to}|${String(t.amount)}`)),
      ],
      captureTxs: new Set([...scan.captureTxs, ...res.captureTxs]),
    };
    this.transferScans.set(account, next);
    this.settleSend(
      account,
      next.transfers.filter((t) => !next.captureTxs.has(t.txHash)),
    );
    if (ruling && res.latestLedger >= ruling.ledger) this.neverLanded.set(account, ruling.at);
    // The same read tells when each hold's steps happened: the holds are listed again with them.
    if (this.local.addSteps(res.steps)) this.emit();
    return next.transfers
      .filter((t) => !next.captureTxs.has(t.txHash))
      .map((t) => ({ to: t.to, amount: t.amount, at: t.at, txHash: t.txHash }))
      .sort((a, b) => b.at.localeCompare(a.at));
  }

  getBalances(account: string, token: string): Promise<Balances> {
    if (token !== this.token)
      return Promise.reject(new HoldError("BAD_STATE", msg("Unknown token")));
    return this.payer.balances(account);
  }

  // --------------------------------------------------------------- merchant

  async capture(input: CaptureInput, merchant: MerchantSigner): Promise<HoldRecord> {
    const { target, stored } = await this.locate(input.holdId);
    // Each step is logged as soon as the chain shows it, so a failed release never hides the
    // capture before it.
    const charge = await this.telling(
      this.merchant.capture(target, input.amount, input.capturedSeen, merchant),
    );
    this.log(stored, charge);
    if (input.final ?? true) {
      const released = await this.telling(
        this.merchant
          .releaseRest(target, merchant, input.capturedSeen + input.amount)
          .catch((e: unknown) => {
            throw afterCharge(e, charge.txHash);
          }),
      );
      if (released) this.log(stored, released);
    }
    return this.mustGet(input.holdId);
  }

  async release(
    holdId: string,
    merchant: MerchantSigner,
    capturedSeen: bigint,
  ): Promise<HoldRecord> {
    const { target, stored } = await this.locate(holdId, "release");
    const released = await this.telling(this.merchant.release(target, merchant, capturedSeen));
    if (released) this.log(stored, released);
    return this.mustGet(holdId);
  }

  // ---------------------------------------------------------------- listing

  async getHold(holdId: string): Promise<HoldRecord | null> {
    const h = await this.readHold(holdId, true);
    return h && this.withPending(h);
  }

  async landed(txHash: string): Promise<boolean> {
    return this.d.reads.confirmTransaction(txHash, PROOF_WITHIN_MS).then(
      () => true,
      () => false,
    );
  }

  /** Says on the record that an action on it from this browser may still land. */
  private withPending(h: HoldRecord): HoldRecord {
    const mark =
      h.status === "requested"
        ? this.local.pending(approvalKey(h.id), "")
        : h.status === "active" && h.payer !== null && h.ruleId !== null
          ? this.local.pending(chainId(h.payer, h.ruleId), h.captured.toString())
          : null;
    // A release may be sent again, so it keeps the desk waiting only while it is being tried.
    const over = mark?.kind === "release" && this.now().getTime() - mark.at >= RELEASE_WITHIN_MS;
    return mark && !over ? { ...h, pending: { kind: mark.kind ?? "capture", at: mark.at } } : h;
  }

  /** `look`: an open request is searched for on chain, as the guest may approve elsewhere. */
  private async readHold(holdId: string, look: boolean): Promise<HoldRecord | null> {
    const stored = this.local.request(holdId) ?? null;
    if (stored?.status === "requested") await this.reconcile(stored, false);
    if (stored?.status === "requested" && look) await this.lookForApproval(stored);
    if (stored && (stored.status !== "approved" || !stored.payer || stored.ruleId === null)) {
      return requestRecord(stored);
    }
    const where =
      stored?.payer && stored.ruleId !== null
        ? { account: stored.payer, ruleId: stored.ruleId }
        : parseChainId(holdId);
    if (!where) return null;
    const hold = await this.d.reads.getHold(where.account, where.ruleId);
    if (!hold) return stored?.status === "approved" ? this.missingHold(stored) : null;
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
    if (filter.recent !== undefined) records = await this.recentHolds(filter.recent);
    else if (filter.payer !== undefined) records = await this.payerHolds(filter.payer);
    else if (filter.merchant !== undefined) records = await this.merchantHolds(filter.merchant);
    else {
      records = this.local
        .requests()
        .filter((s) => s.status !== "approved")
        .map(requestRecord);
    }
    const statuses = filter.status;
    if (statuses) records = records.filter((h) => statuses.includes(h.status));
    return records
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((h) => this.withPending(h));
  }

  /** Fails as a whole when a hold cannot be read: its last state here may be out of date. */
  private async recentHolds(count: number): Promise<HoldRecord[]> {
    // A merchant scan looks for a testnet reset, but approved holds are read without one.
    if (this.local.requests().some((s) => s.status === "approved")) {
      this.local.forgetOldNetwork((await this.session.clock()).latest);
    }
    const newest = this.local
      .requests()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, count);
    return Promise.all(
      newest.map(async (s) => (await this.readHold(s.request.id, true)) ?? requestRecord(s)),
    );
  }

  private async payerHolds(payer: string): Promise<HoldRecord[]> {
    const holds = await this.d.reads.getHolds(payer);
    const onChain = await Promise.all(
      holds.map(async (hold) =>
        this.record(payer, hold, await this.payerRequest(payer, hold), {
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

  listWarning(filter: ListHoldsFilter): string | null {
    const failures = this.scanFailures.get(filter.merchant ?? "") ?? 0;
    return failures > SCAN_FAILURES_TOLERATED
      ? "New approvals cannot be read from the network right now."
      : null;
  }

  lostHolds(merchant: string): boolean {
    return this.local.lostHolds(merchant);
  }

  lostHoldsSeen(merchant: string): void {
    this.local.lostHoldsSeen(merchant);
    this.emit();
  }

  /** Scans for the merchant's holds and counts failures in a row, for {@link listWarning}. */
  private async scanMerchant(merchant: string, latest: number, strict = false): Promise<HoldRef[]> {
    const { holds, error } = await scanMerchantHolds(this.d.reads, this.local, merchant, latest);
    const failures = error === null ? 0 : (this.scanFailures.get(merchant) ?? 0) + 1;
    this.scanFailures.set(merchant, failures);
    if (strict && error !== null) {
      throw error instanceof Error ? error : new Error("The network could not be read");
    }
    if (failures === SCAN_FAILURES_TOLERATED + 1) console.warn("Hold scan keeps failing", error);
    return holds;
  }

  private async merchantHolds(merchant: string): Promise<HoldRecord[]> {
    const { latest } = await this.session.clock();
    const refs = await this.scanMerchant(merchant, latest);
    const out: HoldRecord[] = [];
    const seen = new Set<string>();
    for (const ref of refs) {
      const hold = await this.d.reads.getHold(ref.account, ref.ruleId);
      const stored =
        (ref.requestId ? this.local.request(ref.requestId) : undefined) ??
        this.local.requestFor(ref.account, ref.ruleId);
      if (!hold) {
        // The payer removed the closed hold's rule; keep this merchant's own record of it.
        const mine =
          stored?.status === "approved" &&
          stored.payer === ref.account &&
          stored.ruleId === ref.ruleId &&
          stored.request.merchant === merchant;
        if (mine && !seen.has(stored.request.id)) {
          seen.add(stored.request.id);
          out.push(await this.missingHold(stored));
        }
        continue;
      }
      if (hold.merchant !== merchant) continue;
      if (stored?.status === "requested") this.adopt(stored, ref.account, hold);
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

  /**
   * The record of an approved request whose hold `get_hold` did not return. It counts as
   * removed only with evidence: the hold is over by this browser's log or the request's
   * time, and the account's hold list, read now, does not have the rule either. Anything
   * else may be a lagging RPC, so the hold stays shown as held but unverified.
   */
  private async missingHold(stored: StoredRequest): Promise<HoldRecord> {
    const { payer, ruleId } = stored;
    if (payer === null || ruleId === null || !holdIsOver(stored, this.now())) {
      return unseenHoldRecord(stored);
    }
    let listed: boolean;
    try {
      listed = (await this.d.reads.getHolds(payer)).some((h) => h.rule_id === ruleId);
    } catch {
      return unseenHoldRecord(stored);
    }
    return listed ? unseenHoldRecord(stored) : removedHoldRecord(stored);
  }

  // ----------------------------------------------------------- reconciling

  /**
   * Marks a request approved here when `hold` is its approval made on another device: the hold
   * must be for the request's merchant, token and amount (the caller matched the rule name).
   */
  private adopt(stored: StoredRequest, account: string, hold: ChainHold): boolean {
    const r = stored.request;
    if (!answerable(stored, this.now()) || !holdMatches(r, hold)) return false;
    // The chain wins: a decline here that an approval from another device overtook never held.
    stored.events = stored.events.filter((e) => e.kind !== "declined");
    this.local.update(
      stored,
      { status: "approved", payer: account, ruleId: hold.rule_id },
      { kind: "approved", amount: r.amount },
    );
    this.emit();
    return true;
  }

  /**
   * Merchant side: looks for the request's hold among the scanned ones and adopts it. With
   * `scan`, scans the chain first when no scanned hold is its approval yet; `strict` throws
   * when that scan could not be done.
   */
  private async reconcile(stored: StoredRequest, scan: boolean, strict = false): Promise<void> {
    if ((await this.adoptScanned(stored)) === "adopted" || !scan) return;
    const { latest } = await this.session.clock();
    await this.scanMerchant(stored.request.merchant, latest, strict);
    await this.adoptScanned(stored);
  }

  /**
   * Adopts the scanned hold that is the request's approval. "unread": one names the request, but
   * the network did not return it just now. Holds with other terms are passed over: anyone who
   * saw the link can name a rule after the request.
   */
  private async adoptScanned(stored: StoredRequest): Promise<"adopted" | "unread" | "none"> {
    let unread = false;
    for (const ref of this.local.refsFor(stored.request.id)) {
      const key = `${stored.request.id} ${chainId(ref.account, ref.ruleId)}`;
      if (this.strangers.has(key)) continue;
      const hold = await this.d.reads.getHold(ref.account, ref.ruleId);
      if (!hold) unread = true;
      else if (!holdMatches(stored.request, hold)) this.strangers.add(key);
      // Another read may have adopted it meanwhile.
      else if (this.adopt(stored, ref.account, hold) || stored.status === "approved") {
        return "adopted";
      }
    }
    return unread ? "unread" : "none";
  }

  /**
   * The desk's wait for one request, on pages that read only that hold (the guided demo): the
   * guest may approve on another phone, or here with the answer lost, and only the merchant scan
   * shows it. It never throws, since the next poll tries again, and it stops for good once a
   * search that began after the last moment an approval could land found nothing.
   */
  private async lookForApproval(stored: StoredRequest): Promise<void> {
    const { id, merchant, expiresAt } = stored.request;
    const age = this.now().getTime() - Date.parse(stored.createdAt);
    if (this.unapproved.has(id) || (age >= 0 && age < TOO_NEW_MS)) return;
    const search = async () => {
      const began = await this.searchOnce(merchant);
      const found = await this.adoptScanned(stored);
      const over = Date.parse(expiresAt) + SETTLE_MS;
      if (found === "none" && began !== null && began >= over) this.unapproved.add(id);
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const enough = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, LOOK_WAIT_MS);
    });
    await Promise.race([search().catch(() => undefined), enough]);
    clearTimeout(timer);
  }

  /** One merchant scan at a time for {@link lookForApproval}: when it began, or null: it failed. */
  private searchOnce(merchant: string): Promise<number | null> {
    const running = this.looks.get(merchant);
    if (running) return running;
    const search = async () => {
      const began = this.now().getTime();
      const { latest } = await this.session.clock();
      // Not counted for `listWarning`, whose tolerance is for the list's slower pace.
      const { error } = await scanMerchantHolds(this.d.reads, this.local, merchant, latest);
      return error === null ? began : null;
    };
    const look = search().finally(() => this.looks.delete(merchant));
    this.looks.set(merchant, look);
    return look;
  }

  /** The hold a payer approved for a request this browser cancelled, if it matches the request. */
  private async cancelledHold(
    stored: StoredRequest,
  ): Promise<{ account: string; ruleId: number } | null> {
    for (const { account, ruleId } of this.local.refsFor(stored.request.id)) {
      const hold = await this.d.reads.getHold(account, ruleId);
      if (hold && holdMatches(stored.request, hold)) return { account, ruleId };
    }
    return null;
  }

  /**
   * Payer side: the local request behind one of the payer's holds. A hold approved on another
   * device is matched by its rule name, read only while some request here could still get one.
   */
  private async payerRequest(payer: string, hold: ChainHold): Promise<StoredRequest | null> {
    const known = this.local.requestFor(payer, hold.rule_id);
    if (known) return known;
    if (!this.local.requests().some((s) => answerable(s, this.now()))) return null;
    let id: string | null;
    try {
      id = requestIdFromRuleName((await this.d.reads.contextRule(payer, hold.rule_id)).name);
    } catch {
      return null; // A removed rule has no name.
    }
    const stored = id ? this.local.request(id) : undefined;
    return stored && this.adopt(stored, payer, hold) ? stored : null;
  }

  // ---------------------------------------------------------------- helpers

  private async record(
    account: string,
    hold: ChainHold,
    stored: StoredRequest | null,
    verification: HoldRecord["verification"],
    freshClock = false,
  ): Promise<HoldRecord> {
    const steps = this.local.steps(account, hold.rule_id);
    const record = chainRecord({
      account,
      hold,
      stored,
      steps,
      clock: await this.session.clock(freshClock),
      now: this.now(),
      verification,
    });
    // Dated once, close to the end, so the time shown does not move with the next read.
    const ended = record.status === "expired" ? closedAt(record) : null;
    if (ended !== null) this.local.addExpiry(account, hold.rule_id, ended);
    return record;
  }

  private async locate(
    holdId: string,
    action: "capture" | "release" = "capture",
  ): Promise<{ target: HoldTarget; stored: StoredRequest | null }> {
    let where: { account: string; ruleId: number } | null;
    let stored = this.local.request(holdId) ?? null;
    if (stored?.status === "requested") await this.reconcile(stored, true);
    // Cancelled here while the payer approved on their device: the hold may only be released.
    const cancelled = stored?.status === "cancelled" ? await this.cancelledHold(stored) : null;
    if (cancelled) {
      if (action === "release") return { target: { ...cancelled, request: null }, stored };
      throw new HoldError(
        "BAD_STATE",
        msg("This request was cancelled; the payer's hold for it can only be released"),
      );
    }
    if (stored) {
      if (stored.status !== "approved" || stored.payer === null || stored.ruleId === null) {
        throw new HoldError("BAD_STATE", `Request is ${stored.status}`);
      }
      where = { account: stored.payer, ruleId: stored.ruleId };
    } else {
      where = parseChainId(holdId);
      if (!where) throw new HoldError("NOT_FOUND", msg("Hold not found"));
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
    if (!h) throw new HoldError("NOT_FOUND", msg("Hold not found"));
    return h;
  }

  /** Tells every screen when an action ends badly: it may be pending now, or the hold changed. */
  private async telling<T>(action: Promise<T>): Promise<T> {
    try {
      return await action;
    } catch (e) {
      this.emit();
      throw e;
    }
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

/** Whether an approval of the request can still turn up: it is open, or declined on this device. */
function answerable(s: StoredRequest, now: Date): boolean {
  return (
    s.status === "requested" ||
    (s.status === "declined" && Date.parse(s.request.expiresAt) > now.getTime())
  );
}

/** Whether a hold is for the request's merchant, token and amount. */
function holdMatches(r: SharedRequest, hold: ChainHold): boolean {
  return (
    hold.merchant === r.merchant && hold.token === r.token && hold.authorized === BigInt(r.amount)
  );
}
