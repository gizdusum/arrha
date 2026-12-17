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
 * The relay (`/api/relay`) pays every fee. Payer and merchant submissions that hit the
 * same-ledger rejection are retried once in the next ledger (`retry.ts`). The merchant side
 * never shows a hold as valid, or captures against it, without {@link HoldVerifier}.
 *
 * Local state (this browser): requests this browser created or opened, and the merchant's
 * event scan position. The chain is the source of truth for every amount and status.
 */
import { formatUsdc } from "../amount.ts";
import {
  type Balances,
  type CaptureInput,
  type CreateHoldRequestInput,
  type HoldBackend,
  HoldError,
  type HoldEvent,
  type HoldRecord,
  type HoldStatus,
  type HoldVerification,
  type ListHoldsFilter,
  type MerchantSigner,
  type PayerSigner,
  type TxResult,
} from "../types.ts";
import {
  SECONDS_PER_LEDGER,
  holdRuleName,
  requestIdFromRuleName,
  validUntilLedger,
} from "./encoding.ts";
import type { SignedCall } from "./merchant.ts";
import { type ChainHold, type ChainHoldStatus, chainHoldStatus } from "./reader.ts";
import type { RelayResult } from "./relay-client.ts";
import { type SharedRequest, decodeRequest, encodeRequest, newRequestId } from "./requests.ts";
import { retryOnceNextLedger } from "./retry.ts";
import type { HoldVerifier } from "./verify.ts";

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The chain reads the backend uses (`ChainReader` implements them). */
export interface BackendReads {
  readonly cfg: { policyId: string; token: string };
  latestLedger(): Promise<number>;
  balance(account: string): Promise<bigint>;
  heldTotal(account: string): Promise<bigint>;
  getHolds(account: string): Promise<ChainHold[]>;
  getHold(account: string, ruleId: number): Promise<ChainHold | null>;
  contextRule(account: string, ruleId: number): Promise<{ name: string }>;
  holdCreatedEvents(
    filter: { merchant: string },
    startLedger: number,
  ): Promise<{ events: { account: string; ruleId: number }[]; latestLedger: number }>;
}

export interface BackendDeps {
  reads: BackendReads;
  verifier: HoldVerifier;
  merchantCalls: {
    capture(
      signer: MerchantSigner,
      account: string,
      ruleId: number,
      amount: bigint,
    ): Promise<SignedCall>;
    release(signer: MerchantSigner, account: string, ruleId: number): Promise<SignedCall>;
  };
  relay: { submit(func: string, auth: string[]): Promise<RelayResult> };
  store: KeyValueStore | null;
  now?: () => Date;
  waitForNextLedger: () => Promise<void>;
}

type RequestStatus = "requested" | "cancelled" | "declined" | "approved";

interface StoredEvent {
  kind: HoldEvent["kind"];
  at: string;
  amount?: string;
  txHash?: string;
}

interface StoredRequest {
  request: SharedRequest;
  status: RequestStatus;
  payer: string | null;
  ruleId: number | null;
  createdAt: string;
  updatedAt: string;
  /** Bumped on every change; the higher revision wins when tabs merge. */
  rev?: number;
  events: StoredEvent[];
}

interface MerchantScan {
  fromLedger: number;
  holds: { account: string; ruleId: number; requestId: string | null }[];
}

interface LocalState {
  requests: Record<string, StoredRequest>;
  scans: Record<string, MerchantScan>;
}

const STORAGE_KEY = "arrha.smart-account-backend.v1";
/** First merchant scan looks back about one day (RPC keeps about seven). */
const FIRST_SCAN_LEDGERS = 17_280;
/** How long a verification result is reused before the chain is read again. */
const VERIFY_TTL_MS = 20_000;

const chainId = (account: string, ruleId: number) => `${account}:${ruleId}`;

function parseChainId(id: string): { account: string; ruleId: number } | null {
  const m = /^(C[A-Z2-7]{55}):(\d{1,10})$/.exec(id);
  return m?.[1] && m[2] ? { account: m[1], ruleId: Number(m[2]) } : null;
}

export class SmartAccountHoldBackend implements HoldBackend {
  readonly kind = "smart-account" as const;
  readonly isMock = false;

  private readonly d: BackendDeps;
  private readonly now: () => Date;
  private state: LocalState = { requests: {}, scans: {} };
  private readonly listeners = new Set<() => void>();
  private readonly verified = new Map<string, { at: number; result: HoldVerification }>();

  constructor(deps: BackendDeps) {
    this.d = deps;
    this.now = deps.now ?? (() => new Date());
    this.load();
  }

  get token(): string {
    return this.d.reads.cfg.token;
  }

  /** Re-read local state; call when another tab changed it. */
  reload(): void {
    this.load();
    this.emit();
  }

  // ----------------------------------------------------------------- requests

  createHoldRequest(input: CreateHoldRequestInput): Promise<HoldRecord> {
    if (input.amount <= 0n) {
      return Promise.reject(new HoldError("INVALID_AMOUNT", "Amount must be greater than zero"));
    }
    if (input.expiresAt.getTime() <= this.now().getTime()) {
      return Promise.reject(new HoldError("EXPIRED", "Expiry must be in the future"));
    }
    if (input.token !== this.token) {
      return Promise.reject(new HoldError("BAD_STATE", "Holds are in testnet USDC only"));
    }
    const at = this.now().toISOString();
    const request: SharedRequest = {
      v: 1,
      id: newRequestId(),
      merchant: input.merchant,
      merchantName: input.merchantName.slice(0, 60),
      reference: input.reference.slice(0, 40),
      token: input.token,
      amount: input.amount.toString(),
      expiresAt: input.expiresAt.toISOString(),
    };
    const stored: StoredRequest = {
      request,
      status: "requested",
      payer: null,
      ruleId: null,
      createdAt: at,
      updatedAt: at,
      events: [{ kind: "requested", at, amount: request.amount }],
    };
    this.state.requests[request.id] = stored;
    this.commit();
    return Promise.resolve(this.requestRecord(stored));
  }

  shareQuery(hold: HoldRecord): string {
    const stored = this.state.requests[hold.id];
    if (!stored) throw new HoldError("NOT_FOUND", "Only a request made here can be shared");
    return new URLSearchParams({ req: encodeRequest(stored.request) }).toString();
  }

  async openSharedRequest(query: URLSearchParams): Promise<HoldRecord | null> {
    const request = decodeRequest(query.get("req"));
    if (!request) return null;
    if (request.token !== this.token) return null;
    if (!this.state.requests[request.id]) {
      const at = this.now().toISOString();
      this.state.requests[request.id] = {
        request,
        status: "requested",
        payer: null,
        ruleId: null,
        createdAt: at,
        updatedAt: at,
        events: [{ kind: "requested", at, amount: request.amount }],
      };
      this.commit();
    }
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
    const s = this.state.requests[holdId];
    if (!s) return Promise.reject(new HoldError("NOT_FOUND", "Hold request not found"));
    if (s.status !== "requested") {
      return Promise.reject(new HoldError("BAD_STATE", `Request is ${s.status}`));
    }
    const at = this.now().toISOString();
    s.status = status;
    s.payer = payer;
    s.updatedAt = at;
    s.rev = (s.rev ?? 0) + 1;
    s.events.push({ kind: status, at });
    this.commit();
    return Promise.resolve(this.requestRecord(s));
  }

  // ------------------------------------------------------------------ payer

  async approveHold(holdId: string, payer: PayerSigner): Promise<HoldRecord> {
    const s = this.state.requests[holdId];
    if (!s) throw new HoldError("NOT_FOUND", "Hold request not found");
    if (s.status !== "requested") throw new HoldError("BAD_STATE", `Request is ${s.status}`);
    const { request } = s;
    const amount = BigInt(request.amount);
    if (new Date(request.expiresAt).getTime() <= this.now().getTime()) {
      throw new HoldError("EXPIRED", "This request has expired");
    }
    const { available } = await this.getBalances(payer.address, request.token);
    if (available < amount) {
      throw new HoldError(
        "INSUFFICIENT_FUNDS",
        `Available balance (${formatUsdc(available)} USDC) is lower than the hold amount`,
      );
    }
    const latest = await this.d.reads.latestLedger();
    const validUntil = validUntilLedger(new Date(request.expiresAt), this.now(), latest);

    const res = await retryOnceNextLedger(
      () =>
        payer.addHoldRule({
          token: request.token,
          merchant: request.merchant,
          amount,
          validUntilLedger: validUntil,
          name: holdRuleName(request.id),
        }),
      this.d.waitForNextLedger,
    );

    // The chain, not the simulation, says which hold now exists.
    const hold = await this.d.reads.getHold(payer.address, res.ruleId);
    if (hold?.merchant !== request.merchant || hold.authorized !== amount) {
      throw new HoldError(
        "BAD_STATE",
        "The approval went through but the hold could not be found on chain",
      );
    }
    const at = this.now().toISOString();
    s.status = "approved";
    s.payer = payer.address;
    s.ruleId = res.ruleId;
    s.updatedAt = at;
    s.rev = (s.rev ?? 0) + 1;
    s.events.push({ kind: "approved", at, amount: request.amount, txHash: res.txHash });
    this.commit();
    return this.chainRecord(payer.address, hold, s, latest, { state: "unchecked" });
  }

  async payerTransfer(
    payer: PayerSigner,
    token: string,
    to: string,
    amount: bigint,
  ): Promise<TxResult> {
    if (token !== this.token)
      throw new HoldError("BAD_STATE", "Only testnet USDC can be sent here");
    if (amount <= 0n) throw new HoldError("INVALID_AMOUNT", "Amount must be greater than zero");
    if (to === payer.address) throw new HoldError("INVALID_AMOUNT", "Cannot send to yourself");
    if (!/^[GC][A-Z2-7]{55}$/.test(to))
      throw new HoldError("INVALID_AMOUNT", "That is not a Stellar address");
    const { available } = await this.getBalances(payer.address, token);
    if (amount > available) {
      throw new HoldError("INSUFFICIENT_FUNDS", "That would dip into funds held for a merchant");
    }
    // Through account.execute (PayerSigner.executeTransfer); the relay refuses direct transfers.
    const res = await retryOnceNextLedger(
      () => payer.executeTransfer(token, to, amount),
      this.d.waitForNextLedger,
    );
    this.emit();
    return res;
  }

  async getBalances(account: string, token: string): Promise<Balances> {
    if (token !== this.token) throw new HoldError("BAD_STATE", "Unknown token");
    const [total, held] = await Promise.all([
      this.d.reads.balance(account),
      this.d.reads.heldTotal(account),
    ]);
    const available = total > held ? total - held : 0n;
    return { total, held, available };
  }

  // --------------------------------------------------------------- merchant

  async capture(input: CaptureInput, merchant: MerchantSigner): Promise<HoldRecord> {
    const { account, ruleId, stored } = this.locate(input.holdId);
    if (input.amount <= 0n)
      throw new HoldError("INVALID_AMOUNT", "Capture amount must be greater than zero");
    const check = await this.d.verifier.verifyHold({
      account,
      ruleId,
      merchant: merchant.address,
      token: this.token,
      policyId: this.d.reads.cfg.policyId,
      ...(stored ? { amount: BigInt(stored.request.amount) } : {}),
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

    let res: RelayResult;
    try {
      res = await retryOnceNextLedger(async () => {
        const call = await this.d.merchantCalls.capture(merchant, account, ruleId, input.amount);
        return this.d.relay.submit(call.func, call.auth);
      }, this.d.waitForNextLedger);
    } catch (e) {
      throw await this.explainCaptureFailure(account, ruleId, input.amount, e);
    }
    this.logEvent(stored, { kind: "captured", amount: input.amount.toString(), txHash: res.hash });

    if (input.final ?? true) {
      const after = await this.d.reads.getHold(account, ruleId);
      const latest = await this.d.reads.latestLedger();
      if (after && chainHoldStatus(after, latest) === "active") {
        await this.submitRelease(merchant, account, ruleId, stored);
      }
    }
    return this.mustGet(input.holdId);
  }

  async release(holdId: string, merchant: MerchantSigner): Promise<HoldRecord> {
    const { account, ruleId, stored } = this.locate(holdId);
    const hold = await this.d.reads.getHold(account, ruleId);
    if (!hold) throw new HoldError("NOT_FOUND", "Hold not found on chain");
    if (hold.merchant !== merchant.address) {
      throw new HoldError("WRONG_SIGNER", "Only the hold's merchant can release");
    }
    const status = chainHoldStatus(hold, await this.d.reads.latestLedger());
    if (status !== "active") throw new HoldError("BAD_STATE", `Hold is ${status}`);
    await this.submitRelease(merchant, account, ruleId, stored);
    return this.mustGet(holdId);
  }

  private async submitRelease(
    merchant: MerchantSigner,
    account: string,
    ruleId: number,
    stored: StoredRequest | null,
  ): Promise<void> {
    const before = await this.d.reads.getHold(account, ruleId);
    const call = await this.d.merchantCalls.release(merchant, account, ruleId);
    const res = await this.d.relay.submit(call.func, call.auth);
    this.verified.delete(chainId(account, ruleId));
    const remaining = before ? before.authorized - before.captured : 0n;
    this.logEvent(stored, { kind: "released", amount: remaining.toString(), txHash: res.hash });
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
      const latest = await this.d.reads.latestLedger();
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
    return e instanceof Error ? e : new Error("The capture failed");
  }

  // ---------------------------------------------------------------- listing

  async getHold(holdId: string): Promise<HoldRecord | null> {
    const stored = this.state.requests[holdId] ?? null;
    if (
      stored &&
      (stored.payer === null || stored.ruleId === null || stored.status !== "approved")
    ) {
      return this.requestRecord(stored);
    }
    const where = stored
      ? { account: stored.payer ?? "", ruleId: stored.ruleId ?? 0 }
      : parseChainId(holdId);
    if (!where) return null;
    const [hold, latest] = await Promise.all([
      this.d.reads.getHold(where.account, where.ruleId),
      this.d.reads.latestLedger(),
    ]);
    if (!hold) return null;
    return this.chainRecord(
      where.account,
      hold,
      stored ?? this.findRequest(where.account, where.ruleId),
      latest,
      await this.verification(where.account, hold, latest),
    );
  }

  async listHolds(filter: ListHoldsFilter = {}): Promise<HoldRecord[]> {
    let records: HoldRecord[];
    if (filter.payer !== undefined) records = await this.payerHolds(filter.payer);
    else if (filter.merchant !== undefined) records = await this.merchantHolds(filter.merchant);
    else {
      records = Object.values(this.state.requests)
        .filter((s) => s.status !== "approved")
        .map((s) => this.requestRecord(s));
    }
    const statuses = filter.status;
    if (statuses) records = records.filter((h) => statuses.includes(h.status));
    return records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  private async payerHolds(payer: string): Promise<HoldRecord[]> {
    const [holds, latest] = await Promise.all([
      this.d.reads.getHolds(payer),
      this.d.reads.latestLedger(),
    ]);
    const onChain = holds.map((h) =>
      this.chainRecord(payer, h, this.findRequest(payer, h.rule_id), latest, {
        state: "unchecked",
      }),
    );
    const declined = Object.values(this.state.requests)
      .filter((s) => s.status === "declined" && s.payer === payer)
      .map((s) => this.requestRecord(s));
    return [...onChain, ...declined];
  }

  private async merchantHolds(merchant: string): Promise<HoldRecord[]> {
    const latest = await this.d.reads.latestLedger();
    const scan = await this.scanMerchant(merchant, latest);
    const out: HoldRecord[] = [];
    const seen = new Set<string>();
    for (const ref of scan.holds) {
      const hold = await this.d.reads.getHold(ref.account, ref.ruleId);
      if (hold?.merchant !== merchant) continue;
      const stored =
        (ref.requestId ? this.state.requests[ref.requestId] : undefined) ??
        this.findRequest(ref.account, ref.ruleId);
      if (stored) seen.add(stored.request.id);
      out.push(
        this.chainRecord(
          ref.account,
          hold,
          stored,
          latest,
          await this.verification(ref.account, hold, latest),
        ),
      );
    }
    for (const s of Object.values(this.state.requests)) {
      if (s.request.merchant !== merchant || seen.has(s.request.id)) continue;
      if (s.status === "approved") continue; // on chain but not indexed yet; next scan
      out.push(this.requestRecord(s));
    }
    return out;
  }

  /** Follows `hold_created` events for the merchant and remembers the holds it saw. */
  private async scanMerchant(merchant: string, latest: number): Promise<MerchantScan> {
    const scan = this.state.scans[merchant] ?? {
      fromLedger: Math.max(1, latest - FIRST_SCAN_LEDGERS),
      holds: [],
    };
    // Same-browser approvals are known before the event scan reaches them.
    for (const s of Object.values(this.state.requests)) {
      if (s.request.merchant === merchant && s.payer && s.ruleId !== null) {
        addRef(scan, s.payer, s.ruleId, s.request.id);
      }
    }
    try {
      const { events, latestLedger } = await this.d.reads.holdCreatedEvents(
        { merchant },
        scan.fromLedger,
      );
      for (const ev of events) {
        if (scan.holds.some((h) => h.account === ev.account && h.ruleId === ev.ruleId)) continue;
        let requestId: string | null = null;
        try {
          requestId = requestIdFromRuleName(
            (await this.d.reads.contextRule(ev.account, ev.ruleId)).name,
          );
        } catch {
          // A removed rule has no name; the hold record says the rest.
        }
        addRef(scan, ev.account, ev.ruleId, requestId);
      }
      scan.fromLedger = Math.max(scan.fromLedger, latestLedger);
    } catch {
      // Event scanning is best effort; known holds are still listed from their records.
    }
    this.state.scans[merchant] = scan;
    this.commit(false);
    return scan;
  }

  private async verification(
    account: string,
    hold: ChainHold,
    latest: number,
  ): Promise<HoldVerification> {
    if (chainHoldStatus(hold, latest) !== "active") return { state: "unchecked" };
    const key = chainId(account, hold.rule_id);
    const cached = this.verified.get(key);
    if (cached && this.now().getTime() - cached.at < VERIFY_TTL_MS) return cached.result;
    const stored = this.findRequest(account, hold.rule_id);
    const r = await this.d.verifier.verifyHold({
      account,
      ruleId: hold.rule_id,
      merchant: hold.merchant,
      token: this.token,
      policyId: this.d.reads.cfg.policyId,
      ...(stored ? { amount: BigInt(stored.request.amount) } : {}),
    });
    const result: HoldVerification = r.ok
      ? { state: "verified", at: this.now().toISOString() }
      : { state: "failed", reason: r.detail };
    this.verified.set(key, { at: this.now().getTime(), result });
    return result;
  }

  // ---------------------------------------------------------------- records

  private findRequest(account: string, ruleId: number): StoredRequest | null {
    return (
      Object.values(this.state.requests).find((s) => s.payer === account && s.ruleId === ruleId) ??
      null
    );
  }

  private locate(holdId: string): {
    account: string;
    ruleId: number;
    stored: StoredRequest | null;
  } {
    const stored = this.state.requests[holdId];
    if (stored) {
      if (stored.status !== "approved" || stored.payer === null || stored.ruleId === null) {
        throw new HoldError("BAD_STATE", `Request is ${stored.status}`);
      }
      return { account: stored.payer, ruleId: stored.ruleId, stored };
    }
    const where = parseChainId(holdId);
    if (!where) throw new HoldError("NOT_FOUND", "Hold not found");
    return { ...where, stored: this.findRequest(where.account, where.ruleId) };
  }

  private async mustGet(holdId: string): Promise<HoldRecord> {
    this.emit();
    const h = await this.getHold(holdId);
    if (!h) throw new HoldError("NOT_FOUND", "Hold not found");
    return h;
  }

  private logEvent(stored: StoredRequest | null, ev: Omit<StoredEvent, "at">): void {
    if (!stored) return;
    const at = this.now().toISOString();
    stored.events.push({ ...ev, at });
    stored.updatedAt = at;
    stored.rev = (stored.rev ?? 0) + 1;
    this.commit();
  }

  private requestRecord(s: StoredRequest): HoldRecord {
    const r = s.request;
    const status: HoldStatus = s.status === "approved" ? "active" : s.status;
    return {
      id: r.id,
      merchant: r.merchant,
      merchantName: r.merchantName,
      reference: r.reference,
      token: r.token,
      payer: s.payer,
      ruleId: s.ruleId,
      authorized: BigInt(r.amount),
      captured: 0n,
      expiresAt: r.expiresAt,
      validUntilLedger: null,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      status,
      verification: { state: "unchecked" },
      events: s.events.map(toEvent),
    };
  }

  /** A record from the chain's view of a hold, with names and tx hashes from a local request. */
  chainRecord(
    account: string,
    hold: ChainHold,
    stored: StoredRequest | null,
    latest: number,
    verification: HoldVerification,
  ): HoldRecord {
    const status = recordStatus(chainHoldStatus(hold, latest));
    const now = this.now();
    const estimatedExpiry = new Date(
      now.getTime() + (hold.valid_until - latest) * SECONDS_PER_LEDGER * 1000,
    ).toISOString();
    const at = stored?.updatedAt ?? now.toISOString();
    const events: HoldEvent[] = stored
      ? stored.events.map(toEvent)
      : [{ kind: "approved", at, amount: hold.authorized }];
    // Things that happened on chain but not through this browser.
    const has = (k: HoldEvent["kind"]) => events.some((e) => e.kind === k);
    if (!has("approved")) events.push({ kind: "approved", at, amount: hold.authorized });
    if (hold.captured > 0n && !has("captured"))
      events.push({ kind: "captured", at, amount: hold.captured });
    if (hold.released && !has("released")) {
      events.push({ kind: "released", at, amount: hold.authorized - hold.captured });
    }
    if (status === "expired" && !has("expired")) {
      events.push({ kind: "expired", at, amount: hold.authorized - hold.captured });
    }
    return {
      id: stored?.request.id ?? chainId(account, hold.rule_id),
      merchant: hold.merchant,
      merchantName: stored?.request.merchantName ?? "Merchant",
      reference: stored?.request.reference ?? `Hold #${hold.rule_id}`,
      token: hold.token,
      payer: account,
      ruleId: hold.rule_id,
      authorized: hold.authorized,
      captured: hold.captured,
      expiresAt: stored?.request.expiresAt ?? estimatedExpiry,
      validUntilLedger: hold.valid_until,
      createdAt: stored?.createdAt ?? at,
      updatedAt: stored?.updatedAt ?? at,
      status,
      verification,
      events,
    };
  }

  // ------------------------------------------------------------ persistence

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const l of this.listeners) l();
  }

  /**
   * Writes local state, first taking in newer changes another tab of this browser wrote (the
   * merchant console and the guest wallet can be open side by side).
   */
  private commit(notify = true): void {
    this.mergeStored();
    this.d.store?.setItem(STORAGE_KEY, JSON.stringify(this.state));
    if (notify) this.emit();
  }

  private load(): void {
    this.mergeStored();
  }

  /** Newer requests and scans from storage win; objects are updated in place. */
  private mergeStored(): void {
    const stored = readState(this.d.store);
    for (const [id, theirs] of Object.entries(stored.requests)) {
      const ours = this.state.requests[id];
      if (!ours) this.state.requests[id] = theirs;
      else if ((theirs.rev ?? 0) > (ours.rev ?? 0)) Object.assign(ours, theirs);
    }
    for (const [merchant, theirs] of Object.entries(stored.scans)) {
      const ours = this.state.scans[merchant];
      if (!ours) {
        this.state.scans[merchant] = theirs;
        continue;
      }
      for (const h of theirs.holds) addRef(ours, h.account, h.ruleId, h.requestId);
      ours.fromLedger = Math.min(ours.fromLedger, theirs.fromLedger);
    }
  }
}

function readState(store: KeyValueStore | null): LocalState {
  const raw = store?.getItem(STORAGE_KEY);
  if (!raw) return { requests: {}, scans: {} };
  try {
    const parsed = JSON.parse(raw) as Partial<LocalState>;
    return { requests: parsed.requests ?? {}, scans: parsed.scans ?? {} };
  } catch {
    return { requests: {}, scans: {} };
  }
}

function addRef(scan: MerchantScan, account: string, ruleId: number, requestId: string | null) {
  const existing = scan.holds.find((h) => h.account === account && h.ruleId === ruleId);
  if (existing) existing.requestId ??= requestId;
  else scan.holds.push({ account, ruleId, requestId });
}

function recordStatus(s: ChainHoldStatus): HoldStatus {
  return s;
}

function toEvent(e: StoredEvent): HoldEvent {
  return {
    kind: e.kind,
    at: e.at,
    ...(e.amount === undefined ? {} : { amount: BigInt(e.amount) }),
    ...(e.txHash === undefined ? {} : { txHash: e.txHash }),
  };
}
