/**
 * The client's memory: which reference has which hold, and which signed calls may still land.
 * It lives in the integrator's database through one small interface.
 */
import { z } from "zod";
import { ArrhaClientError, errorText } from "./errors.ts";
import { RequestIdSchema } from "./request.ts";
import { ContractSchema, U32Schema } from "./schemas.ts";

/**
 * A durable string table with compare-and-set. Losing or rolling back entries loses the
 * protection against a second capture, so use your main database, not a cache. Values contain
 * signed calls until they settle: keep them as private as your other payment records.
 *
 * @example
 * ```ts
 * // create table arrha_state (key text primary key, value text not null)
 * const store: StateStore = {
 *   get: async (key) => (await sql`select value from arrha_state where key = ${key}`)[0]?.value ?? null,
 *   set: async (key, value, expected) =>
 *     (expected === null
 *       ? await sql`insert into arrha_state values (${key}, ${value}) on conflict do nothing`
 *       : await sql`update arrha_state set value = ${value} where key = ${key} and value = ${expected}`
 *     ).count === 1,
 * };
 * ```
 */
export interface StateStore {
  /** The value, or null if there is none. Must see every earlier `set` that returned true. */
  get(key: string): Promise<string | null>;
  /**
   * Atomically write `value` if the current value is exactly `expected` (null: no entry).
   * Returns whether it was written.
   */
  set(key: string, value: string, expected: string | null): Promise<boolean>;
}

/**
 * A store in this process's memory, for tests and examples. A restart forgets everything, so
 * never use it for real holds.
 *
 * @example
 * ```ts
 * const store = createMemoryStore();
 * ```
 */
export function createMemoryStore(): StateStore {
  const rows = new Map<string, string>();
  return {
    get: (key) => Promise.resolve(rows.get(key) ?? null),
    set: (key, value, expected) => {
      if ((rows.get(key) ?? null) !== expected) return Promise.resolve(false);
      rows.set(key, value);
      return Promise.resolve(true);
    },
  };
}

const BigIntText = z.string().regex(/^\d{1,40}$/);

const HoldLinkSchema = z.object({ account: ContractSchema, ruleId: U32Schema });

/** The hold a reference is tied to. */
export type HoldLink = z.infer<typeof HoldLinkSchema>;

/** `request:<reference>`: what was asked, and the hold that answered. */
export const RequestRecordSchema = z.object({
  v: z.literal(1),
  id: RequestIdSchema,
  amount: BigIntText,
  expiresAt: z.iso.datetime(),
  merchantName: z.string(),
  /** The hold must last at least to this ledger. */
  minValidUntilLedger: U32Schema,
  hold: HoldLinkSchema.nullable(),
});
export type RequestRecord = z.infer<typeof RequestRecordSchema>;

/** `id:<request id>`: the reference behind a rule name. */
export const RequestIdRecordSchema = z.object({ v: z.literal(1), reference: z.string() });

/** One capture or release. */
export const OperationSchema = z.object({
  kind: z.enum(["capture", "release"]),
  id: z.string(),
  /** Captured amount; for a release, what was given back once settled ("0" before). */
  amount: BigIntText,
  /** `hold.captured` when the call was signed. */
  capturedBefore: BigIntText,
  /** open: signed and may land; settled: seen on chain; superseded: can never land. */
  state: z.enum(["open", "settled", "superseded"]),
  /** The signed call, kept while open: a retry sends exactly these bytes again. */
  call: z.object({ func: z.string(), auth: z.array(z.string()) }).nullable(),
  /** After this ledger the signatures are void and the call can no longer land. */
  signedUntil: U32Schema,
  txHash: z.string().nullable(),
});
export type OperationRecord = z.infer<typeof OperationSchema>;

/** `hold:<account>:<rule id>`: everything done with one hold. At most one open operation. */
export const HoldJournalSchema = z.object({
  v: z.literal(1),
  reference: z.string(),
  /** Highest captured total known to be on chain; a read below it is stale. */
  captured: BigIntText,
  operations: z.array(OperationSchema),
});
export type HoldJournal = z.infer<typeof HoldJournalSchema>;

/** A record as read, with the exact text a compare-and-set needs. */
export interface Loaded<T> {
  readonly value: T;
  readonly raw: string;
}

/** Typed access to one merchant's records. */
export class Records {
  private readonly store: StateStore;
  private readonly prefix: string;

  constructor(store: StateStore, merchant: string) {
    this.store = store;
    this.prefix = `arrha:testnet:${merchant}:`;
  }

  async load<T>(schema: z.ZodType<T>, key: string): Promise<Loaded<T> | null> {
    let raw: string | null;
    try {
      raw = await this.store.get(this.prefix + key);
    } catch (e) {
      throw failed(e);
    }
    if (raw === null) return null;
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      json = undefined;
    }
    const r = schema.safeParse(json);
    if (!r.success) throw new ArrhaClientError("STORE_CORRUPT", `record ${key} does not parse`);
    return { value: r.data, raw };
  }

  /** Write `value` over `previous` (null: only if there is no record). */
  async save(key: string, value: unknown, previous: string | null): Promise<boolean> {
    try {
      const written: unknown = await this.store.set(
        this.prefix + key,
        JSON.stringify(value),
        previous,
      );
      return written === true; // a row count or an object is not a yes
    } catch (e) {
      throw failed(e);
    }
  }
}

const failed = (e: unknown): ArrhaClientError =>
  new ArrhaClientError("STORE_FAILED", `store: ${errorText(e).slice(0, 300)}`, { cause: e });
