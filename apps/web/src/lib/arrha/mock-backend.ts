/**
 * MockHoldBackend: an in-memory stand-in for the smart-account policy design.
 *
 * MOCK: nothing here touches Stellar. No passkey or merchant signature is
 * requested, no rule is installed, no funds move, balances are invented. It
 * exists so both personas can be built and clicked through before the
 * production contract and fee sponsor exist. It still enforces the rules the
 * on-chain policy enforces (docs/spike-results.md), so the UI gets realistic
 * errors:
 * - no capture beyond authorized - captured (sum of partials included)
 * - no capture after expiry
 * - only the hold's merchant can capture or release
 * - approval needs available balance; payer spends cannot go below held total
 *
 * State is mirrored to localStorage so the merchant tab and the guest tab of
 * the same browser see the same holds. Another browser or device does not.
 */

/* eslint-disable @typescript-eslint/require-await --
 * HoldBackend is async because the real backend talks to the chain. The mock keeps `async` on
 * every method so a validation failure arrives as a rejected promise, exactly as it will from
 * the real backend, instead of a synchronous throw. */
import {
  afterCharge,
  EARLIER_TRY,
  HOLD_CHANGED,
  LOST_ANSWER,
  RELEASE_AGAIN,
  SETTLE_MS,
} from "./sent.ts";
import {
  type Amount,
  type Balances,
  type CaptureInput,
  type CreateHoldRequestInput,
  type HoldBackend,
  HoldError,
  type HoldEvent,
  type HoldRecord,
  type ListHoldsFilter,
  type MerchantSigner,
  type PayerSigner,
  type OpenSend,
  type PendingAction,
  type TransferRecord,
  type TxResult,
} from "./types.ts";
import { msg } from "../i18n/translate.ts";

export { mockMerchantSigner } from "./mock-merchant.ts";

/** MOCK: every payer starts with this much test USDC (7 decimals), per token. */
export const MOCK_STARTING_BALANCE: Amount = 250n * 10_000_000n;

const STORAGE_KEY = "arrha.mock-backend.v2";

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

interface State {
  holds: Record<string, HoldRecord>;
  /** Outflows per `${account}|${token}`: captures and payer transfers. */
  spent: Record<string, Amount>;
  /** Next context rule id per account. Rule 0 is the account's default rule. */
  nextRuleId: Record<string, number>;
  /** Holds whose rule the payer removed: gone from the payer's list, kept for the merchant. */
  removed: Record<string, true>;
  /** Payer sends per `${account}|${token}`, oldest first. */
  transfers: Record<string, TransferRecord[]>;
  /** Actions whose answer was lost, by what they act on. Saved, so a reload does not lose them. */
  lost: Record<string, LostAct>;
  /** Sends that never landed, by account, until the reader was told. */
  failedSends: Record<string, LostAct>;
}

/** MOCK: what an action does once it "lands". Plain data, so it can land after a reload. */
type Act =
  | { kind: "approve"; holdId: string; payer: string }
  | { kind: "capture"; holdId: string; amount: Amount; final: boolean; txHash?: string }
  | { kind: "release"; holdId: string }
  | { kind: "send"; account: string; token: string; to: string; amount: Amount };

interface LostAct {
  act: Act;
  at: number;
  /** When it lands (ms), or null: never. */
  lands: number | null;
}

/**
 * MOCK: how the next answer gets lost: the action lands `ms` later or never. `partial`: a final
 * charge lands and the release after it does not, as on testnet in the airplane test of 24 Dec.
 */
export interface MockLoss {
  ms: number | null;
  partial?: boolean;
  /** With `partial`: the page learns the lost charge's transaction hash. */
  hash?: string;
  /** A final charge is answered and lands; the release after it is tried and not confirmed. */
  noRelease?: boolean;
  /** Another tab charges as much and keeps the rest held; this charge is refused outright. */
  beaten?: boolean;
}

type Clock = () => Date;

/** MOCK: how long an action pretends to be with the network. Default: no time at all. */
type Latency = () => Promise<void>;

const emptyState = (): State => ({
  holds: {},
  spent: {},
  nextRuleId: {},
  removed: {},
  transfers: {},
  lost: {},
  failedSends: {},
});

export class MockHoldBackend implements HoldBackend {
  readonly kind = "mock" as const;
  readonly isMock = true;

  private state: State = emptyState();
  private listeners = new Set<() => void>();
  /** The approval being sent now: listed as pending, as the chain backend's records are. */
  private sending: { readonly id: string; readonly at: number } | null = null;
  private readonly store: KeyValueStore | null;
  private readonly now: Clock;
  private readonly latency: Latency;
  private readonly lostAnswer: () => MockLoss | null;
  private readonly readLatency: Latency;

  constructor(
    store: KeyValueStore | null = null,
    now: Clock = () => new Date(),
    latency: Latency = () => Promise.resolve(),
    lostAnswer: () => MockLoss | null = () => null,
    readLatency: Latency = () => Promise.resolve(),
  ) {
    this.store = store;
    this.now = now;
    this.latency = latency;
    this.lostAnswer = lostAnswer;
    this.readLatency = readLatency;
    this.load();
  }

  /** Refuses while an action on the same thing may still land, as `chain/guarded-send.ts` does. */
  private refuseWhilePending(key: string): void {
    this.sweep();
    if (this.pendingAt(key) !== null) throw new HoldError("PENDING", EARLIER_TRY);
  }

  private pendingAt(key: string): PendingAction | null {
    const l = this.state.lost[key];
    if (!l || this.now().getTime() - l.at >= SETTLE_MS) return null;
    return { kind: l.act.kind, at: l.at };
  }

  /** MOCK: does `act`, or loses its answer when asked to: it lands later, or never. */
  private async answered<T>(key: string, act: Act, result: () => T): Promise<T> {
    const loss = this.lostAnswer();
    if (loss === null) {
      if (act.kind === "capture" && act.final) {
        // As on the network, a final charge is two transactions: the charge, then the release of
        // the rest. A page can read the hold between them.
        this.apply({ ...act, final: false });
        const h = this.state.holds[act.holdId];
        if (h?.status === "active") {
          this.commit();
          await this.latency();
          // Another tab may have charged meanwhile, as `chain/merchant-ops.ts` finds out too.
          const now = this.mustGet(act.holdId);
          try {
            this.refuseWhilePending(key);
            if (now.captured !== h.captured) throw new HoldError("CHANGED", HOLD_CHANGED);
          } catch (e) {
            throw afterCharge(e);
          }
          this.log(now, { kind: "released", amount: now.authorized - now.captured });
          now.status = "captured";
        }
      } else this.apply(act);
      this.commit();
      return result();
    }
    if (loss.beaten === true && act.kind === "capture") {
      this.apply({ ...act, final: false });
      this.commit();
      throw new HoldError("BAD_STATE", msg("The capture failed"));
    }
    if (loss.noRelease === true) {
      if (act.kind === "capture") this.apply({ ...act, final: false });
      this.commit();
      throw afterCharge(new HoldError("RELEASE_AGAIN", RELEASE_AGAIN));
    }
    const at = this.now().getTime();
    const lands = loss.ms === null ? null : at + loss.ms;
    this.state.lost[key] = {
      act:
        act.kind === "capture" && loss.partial
          ? { ...act, final: false, ...(loss.hash === undefined ? {} : { txHash: loss.hash }) }
          : act,
      at,
      lands,
    };
    this.commit();
    // The open page hears of it at once; after a reload the next read applies it.
    if (loss.ms !== null) setTimeout(() => this.sweep(), loss.ms + 1);
    throw new HoldError("PENDING", LOST_ANSWER, loss.hash);
  }

  async landed(txHash: string): Promise<boolean> {
    this.sweep();
    return Object.values(this.state.holds).some((h) => h.events.some((e) => e.txHash === txHash));
  }

  /** MOCK: what the chain would do. The checks were made when the action was started. */
  private apply(act: Act): void {
    if (act.kind === "send") {
      // MOCK: the real backend calls payer.signSpend(token, to, amount).
      this.addSpent(act.account, act.token, act.amount);
      (this.state.transfers[spentKey(act.account, act.token)] ??= []).push({
        to: act.to,
        amount: act.amount,
        at: this.now().toISOString(),
        txHash: `mock-${newId()}`,
      });
      return;
    }
    const h = this.state.holds[act.holdId];
    if (!h) return;
    if (act.kind === "approve") {
      // MOCK: the real backend has the payer sign the hold rule (payer.signHoldRule), sends it
      // through the relay and reads the new rule id back from the chain.
      // The mock assigns a rule id itself and asks for no signature.
      const ruleId = this.state.nextRuleId[act.payer] ?? 1;
      this.state.nextRuleId[act.payer] = ruleId + 1;
      h.payer = act.payer;
      h.ruleId = ruleId;
      h.status = "active";
      this.log(h, { kind: "approved", amount: h.authorized });
    } else if (act.kind === "capture") {
      // MOCK: the real backend builds token.transfer(payer -> merchant, amount),
      // has the merchant sign with contextRuleIds [h.ruleId], and submits it.
      h.captured += act.amount;
      this.addSpent(h.payer ?? "", h.token, act.amount);
      const txHash = act.txHash === undefined ? {} : { txHash: act.txHash };
      this.log(h, { kind: "captured", amount: act.amount, ...txHash });
      if (act.final || h.captured === h.authorized) {
        // MOCK: on chain, a non-zero remainder is freed with policy.release(account, ruleId).
        h.status = "captured";
        const rest = h.authorized - h.captured;
        if (rest > 0n) this.log(h, { kind: "released", amount: rest });
      }
    } else {
      // MOCK: the real backend submits policy.release(account, ruleId) signed by the merchant.
      h.status = "released";
      this.log(h, { kind: "released", amount: h.authorized - h.captured });
    }
  }

  /** Re-read from storage; call when another tab changed it. */
  reload(): void {
    this.load();
    this.emit();
  }

  async createHoldRequest(input: CreateHoldRequestInput): Promise<HoldRecord> {
    await this.latency();
    if (input.amount <= 0n)
      throw new HoldError("INVALID_AMOUNT", msg("Amount must be greater than zero"));
    if (input.expiresAt.getTime() <= this.now().getTime()) {
      throw new HoldError("EXPIRED", msg("Expiry must be in the future"));
    }
    const at = this.now().toISOString();
    const hold: HoldRecord = {
      id: newId(),
      merchant: input.merchant,
      merchantName: input.merchantName,
      reference: input.reference,
      token: input.token,
      payer: null,
      ruleId: null,
      authorized: input.amount,
      captured: 0n,
      expiresAt: input.expiresAt.toISOString(),
      validUntilLedger: null,
      createdAt: at,
      updatedAt: at,
      status: "requested",
      // MOCK: nothing is on chain, so nothing can be verified.
      verification: { state: "unchecked" },
      events: [{ kind: "requested", at, amount: input.amount }],
    };
    this.state.holds[hold.id] = hold;
    this.commit();
    return clone(hold);
  }

  /** The mock shares state through this browser's storage, so the id is enough. */
  shareQuery(hold: HoldRecord): string {
    return new URLSearchParams({ hold: hold.id }).toString();
  }

  async openSharedRequest(query: URLSearchParams): Promise<HoldRecord | null> {
    const id = query.get("hold");
    return id ? this.getHold(id) : null;
  }

  async getHold(holdId: string): Promise<HoldRecord | null> {
    await this.readLatency();
    this.sweep();
    const h = this.state.holds[holdId];
    return h ? this.view(h) : null;
  }

  async cancelRequest(holdId: string): Promise<HoldRecord> {
    const h = this.mustGet(holdId);
    if (h.status !== "requested") throw new HoldError("BAD_STATE", `Hold is ${h.status}`);
    this.refuseWhilePending(holdId);
    h.status = "cancelled";
    this.log(h, { kind: "cancelled" });
    this.commit();
    return clone(h);
  }

  async approveHold(holdId: string, payer: PayerSigner): Promise<HoldRecord> {
    this.sending = { id: holdId, at: this.now().getTime() };
    this.emit();
    try {
      await this.latency();
    } finally {
      this.sending = null;
    }
    const h = this.mustGet(holdId);
    if (h.status !== "requested") throw new HoldError("BAD_STATE", `Hold is ${h.status}`);
    this.refuseWhilePending(holdId);
    const bal = await this.getBalances(payer.address, h.token);
    if (bal.available < h.authorized) {
      throw new HoldError(
        "INSUFFICIENT_FUNDS",
        msg("Available balance is lower than the hold amount"),
      );
    }
    return this.answered(holdId, { kind: "approve", holdId, payer: payer.address }, () =>
      this.view(h),
    );
  }

  async declineHold(holdId: string, payer: string): Promise<HoldRecord> {
    const h = this.mustGet(holdId);
    if (h.status !== "requested") throw new HoldError("BAD_STATE", `Hold is ${h.status}`);
    this.refuseWhilePending(holdId);
    h.payer = payer;
    h.status = "declined";
    this.log(h, { kind: "declined" });
    this.commit();
    return clone(h);
  }

  async capture(
    { holdId, amount, final = true, capturedSeen }: CaptureInput,
    merchant: MerchantSigner,
  ): Promise<HoldRecord> {
    await this.latency();
    const h = this.mustGet(holdId);
    if (h.status !== "active") throw new HoldError("BAD_STATE", `Hold is ${h.status}`);
    // On chain: the rule's only signer is Delegated(merchant).
    if (merchant.address !== h.merchant)
      throw new HoldError("WRONG_SIGNER", msg("Only the hold's merchant can capture"));
    if (amount <= 0n)
      throw new HoldError("INVALID_AMOUNT", msg("Capture amount must be greater than zero"));
    if (h.captured !== capturedSeen) throw new HoldError("CHANGED", HOLD_CHANGED);
    this.refuseWhilePending(holdId);
    if (amount > h.authorized - h.captured) {
      throw new HoldError("OVER_CAPTURE", msg("Capture is larger than what the payer approved"));
    }
    return this.answered(holdId, { kind: "capture", holdId, amount, final }, () => this.view(h));
  }

  async release(
    holdId: string,
    merchant: MerchantSigner,
    capturedSeen: Amount,
  ): Promise<HoldRecord> {
    await this.latency();
    const h = this.mustGet(holdId);
    if (h.status !== "active") throw new HoldError("BAD_STATE", `Hold is ${h.status}`);
    if (merchant.address !== h.merchant)
      throw new HoldError("WRONG_SIGNER", msg("Only the hold's merchant can release"));
    if (h.captured !== capturedSeen) throw new HoldError("CHANGED", HOLD_CHANGED);
    this.refuseWhilePending(holdId);
    return this.answered(holdId, { kind: "release", holdId }, () => this.view(h));
  }

  async listHolds(filter: ListHoldsFilter = {}): Promise<HoldRecord[]> {
    await this.readLatency();
    this.sweep();
    return Object.values(this.state.holds)
      .filter((h) => (filter.payer ? h.payer === filter.payer && !this.state.removed[h.id] : true))
      .filter((h) => (filter.merchant ? h.merchant === filter.merchant : true))
      .filter((h) => (filter.status ? filter.status.includes(h.status) : true))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, filter.recent)
      .map((h) => this.view(h));
  }

  async getBalances(account: string, token: string): Promise<Balances> {
    this.sweep();
    // MOCK: invented starting balance (real: token.balance), held summed here
    // (real: policy.held_total(account)).
    const total = MOCK_STARTING_BALANCE - (this.state.spent[spentKey(account, token)] ?? 0n);
    let held = 0n;
    for (const h of Object.values(this.state.holds)) {
      if (h.payer === account && h.token === token && h.status === "active")
        held += h.authorized - h.captured;
    }
    return { total, held, available: total - held };
  }

  async payerTransfer(
    payer: PayerSigner,
    token: string,
    to: string,
    amount: Amount,
  ): Promise<TxResult> {
    await this.latency();
    if (amount <= 0n)
      throw new HoldError("INVALID_AMOUNT", msg("Amount must be greater than zero"));
    if (to === payer.address) throw new HoldError("INVALID_AMOUNT", msg("Cannot send to yourself"));
    const account = payer.address;
    this.refuseWhilePending(account);
    this.dropFailedSend(account);
    const bal = await this.getBalances(account, token);
    // On chain: the guard rejects execute(token, transfer) that leaves balance < held_total.
    if (amount > bal.available) {
      throw new HoldError(
        "INSUFFICIENT_FUNDS",
        msg("That would dip into funds held for a merchant"),
      );
    }
    return this.answered(account, { kind: "send", account, token, to, amount }, () => ({
      txHash: this.state.transfers[spentKey(account, token)]?.at(-1)?.txHash ?? "",
    }));
  }

  pendingSend(account: string): PendingAction | null {
    const pending = this.pendingAt(account);
    const act = this.state.lost[account]?.act;
    if (!pending || act?.kind !== "send") return pending;
    // It has not landed, so every send there now was there before it.
    const known = (this.state.transfers[spentKey(account, act.token)] ?? []).map((s) => s.txHash);
    return { ...pending, send: { to: act.to, amount: act.amount, known } };
  }

  openSend(account: string): OpenSend | null {
    const lost = this.state.lost[account];
    const l = lost ?? this.state.failedSends[account];
    if (l?.act.kind !== "send") return null;
    const { to, amount, token } = l.act;
    const known = (this.state.transfers[spentKey(account, token)] ?? []).map((s) => s.txHash);
    return { kind: "send", at: l.at, send: { to, amount, known }, neverLanded: !lost };
  }

  forgetSend(account: string): void {
    this.dropFailedSend(account);
    this.commit();
  }

  private dropFailedSend(account: string): void {
    this.state.failedSends = Object.fromEntries(
      Object.entries(this.state.failedSends).filter(([k]) => k !== account),
    );
  }

  async listTransfers(account: string, token: string): Promise<TransferRecord[]> {
    this.sweep();
    return [...(this.state.transfers[spentKey(account, token)] ?? [])]
      .sort((a, b) => b.at.localeCompare(a.at))
      .map((t) => ({ ...t }));
  }

  async removeClosedHold(holdId: string, payer: PayerSigner): Promise<TxResult> {
    await this.latency();
    const h = this.mustGet(holdId);
    if (h.payer !== payer.address || h.ruleId === null || this.state.removed[h.id]) {
      throw new HoldError("NOT_FOUND", msg("No hold rule of this wallet for that hold"));
    }
    // On chain the guard refuses to remove an active hold's rule (BlockedWhileHeld).
    if (h.status === "active")
      throw new HoldError("BAD_STATE", msg("An active hold cannot be removed"));
    // MOCK: the real backend has the payer sign account.remove_context_rule(ruleId).
    this.state.removed[h.id] = true;
    this.commit();
    return { txHash: `mock-${newId()}` };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // --- internals ---

  private addSpent(account: string, token: string, amount: Amount): void {
    const k = spentKey(account, token);
    this.state.spent[k] = (this.state.spent[k] ?? 0n) + amount;
  }

  private mustGet(holdId: string): HoldRecord {
    this.sweep();
    const h = this.state.holds[holdId];
    if (!h) throw new HoldError("NOT_FOUND", msg("Hold not found"));
    return h;
  }

  /** The record as listed: with an action on it that may still land. */
  private view(h: HoldRecord): HoldRecord {
    const pending =
      this.pendingAt(h.id) ??
      (this.sending?.id === h.id ? { kind: "approve" as const, at: this.sending.at } : null);
    return pending ? { ...clone(h), pending } : clone(h);
  }

  /**
   * What time did since the last read: lost actions land, and expiry is a hard stop (active or
   * requested holds past it become expired).
   */
  private sweep(): void {
    const now = this.now().getTime();
    let changed = false;
    for (const [key, l] of Object.entries(this.state.lost)) {
      const landed = l.lands !== null && l.lands <= now;
      if (!landed && now - l.at < SETTLE_MS) continue;
      if (landed) this.apply(l.act);
      else if (l.act.kind === "send") this.state.failedSends[key] = l;
      this.state.lost = Object.fromEntries(
        Object.entries(this.state.lost).filter(([k]) => k !== key),
      );
      changed = true;
    }
    for (const h of Object.values(this.state.holds)) {
      if ((h.status === "active" || h.status === "requested") && Date.parse(h.expiresAt) <= now) {
        const rest = h.authorized - h.captured;
        h.status = "expired";
        this.log(h, { kind: "expired", amount: rest }, h.expiresAt);
        changed = true;
      }
    }
    if (changed) this.commit();
  }

  private log(h: HoldRecord, e: Omit<HoldEvent, "at">, at = this.now().toISOString()): void {
    h.events.push({ ...e, at });
    h.updatedAt = at;
  }

  private commit(): void {
    this.store?.setItem(STORAGE_KEY, serialize(this.state));
    this.emit();
  }

  private emit(): void {
    for (const l of this.listeners) l();
  }

  private load(): void {
    const raw = this.store?.getItem(STORAGE_KEY);
    if (!raw) return;
    try {
      this.state = { ...emptyState(), ...deserialize(raw) };
      // Records saved before `verification` existed.
      for (const h of Object.values(this.state.holds)) {
        (h as Partial<HoldRecord>).verification ??= { state: "unchecked" };
      }
    } catch {
      this.state = emptyState();
    }
  }
}

function spentKey(account: string, token: string): string {
  return `${account}|${token}`;
}

function newId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function clone(h: HoldRecord): HoldRecord {
  return { ...h, events: h.events.map((e) => ({ ...e })) };
}

// bigint does not survive JSON; tag it.
function serialize(state: State): string {
  return JSON.stringify(state, (_k, v: unknown) =>
    typeof v === "bigint" ? { $big: v.toString() } : v,
  );
}

function deserialize(raw: string): State {
  return JSON.parse(raw, (_k, v: unknown) =>
    v && typeof v === "object" && "$big" in v && typeof v.$big === "string"
      ? BigInt((v as { $big: string }).$big)
      : v,
  ) as State;
}
