/**
 * MockHoldBackend: an in-memory stand-in for the on-chain hold design.
 *
 * MOCK: nothing here touches Stellar. No signature is checked, no funds
 * move, balances are invented. It exists so both personas can be built and
 * clicked through before the spike picks a backend. It still enforces the
 * same rules a real backend must (no over-capture, no capture after expiry,
 * no approval beyond available balance) so the UI gets realistic errors.
 *
 * State is mirrored to localStorage so the merchant tab and the guest tab
 * of the same browser see the same holds. Another browser or device does
 * not: that needs the real backend.
 */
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
  type PayerSigner,
} from "./types.ts";

/** MOCK: every payer starts with this much test USDC (7 decimals). */
export const MOCK_STARTING_BALANCE: Amount = 500n * 10_000_000n;

const STORAGE_KEY = "arrha.mock-backend.v1";

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

interface State {
  holds: Record<string, HoldRecord>;
  /** Net amount captured from each payer (lowers their mock total). */
  spent: Record<string, Amount>;
}

type Clock = () => Date;

export class MockHoldBackend implements HoldBackend {
  readonly kind = "mock" as const;
  readonly isMock = true;

  private state: State = { holds: {}, spent: {} };
  private listeners = new Set<() => void>();

  private readonly store: KeyValueStore | null;
  private readonly now: Clock;

  constructor(store: KeyValueStore | null = null, now: Clock = () => new Date()) {
    this.store = store;
    this.now = now;
    this.load();
  }

  /** Re-read from storage; call when another tab changed it. */
  reload(): void {
    this.load();
    this.emit();
  }

  async createHoldRequest(input: CreateHoldRequestInput): Promise<HoldRecord> {
    if (input.amount <= 0n) throw new HoldError("INVALID_AMOUNT", "Amount must be greater than zero");
    if (input.expiresAt.getTime() <= this.now().getTime()) {
      throw new HoldError("EXPIRED", "Expiry must be in the future");
    }
    const at = this.now().toISOString();
    const hold: HoldRecord = {
      id: newId(),
      merchant: input.merchant,
      merchantName: input.merchantName,
      reference: input.reference,
      payer: null,
      authorized: input.amount,
      captured: 0n,
      expiresAt: input.expiresAt.toISOString(),
      createdAt: at,
      updatedAt: at,
      status: "requested",
      events: [{ kind: "requested", at, amount: input.amount }],
    };
    this.state.holds[hold.id] = hold;
    this.commit();
    return clone(hold);
  }

  async getHold(holdId: string): Promise<HoldRecord | null> {
    this.sweepExpired();
    const h = this.state.holds[holdId];
    return h ? clone(h) : null;
  }

  async approveHold(holdId: string, signer: PayerSigner): Promise<HoldRecord> {
    const h = this.mustGet(holdId);
    if (h.status !== "requested") throw new HoldError("BAD_STATE", `Hold is ${h.status}`);
    const bal = await this.getBalances(signer.address);
    if (bal.available < h.authorized) {
      throw new HoldError("INSUFFICIENT_FUNDS", "Available balance is lower than the hold amount");
    }
    // MOCK: a real backend asks `signer.signAuthEntry` to sign the hold's
    // authorization entry here. The mock records approval without a signature.
    h.payer = signer.address;
    h.status = "active";
    this.log(h, { kind: "approved", amount: h.authorized });
    this.commit();
    return clone(h);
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

  async capture({ holdId, amount, final = true }: CaptureInput): Promise<HoldRecord> {
    const h = this.mustGet(holdId);
    if (h.status !== "active") throw new HoldError("BAD_STATE", `Hold is ${h.status}`);
    if (amount <= 0n) throw new HoldError("INVALID_AMOUNT", "Capture amount must be greater than zero");
    const remaining = h.authorized - h.captured;
    if (amount > remaining) {
      throw new HoldError("OVER_CAPTURE", "Capture is larger than what the payer approved");
    }
    const payer = h.payer;
    if (!payer) throw new HoldError("BAD_STATE", "Hold has no payer");
    h.captured += amount;
    this.state.spent[payer] = (this.state.spent[payer] ?? 0n) + amount;
    this.log(h, { kind: "captured", amount });
    if (final || h.captured === h.authorized) {
      h.status = "captured";
      const rest = h.authorized - h.captured;
      if (rest > 0n) this.log(h, { kind: "released", amount: rest });
    }
    this.commit();
    return clone(h);
  }

  async release(holdId: string): Promise<HoldRecord> {
    const h = this.mustGet(holdId);
    if (h.status !== "active" && h.status !== "requested") {
      throw new HoldError("BAD_STATE", `Hold is ${h.status}`);
    }
    const rest = h.authorized - h.captured;
    h.status = "released";
    this.log(h, { kind: "released", amount: rest });
    this.commit();
    return clone(h);
  }

  async listHolds(filter: ListHoldsFilter = {}): Promise<HoldRecord[]> {
    this.sweepExpired();
    return Object.values(this.state.holds)
      .filter((h) => (filter.payer ? h.payer === filter.payer : true))
      .filter((h) => (filter.merchant ? h.merchant === filter.merchant : true))
      .filter((h) => (filter.status ? filter.status.includes(h.status) : true))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(clone);
  }

  async getBalances(account: string): Promise<Balances> {
    this.sweepExpired();
    // MOCK: invented starting balance, not read from the chain.
    const total = MOCK_STARTING_BALANCE - (this.state.spent[account] ?? 0n);
    let held = 0n;
    for (const h of Object.values(this.state.holds)) {
      if (h.payer === account && h.status === "active") held += h.authorized - h.captured;
    }
    return { total, held, available: total - held };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // --- internals ---

  private mustGet(holdId: string): HoldRecord {
    this.sweepExpired();
    const h = this.state.holds[holdId];
    if (!h) throw new HoldError("NOT_FOUND", "Hold not found");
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
      this.state = deserialize(raw);
    } catch {
      this.state = { holds: {}, spent: {} };
    }
  }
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
  return JSON.stringify(state, (_k, v: unknown) => (typeof v === "bigint" ? { $big: v.toString() } : v));
}

function deserialize(raw: string): State {
  return JSON.parse(raw, (_k, v: unknown) =>
    v && typeof v === "object" && "$big" in v && typeof (v as { $big: unknown }).$big === "string"
      ? BigInt((v as { $big: string }).$big)
      : v,
  ) as State;
}
