/**
 * Following holds through the policy's events, with a cursor the caller stores. Events are
 * self-reported by accounts and prove nothing alone: they say where to look, and
 * `ArrhaMerchant.acceptHold` (or `verifyHold`) decides. Expiry has no event.
 */
import { z } from "zod";
import type { ArrhaChain, ChainEvent } from "./chain.ts";
import { TESTNET_POLICY_ID } from "./constants.ts";
import { ArrhaClientError, errorText } from "./errors.ts";
import { testnetCheck } from "./network.ts";
import { AddressSchema, ContractSchema, U32Schema, decodeReturn } from "./schemas.ts";
import { addr, sym, toB64 } from "./scval.ts";

/** What every {@link HoldEvent} carries. */
export interface HoldEventBase {
  /** Unique per event: use it to ignore a repeat after a restart. */
  readonly id: string;
  readonly ledger: number;
  readonly txHash: string;
  readonly account: string;
  readonly merchant: string;
  readonly ruleId: number;
}

/** A hold event of the Arrha policy. */
export type HoldEvent =
  | (HoldEventBase & {
      readonly type: "created";
      readonly token: string;
      readonly amount: bigint;
      readonly validUntilLedger: number;
    })
  | (HoldEventBase & {
      readonly type: "captured";
      readonly amount: bigint;
      readonly capturedTotal: bigint;
      readonly remaining: bigint;
    })
  | (HoldEventBase & { readonly type: "released"; readonly amount: bigint });

/** Where to read from: a stored cursor, or a ledger the first time. */
export type FeedPosition = { readonly cursor: string } | { readonly fromLedger: number };

/** What {@link HoldFeed.read} returns. Store `cursor` after handling `events`. */
export interface HoldEventBatch {
  readonly events: readonly HoldEvent[];
  readonly cursor: string;
  /** False if more events may be waiting right now. */
  readonly caughtUp: boolean;
}

/** Options of {@link HoldFeed.follow}. */
export interface FollowOptions {
  readonly from: FeedPosition;
  /** Wait between polls once caught up, in ms. Default 5 000. */
  readonly pollMs?: number;
  /** Stops the loop. */
  readonly signal?: AbortSignal;
  /**
   * Called for a retryable failure (an RPC outage), after which the loop goes on from the same
   * cursor. Without it such a failure is thrown. `EVENTS_GAP` is always thrown.
   */
  readonly onError?: (e: ArrhaClientError) => void;
  /** Sleep function (tests replace it). */
  readonly sleep?: (ms: number) => Promise<void>;
}

/** Reads hold events page by page. */
export interface HoldFeed {
  /** One page. */
  read(from: FeedPosition): Promise<HoldEventBatch>;
  /** Pages for as long as you keep asking. Yields empty batches too, so the cursor moves on. */
  follow(opts: FollowOptions): AsyncGenerator<HoldEventBatch, void, undefined>;
}

/** Options of {@link createHoldFeed}. */
export interface HoldFeedOptions {
  readonly chain: ArrhaChain;
  /** The merchants to follow: one, or all merchants of a payment provider. */
  readonly merchants: readonly string[];
  /** The Arrha policy. Default {@link TESTNET_POLICY_ID}. */
  readonly policy?: string;
  /** Events per page, 1 to 1000. Default 100. */
  readonly pageSize?: number;
}

const OptionsSchema = z.object({
  merchants: z.array(AddressSchema).min(1),
  policy: ContractSchema.default(TESTNET_POLICY_ID),
  pageSize: z.number().int().min(1).max(1_000).default(100),
});

/** Most topic alternatives an RPC takes in one filter. */
const MAX_TOPIC_FILTERS = 5;

const CursorSchema = z.string().regex(/^\d{1,19}-\d{1,10}$/);
const PageSchema = z.object({
  events: z.array(
    z.object({
      id: z.string().min(1),
      ledger: U32Schema,
      txHash: z.string().regex(/^[0-9a-f]{64}$/),
      contractId: ContractSchema,
      topics: z.array(z.string()),
      value: z.string(),
    }),
  ),
  cursor: CursorSchema,
  latestLedger: U32Schema,
});
const WindowSchema = z.object({ oldestLedger: U32Schema, latestLedger: U32Schema });

const CreatedSchema = z.object({
  rule_id: U32Schema,
  token: AddressSchema,
  amount: z.bigint(),
  valid_until: U32Schema,
});
const CapturedSchema = z.object({
  rule_id: U32Schema,
  amount: z.bigint(),
  captured_total: z.bigint(),
  remaining: z.bigint(),
});
const ReleasedSchema = z.object({ rule_id: U32Schema, released: z.bigint() });

/** The ledger a cursor points into (the upper half of its operation id). */
const cursorLedger = (cursor: string): number =>
  Number(BigInt(cursor.slice(0, cursor.indexOf("-"))) >> 32n);

const bad = (what: string, cause?: unknown): ArrhaClientError =>
  new ArrhaClientError("CHAIN_READ_FAILED", `events: ${what}`, { cause });

/** Decode one policy event; null for an event type this version does not know. */
function parseEvent(e: ChainEvent): HoldEvent | null {
  const must = <T>(schema: z.ZodType<T>, b64: string | undefined): T => {
    const r = b64 === undefined ? null : decodeReturn(schema, b64);
    if (r === null) throw bad(`event ${e.id} does not decode`);
    return r.value;
  };
  const name = must(z.string(), e.topics[1]);
  if (!["hold_created", "hold_captured", "hold_released"].includes(name)) return null;
  const base = {
    id: e.id,
    ledger: e.ledger,
    txHash: e.txHash,
    account: must(ContractSchema, e.topics[2]),
    merchant: must(AddressSchema, e.topics[3]),
  };
  if (name === "hold_created") {
    const b = must(CreatedSchema, e.value);
    return {
      ...base,
      type: "created",
      ruleId: b.rule_id,
      token: b.token,
      amount: b.amount,
      validUntilLedger: b.valid_until,
    };
  }
  if (name === "hold_captured") {
    const b = must(CapturedSchema, e.value);
    return {
      ...base,
      type: "captured",
      ruleId: b.rule_id,
      amount: b.amount,
      capturedTotal: b.captured_total,
      remaining: b.remaining,
    };
  }
  const b = must(ReleasedSchema, e.value);
  return { ...base, type: "released", ruleId: b.rule_id, amount: b.released };
}

/**
 * A resumable feed of `created`, `captured` and `released` events for one or more merchants.
 *
 * Store the batch's `cursor` after its events are handled: after a crash the last batch comes
 * again, so handling must tolerate repeats (`event.id`, and the client's own idempotency). An
 * RPC keeps about 7 days of events. A cursor older than that throws `EVENTS_GAP` instead of
 * silently skipping: check open references with `ArrhaMerchant.status` and start again from a
 * recent ledger.
 *
 * @example
 * ```ts
 * const feed = createHoldFeed({ chain, merchants: [merchantAddress] });
 * for await (const batch of feed.follow({ from: { cursor: await db.cursor() }, onError: log })) {
 *   for (const e of batch.events) if (e.type === "created") await merchant.acceptHold(e);
 *   await db.saveCursor(batch.cursor);
 * }
 * ```
 */
export function createHoldFeed(options: HoldFeedOptions): HoldFeed {
  const parsed = OptionsSchema.safeParse(options);
  if (!parsed.success)
    throw new ArrhaClientError(
      "INVALID_PARAMS",
      parsed.error.issues.map((i) => i.message).join("; "),
    );
  const { policy, pageSize } = parsed.data;
  const merchants = [...new Set(parsed.data.merchants)];
  const { chain } = options;
  const onTestnet = testnetCheck(chain);
  const arrha = toB64(sym("arrha"));
  // Past the RPC's limit, read every merchant's events and pick ours below.
  const topics =
    merchants.length <= MAX_TOPIC_FILTERS
      ? merchants.map((m) => [arrha, "*", "*", toB64(addr(m))])
      : [[arrha, "*", "*", "*"]];

  const read = async (from: FeedPosition): Promise<HoldEventBatch> => {
    const cursor = "cursor" in from ? from.cursor : null;
    const ledger = "cursor" in from ? null : from.fromLedger;
    if (cursor !== null ? !CursorSchema.safeParse(cursor).success : !(Number(ledger) >= 1))
      throw new ArrhaClientError("INVALID_PARAMS", "not a feed cursor or ledger");
    await onTestnet();
    const fetched = async <T>(schema: z.ZodType<T>, what: string, p: Promise<unknown>) => {
      let raw: unknown;
      try {
        raw = await p;
      } catch (e) {
        throw bad(`${what}: ${errorText(e).slice(0, 300)}`, e);
      }
      const r = schema.safeParse(raw);
      if (!r.success) throw bad(`${what}: unexpected answer`);
      return r.data;
    };
    const window = await fetched(WindowSchema, "window", chain.eventWindow());
    const start = cursor === null ? (ledger ?? 0) : cursorLedger(cursor);
    if (start < window.oldestLedger)
      throw new ArrhaClientError(
        "EVENTS_GAP",
        `ledger ${start} is gone; the RPC keeps events from ledger ${window.oldestLedger}`,
      );
    if (start > window.latestLedger) {
      // A node behind the one that served us last: nothing to read yet, and nothing lost.
      if (cursor === null) throw bad(`ledger ${start} has not closed yet`);
      return { events: [], cursor, caughtUp: true };
    }
    const page = await fetched(
      PageSchema,
      "page",
      chain.events({
        contractId: policy,
        topics,
        from: cursor === null ? { startLedger: start } : { cursor },
        limit: pageSize,
      }),
    );
    if (cursorLedger(page.cursor) < start) throw bad("the cursor went backwards");
    const events: HoldEvent[] = [];
    for (const e of page.events) {
      if (e.contractId !== policy) throw bad(`event ${e.id} is from another contract`);
      const event = parseEvent(e);
      if (event !== null && merchants.includes(event.merchant)) events.push(event);
    }
    return {
      events,
      cursor: page.cursor,
      // A full page can end inside the latest ledger; a cursor that stays put has no more.
      caughtUp:
        page.cursor === cursor ||
        (page.events.length < pageSize && cursorLedger(page.cursor) >= page.latestLedger),
    };
  };

  return {
    read,
    async *follow(opts) {
      const { signal } = opts;
      const sleep = opts.sleep ?? ((ms: number) => abortableSleep(ms, signal));
      let from = opts.from;
      while (signal?.aborted !== true) {
        let batch: HoldEventBatch | null = null;
        try {
          batch = await read(from);
        } catch (e) {
          if (!(e instanceof ArrhaClientError) || !e.retryable || opts.onError === undefined)
            throw e;
          opts.onError(e);
        }
        if (batch !== null) {
          yield batch;
          from = { cursor: batch.cursor };
        }
        if (batch?.caughtUp !== false) await sleep(opts.pollMs ?? 5_000);
      }
    },
  };
}

/** Sleep that ends early when `signal` aborts. */
function abortableSleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done);
    if (signal?.aborted === true) done();
  });
}
