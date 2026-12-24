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
import { LOST_ANSWER } from "./sent.ts";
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
});

export class MockHoldBackend implements HoldBackend {
  readonly kind = "mock" as const;
  readonly isMock = true;

  private state: State = emptyState();
  private listeners = new Set<() => void>();
  private readonly store: KeyValueStore | null;
  private readonly now: Clock;
  private readonly latency: Latency;
  private readonly lostAnswer: () => number | "never" | null;

  constructor(
    store: KeyValueStore | null = null,
    now: Clock = () => new Date(),
    latency: Latency = () => Promise.resolve(),
    lostAnswer: () => number | "never" | null = () => null,
  ) {
    this.store = store;
    this.now = now;
    this.latency = latency;
    this.lostAnswer = lostAnswer;
    this.load();
  }

  /** MOCK: loses the answer of `act` when asked to: it runs later, or never, and this throws. */
  private async answered<T>(act: () => Promise<T>): Promise<T> {
    await this.latency();
    const lost = this.lostAnswer();
    if (lost === null) return act();
    if (lost !== "never") setTimeout(() => void act(), lost);
    throw new HoldError("PENDING", LOST_ANSWER);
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
    this.sweepExpired();
    const h = this.state.holds[holdId];
    return h ? clone(h) : null;
  }

  async cancelRequest(holdId: string): Promise<HoldRecord> {
    const h = this.mustGet(holdId);
    if (h.status !== "requested") throw new HoldError("BAD_STATE", `Hold is ${h.status}`);
    h.status = "cancelled";
    this.log(h, { kind: "cancelled" });
    this.commit();
    return clone(h);
  }

  approveHold(holdId: string, payer: PayerSigner): Promise<HoldRecord> {
    return this.answered(async () => {
      const h = this.mustGet(holdId);
      if (h.status !== "requested") throw new HoldError("BAD_STATE", `Hold is ${h.status}`);
      const bal = await this.getBalances(payer.address, h.token);
      if (bal.available < h.authorized) {
        throw new HoldError(
          "INSUFFICIENT_FUNDS",
          msg("Available balance is lower than the hold amount"),
        );
      }
      // MOCK: the real backend has the payer sign the hold rule (payer.signHoldRule), sends it
      // through the relay and reads the new rule id back from the chain.
      // The mock assigns a rule id itself and asks for no signature.
      const ruleId = this.state.nextRuleId[payer.address] ?? 1;
      this.state.nextRuleId[payer.address] = ruleId + 1;
      h.payer = payer.address;
      h.ruleId = ruleId;
      h.status = "active";
      this.log(h, { kind: "approved", amount: h.authorized });
      this.commit();
      return clone(h);
    });
  }

  async declineHold(holdId: string, payer: string): Promise<HoldRecord> {
    const h = this.mustGet(holdId);
    if (h.status !== "requested") throw new HoldError("BAD_STATE", `Hold is ${h.status}`);
    h.payer = payer;
    h.status = "declined";
    this.log(h, { kind: "declined" });
    this.commit();
    return clone(h);
  }

  capture(
    { holdId, amount, final = true }: CaptureInput,
    merchant: MerchantSigner,
  ): Promise<HoldRecord> {
    return this.answered(async () => {
      const h = this.mustGet(holdId);
      if (h.status !== "active") throw new HoldError("BAD_STATE", `Hold is ${h.status}`);
      // On chain: the rule's only signer is Delegated(merchant).
      if (merchant.address !== h.merchant)
        throw new HoldError("WRONG_SIGNER", msg("Only the hold's merchant can capture"));
      if (amount <= 0n)
        throw new HoldError("INVALID_AMOUNT", msg("Capture amount must be greater than zero"));
      const remaining = h.authorized - h.captured;
      if (amount > remaining) {
        throw new HoldError("OVER_CAPTURE", msg("Capture is larger than what the payer approved"));
      }
      const payer = h.payer;
      if (!payer) throw new HoldError("BAD_STATE", msg("Hold has no payer"));
      // MOCK: the real backend builds token.transfer(payer -> merchant, amount),
      // has the merchant sign with contextRuleIds [h.ruleId], and submits it.
      h.captured += amount;
      this.addSpent(payer, h.token, amount);
      this.log(h, { kind: "captured", amount });
      if (final || h.captured === h.authorized) {
        // MOCK: on chain, a non-zero remainder is freed with policy.release(account, ruleId).
        h.status = "captured";
        const rest = h.authorized - h.captured;
        if (rest > 0n) this.log(h, { kind: "released", amount: rest });
      }
      this.commit();
      return clone(h);
    });
  }

  release(holdId: string, merchant: MerchantSigner): Promise<HoldRecord> {
    return this.answered(async () => {
      const h = this.mustGet(holdId);
      if (h.status !== "active") throw new HoldError("BAD_STATE", `Hold is ${h.status}`);
      if (merchant.address !== h.merchant)
        throw new HoldError("WRONG_SIGNER", msg("Only the hold's merchant can release"));
      // MOCK: the real backend submits policy.release(account, ruleId) signed by the merchant.
      const rest = h.authorized - h.captured;
      h.status = "released";
      this.log(h, { kind: "released", amount: rest });
      this.commit();
      return clone(h);
    });
  }

  async listHolds(filter: ListHoldsFilter = {}): Promise<HoldRecord[]> {
    this.sweepExpired();
    return Object.values(this.state.holds)
      .filter((h) => (filter.payer ? h.payer === filter.payer && !this.state.removed[h.id] : true))
      .filter((h) => (filter.merchant ? h.merchant === filter.merchant : true))
      .filter((h) => (filter.status ? filter.status.includes(h.status) : true))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(clone);
  }

  async getBalances(account: string, token: string): Promise<Balances> {
    this.sweepExpired();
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

  payerTransfer(payer: PayerSigner, token: string, to: string, amount: Amount): Promise<TxResult> {
    return this.answered(async () => {
      if (amount <= 0n)
        throw new HoldError("INVALID_AMOUNT", msg("Amount must be greater than zero"));
      if (to === payer.address)
        throw new HoldError("INVALID_AMOUNT", msg("Cannot send to yourself"));
      const bal = await this.getBalances(payer.address, token);
      // On chain: the guard rejects execute(token, transfer) that leaves balance < held_total.
      if (amount > bal.available) {
        throw new HoldError(
          "INSUFFICIENT_FUNDS",
          msg("That would dip into funds held for a merchant"),
        );
      }
      // MOCK: the real backend calls payer.signSpend(token, to, amount).
      this.addSpent(payer.address, token, amount);
      const txHash = `mock-${newId()}`;
      const k = spentKey(payer.address, token);
      (this.state.transfers[k] ??= []).push({ to, amount, at: this.now().toISOString(), txHash });
      this.commit();
      return { txHash };
    });
  }

  async listTransfers(account: string, token: string): Promise<TransferRecord[]> {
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
    this.sweepExpired();
    const h = this.state.holds[holdId];
    if (!h) throw new HoldError("NOT_FOUND", msg("Hold not found"));
    return h;
  }

  /** Expiry is a hard stop: active or requested holds past expiry become expired. */
  private sweepExpired(): void {
    const now = this.now().getTime();
    let changed = false;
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
