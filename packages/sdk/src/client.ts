/**
 * The merchant client: request a hold, accept the payer's approval, check, capture, release and
 * read status, all by the integrator's own reference.
 *
 * How it keeps a timeout from capturing twice. A signed call carries a nonce, so the network
 * accepts it at most once, and an expiry ledger, after which it is void. Before anything is
 * sent, the signed call is stored in the hold's journal. A retry sends the same signed call
 * again. A new one is signed only once the chain, read after the expiry ledger, shows that the
 * old one never landed. One hold has at most one open operation, so a change in its captured
 * total can be attributed.
 */
import { Networks, StrKey } from "@stellar/stellar-sdk";
import { z } from "zod";
import {
  DEFAULT_AUTH_LEDGERS,
  MAX_AUTH_LEDGERS,
  authorizeAsMerchant,
  authorizeForRule,
  type MerchantSigner,
} from "./auth.ts";
import { buildCapture, buildRelease } from "./builders.ts";
import type { ArrhaChain } from "./chain.ts";
import {
  DAY_IN_LEDGERS,
  GUARD_RULE_ID,
  MAX_HOLD_LEDGERS,
  TESTNET_FACTORY_ID,
  TESTNET_POLICY_ID,
  TESTNET_USDC_ID,
} from "./constants.ts";
import {
  ArrhaClientError,
  ChainCallError,
  SubmissionRefusedError,
  decodeArrhaError,
  errorText,
} from "./errors.ts";
import { isTestnet, testnetCheck } from "./network.ts";
import { encodeWalletRequest, newRequestId, requestIdOfRule } from "./request.ts";
import {
  AmountSchema,
  ContextRuleSchema,
  ContractSchema,
  HoldRecordSchema,
  U32Schema,
  decodeReturn,
  type HoldRecord,
} from "./schemas.ts";
import { addr, toB64, u32 } from "./scval.ts";
import {
  HoldJournalSchema,
  Records,
  RequestIdRecordSchema,
  RequestRecordSchema,
  type HoldJournal,
  type HoldLink,
  type Loaded,
  type OperationRecord,
  type RequestRecord,
  type StateStore,
} from "./store.ts";
import type { SignedCall, Submission, Submitter } from "./submitters.ts";
import {
  DEFAULT_MIN_LEDGERS_LEFT,
  verifyHold,
  type VerifiedHold,
  type VerifyReason,
} from "./verify.ts";

/** Configuration of {@link ArrhaMerchant}. Every value comes from you, never from a payer. */
export interface MerchantConfig {
  readonly chain: ArrhaChain;
  /** The merchant's address and signing function. The key itself stays outside the SDK. */
  readonly signer: MerchantSigner;
  readonly submitter: Submitter;
  /** Durable storage. All processes that sign for this merchant must share it. */
  readonly store: StateStore;
  /** Must be `Networks.TESTNET`: anything else is refused. */
  readonly networkPassphrase: string;
  /** Default {@link TESTNET_POLICY_ID}. */
  readonly policy?: string;
  /** Default {@link TESTNET_FACTORY_ID}. */
  readonly factory?: string;
  /** Default {@link TESTNET_USDC_ID}. */
  readonly token?: string;
  /** Ledgers a hold must have left to be accepted or checked. Default 120 (about 10 minutes). */
  readonly minLedgersLeft?: number;
  /**
   * Ledgers a signed call stays valid, 12 to 720. Default 60 (about 5 minutes). After an
   * unclear outcome, this is how long the hold waits before another call can be signed.
   */
  readonly authLedgers?: number;
  /** How long to wait for the submitter, in ms. Default 90 000. */
  readonly submitTimeoutMs?: number;
  /** How long to look for the result on chain after submitting, in ms. Default 30 000. */
  readonly confirmTimeoutMs?: number;
  /** Interval of that look, in ms. Default 2 000. */
  readonly pollMs?: number;
  /** Sleep function (tests replace it). */
  readonly sleep?: (ms: number) => Promise<void>;
  /** Clock in ms since the epoch (tests replace it). */
  readonly now?: () => number;
}

/** Parameters of {@link ArrhaMerchant.requestHold}. */
export interface HoldRequestParams {
  /**
   * Your reservation or payment id: 1 to 40 printable ASCII characters. The payer sees it, so
   * leave personal data out. One reference stands for one hold.
   */
  readonly reference: string;
  /** The most you may capture, in the token's smallest unit. */
  readonly amount: bigint;
  /** When you no longer need the hold; at most 31 days ahead. */
  readonly expiresAt: Date;
  /** Shown to the payer, at most 60 characters. */
  readonly merchantName: string;
}

/** A hold asked for but not approved. It guarantees nothing. */
export interface HoldRequest {
  readonly reference: string;
  /** Random id that the wallet writes into the hold, so its approval finds this request. */
  readonly id: string;
  readonly amount: bigint;
  readonly expiresAt: Date;
  /** Query string for the payer's wallet page: `https://<wallet>/wallet?${query}`. */
  readonly walletQuery: string;
}

/** An approval that was checked and tied to its reference. */
export interface AcceptedHold {
  readonly reference: string;
  readonly hold: VerifiedHold;
}

/** Parameters of {@link ArrhaMerchant.capture}. */
export interface CaptureParams {
  /**
   * Your id for this one capture, unique within the hold (`"checkout"`, `"night-1"`). Repeating
   * a call with the same id never captures twice; a new id is a new capture.
   */
  readonly id: string;
  /** In the token's smallest unit. */
  readonly amount: bigint;
}

/** A capture that is on chain. */
export interface CaptureResult {
  readonly id: string;
  readonly amount: bigint;
  /** Everything captured from the hold up to and including this capture. */
  readonly capturedTotal: bigint;
  /** Null when a retry found the capture on chain: the hold feed has its hash. */
  readonly txHash: string | null;
  /** True if an earlier call with this id had signed it: nothing new was signed now. */
  readonly alreadyDone: boolean;
}

/** After this the hold ties up nothing more. */
export interface ReleaseResult {
  /** False if there was nothing to release: fully captured, expired or removed. */
  readonly released: boolean;
  /** What went back to the payer's free balance; 0 when `released` is false. */
  readonly amount: bigint;
  readonly txHash: string | null;
}

/** An operation that may still land, or whose outcome cannot be told from the chain. */
export interface OpenOperation {
  readonly kind: "capture" | "release";
  /** Repeat the call with this id to settle it. */
  readonly id: string;
  readonly amount: bigint;
  /** After this ledger it can no longer land. */
  readonly signedUntil: number;
}

/** What {@link ArrhaMerchant.status} found. Only `active` is a hold you can rely on. */
export type HoldStatus =
  /** Requested, no approval accepted yet. */
  | { readonly state: "requested" }
  /** Passed every check of `verifyHold` just now. */
  | {
      readonly state: "active";
      readonly hold: VerifiedHold;
      readonly openOperation: OpenOperation | null;
    }
  /** Nothing more can be captured. */
  | {
      readonly state: "captured" | "released" | "expired";
      readonly amount: bigint;
      readonly captured: bigint;
      readonly validUntilLedger: number;
      readonly openOperation: OpenOperation | null;
    }
  /** The payer deleted the closed hold from the wallet. */
  | { readonly state: "removed"; readonly openOperation: OpenOperation | null }
  /** The hold did not pass `verifyHold`: do not rely on it. */
  | {
      readonly state: "refused";
      readonly reason: string;
      readonly openOperation: OpenOperation | null;
    };

/** One operation id: printable, so it is easy to find in logs. */
const OperationIdSchema = z.string().regex(/^[\x21-\x7e]{1,64}$/, "expected 1 to 64 characters");
const ReferenceSchema = z
  .string()
  .regex(/^[\x21-\x7e]([\x20-\x7e]{0,38}[\x21-\x7e])?$/, "expected 1 to 40 ASCII characters");

const ConfigSchema = z.object({
  merchant: z.string().refine((s) => StrKey.isValidEd25519PublicKey(s), "expected a G… merchant"),
  policy: ContractSchema.default(TESTNET_POLICY_ID),
  factory: ContractSchema.default(TESTNET_FACTORY_ID),
  token: ContractSchema.default(TESTNET_USDC_ID),
  minLedgersLeft: U32Schema.default(DEFAULT_MIN_LEDGERS_LEFT),
  authLedgers: z.number().int().min(12).max(MAX_AUTH_LEDGERS).default(DEFAULT_AUTH_LEDGERS),
  submitTimeoutMs: z.number().positive().default(90_000),
  confirmTimeoutMs: z.number().nonnegative().default(30_000),
  pollMs: z.number().positive().default(2_000),
});

const RequestParamsSchema = z.object({
  reference: ReferenceSchema,
  amount: AmountSchema,
  expiresAt: z.date(),
  merchantName: z
    .string()
    .min(1)
    .max(60)
    .refine((s) => !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(s), "no control characters"),
});

const LinkSchema = z.object({
  account: ContractSchema,
  ruleId: U32Schema.refine((n) => n !== GUARD_RULE_ID, { error: "rule 0 is the guard" }),
});

/**
 * Slowest seconds per ledger a wallet may plan a hold with. Wallets assume slow ledgers so that
 * a hold ends no later than the time shown (the Arrha wallet: the measured pace, at least 5 s,
 * plus 25 %). A hold shorter than this pace allows is not the one that was requested.
 */
const SLOWEST_SECONDS_PER_LEDGER = 8;
const MAX_HOLD_MS = (MAX_HOLD_LEDGERS / DAY_IN_LEDGERS) * 86_400_000;

/** Attempts to win a compare-and-set before giving up. */
const STORE_ATTEMPTS = 8;

const RELEASE_ID = "release";

/** What a failed read or reads from different ledgers can cause, and how often to look again. */
const MAYBE_STALE: ReadonlySet<VerifyReason> = new Set<VerifyReason>([
  "READ_FAILED",
  "INCONSISTENT_READS",
  "HOLD_NOT_FOUND",
  "RULE_NOT_FOUND",
  "UNEXPECTED_RULE",
  "BALANCE_BELOW_HELD",
]);
const VERIFY_AGAIN = 3;

const SubmissionSchema = z.object({ hash: z.string(), status: z.enum(["confirmed", "pending"]) });

function valid<T>(schema: z.ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  if (!r.success)
    throw new ArrhaClientError(
      "INVALID_PARAMS",
      r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
    );
  return r.data;
}

const requestKey = (reference: string) => `request:${reference}`;
const idKey = (id: string) => `id:${id}`;
const holdKey = (l: HoldLink) => `hold:${l.account}:${l.ruleId}`;
const same = (a: HoldLink, b: HoldLink) => a.account === b.account && a.ruleId === b.ruleId;

/** The policy's record of a hold (null: deleted) and the ledger it was read at. */
interface HoldState {
  readonly hold: HoldRecord | null;
  readonly ledger: number;
}

/** Whether an open operation landed, still may, never can, or cannot be told. */
function fate(op: OperationRecord, { hold, ledger }: HoldState): "landed" | "open" | "dead" | "?" {
  if (op.kind === "release") {
    if (hold === null) return "dead"; // only a closed hold can be deleted: nothing is held
    if (hold.released) return "landed";
    const closed = hold.captured >= hold.authorized || ledger > hold.valid_until;
    return closed || ledger > op.signedUntil ? "dead" : "open";
  }
  if (hold === null) return "?";
  const before = BigInt(op.capturedBefore);
  if (hold.captured === before + BigInt(op.amount)) return "landed";
  if (hold.captured < before) return "open"; // a node behind the one that served us last
  if (hold.captured > before) return "?";
  const over = hold.released || ledger > hold.valid_until || ledger > op.signedUntil;
  return over ? "dead" : "open";
}

const openOf = (j: HoldJournal): OperationRecord | undefined =>
  j.operations.find((o) => o.state === "open");

const isOp = (kind: OperationRecord["kind"], id: string) => (o: OperationRecord) =>
  o.kind === kind && o.id === id;

/** `j` with `op` in place of the operation of the same kind and id, or added. */
function withOp(j: HoldJournal, op: OperationRecord, captured = j.captured): HoldJournal {
  const others = j.operations.filter((o) => !isOp(op.kind, op.id)(o));
  return { ...j, captured, operations: [...others, op] };
}

/**
 * A merchant's holds, by reference. Every method can be repeated after any failure: with the
 * same ids it continues where the last call stopped. Everything it throws about chain, store
 * and operations is an {@link ArrhaClientError} with a stable `code`.
 *
 * The contracts enforce the hold. This client adds the merchant's side: it never reports a hold
 * as good without a full `verifyHold`, and never signs a second capture while the first could
 * still land. That holds as long as every process signing with this merchant's key shares one
 * durable `store`.
 *
 * @example
 * ```ts
 * const merchant = new ArrhaMerchant({ chain, signer, submitter, store,
 *   networkPassphrase: Networks.TESTNET });
 * const request = await merchant.requestHold({ reference: "BOOKING-1", amount: 200_0000000n,
 *   expiresAt: checkoutDay, merchantName: "Hotel Pera" });
 * // The payer approves in the wallet; the hold feed reports it.
 * const accepted = await merchant.acceptHold({ account, ruleId });
 * await merchant.capture("BOOKING-1", { id: "checkout", amount: 140_0000000n });
 * await merchant.release("BOOKING-1");
 * ```
 */
export class ArrhaMerchant {
  /** The merchant's address. */
  readonly address: string;
  private readonly d: MerchantConfig;
  private readonly c: z.output<typeof ConfigSchema>;
  private readonly records: Records;
  private readonly onTestnet: () => Promise<void>;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(config: MerchantConfig) {
    if (!isTestnet(config.networkPassphrase))
      throw new ArrhaClientError("NETWORK_NOT_ALLOWED", "Arrha runs on Stellar testnet only");
    this.d = config;
    this.c = valid(ConfigSchema, { ...config, merchant: config.signer.address });
    this.address = this.c.merchant;
    this.records = new Records(config.store, this.address);
    this.onTestnet = testnetCheck(config.chain);
    this.now = config.now ?? Date.now;
    this.sleep = config.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /**
   * Store a request and get the link query the payer opens. Repeating it with the same values
   * returns the same request; other values under a used reference are `REFERENCE_CONFLICT`.
   */
  async requestHold(params: HoldRequestParams): Promise<HoldRequest> {
    const p = valid(RequestParamsSchema, params);
    await this.onTestnet();
    const { reference } = p;
    let found = await this.records.load(RequestRecordSchema, requestKey(reference));
    if (found === null) {
      const ms = p.expiresAt.getTime() - this.now();
      if (ms <= 0 || ms > MAX_HOLD_MS)
        throw new ArrhaClientError("INVALID_PARAMS", "expiresAt must be within the next 31 days");
      const record: RequestRecord = {
        v: 1,
        id: newRequestId(),
        amount: p.amount.toString(),
        expiresAt: p.expiresAt.toISOString(),
        merchantName: p.merchantName,
        minValidUntilLedger:
          (await this.latestLedger()) + Math.floor(ms / 1000 / SLOWEST_SECONDS_PER_LEDGER),
        hold: null,
      };
      // The id first: if we stop in between, an id without a request matches nothing.
      if (!(await this.records.save(idKey(record.id), { v: 1, reference }, null)))
        throw new ArrhaClientError("STORE_FAILED", "the request id is taken; try again");
      await this.records.save(requestKey(reference), record, null);
      found = await this.records.load(RequestRecordSchema, requestKey(reference));
      if (found === null) throw new ArrhaClientError("STORE_FAILED", "the request was not stored");
    }
    const r = found.value;
    if (
      r.amount !== p.amount.toString() ||
      r.expiresAt !== p.expiresAt.toISOString() ||
      r.merchantName !== p.merchantName
    )
      throw new ArrhaClientError(
        "REFERENCE_CONFLICT",
        `${reference} was requested with another amount, expiry or name`,
      );
    const req = encodeWalletRequest({
      ...p,
      id: r.id,
      merchant: this.address,
      token: this.c.token,
    });
    return {
      reference,
      id: r.id,
      amount: p.amount,
      expiresAt: p.expiresAt,
      walletQuery: `req=${req}`,
    };
  }

  /**
   * Check a payer's approval and tie it to its request. Pass a `created` event of the hold feed
   * or the ids a payer sent you. The request is found through the id the wallet wrote into the
   * hold, and the hold must pass `verifyHold`, be unused, and have the requested amount and
   * length. Returns null for a genuine hold that answers no request of this store.
   *
   * Anyone can make a contract that reports fake holds, so in a feed loop expect errors with
   * `retryable: false` here, log them and go on.
   */
  async acceptHold(approval: { account: string; ruleId: number }): Promise<AcceptedHold | null> {
    const link = valid(LinkSchema, approval);
    await this.onTestnet();
    // First: only a genuine wallet's own answers (the rule name below) mean anything.
    const hold = await this.verified(link, this.c.minLedgersLeft);
    const known = await this.records.load(HoldJournalSchema, holdKey(link));
    const reference = known?.value.reference ?? (await this.referenceOf(link));
    if (reference === null) return null;
    const request = await this.records.load(RequestRecordSchema, requestKey(reference));
    if (request === null) return null;
    const r = request.value;
    if (r.hold !== null) {
      if (same(r.hold, link)) return { reference, hold };
      throw new ArrhaClientError("HOLD_ALREADY_LINKED", `${reference} already has another hold`);
    }
    if (this.now() >= Date.parse(r.expiresAt))
      throw new ArrhaClientError("REQUEST_EXPIRED", `the request ${reference} has expired`);
    if (hold.amount !== BigInt(r.amount) || hold.captured !== 0n)
      throw new ArrhaClientError(
        "HOLD_DIFFERS",
        `asked for ${r.amount}, got ${hold.amount} with ${hold.captured} captured`,
      );
    if (hold.validUntilLedger < r.minValidUntilLedger)
      throw new ArrhaClientError(
        "HOLD_DIFFERS",
        `the hold ends at ledger ${hold.validUntilLedger}, before ${r.minValidUntilLedger}`,
      );
    // The payer can rename a rule, so a hold is bound to its first reference here, for good.
    const journal: HoldJournal = { v: 1, reference, captured: "0", operations: [] };
    if (known === null && !(await this.records.save(holdKey(link), journal, null))) {
      const winner = await this.records.load(HoldJournalSchema, holdKey(link));
      if (winner?.value.reference !== reference)
        throw new ArrhaClientError("HOLD_ALREADY_LINKED", "the hold has another reference");
    }
    if (
      !(await this.records.save(requestKey(reference), { ...r, hold: link }, request.raw)) &&
      !same(await this.linkOf(reference), link)
    )
      throw new ArrhaClientError("HOLD_ALREADY_LINKED", `${reference} already has another hold`);
    return { reference, hold };
  }

  /**
   * Check the hold in full, right before you deliver. Returns only if every check passes;
   * otherwise throws `HOLD_REFUSED` with the `VerifyReason` in `reason`.
   */
  async checkHold(reference: string): Promise<VerifiedHold> {
    const link = await this.start(reference);
    return this.verified(link, this.c.minLedgersLeft);
  }

  /** Where the hold stands now, and whether an operation on it is still unsettled. */
  async status(reference: string): Promise<HoldStatus> {
    await this.onTestnet();
    const request = await this.request(valid(ReferenceSchema, reference));
    if (request.hold === null) return { state: "requested" };
    const link = request.hold;
    const open = openOf((await this.journal(link)).value);
    const now = await this.readHold(link);
    const { hold, ledger } = now;
    const openOperation =
      open === undefined || ["landed", "dead"].includes(fate(open, now))
        ? null
        : {
            kind: open.kind,
            id: open.id,
            amount: BigInt(open.amount),
            signedUntil: open.signedUntil,
          };
    if (hold === null) return { state: "removed", openOperation };
    const closed = hold.released
      ? "released"
      : hold.captured >= hold.authorized
        ? "captured"
        : ledger > hold.valid_until
          ? "expired"
          : null;
    if (closed !== null)
      return {
        state: closed,
        amount: hold.authorized,
        captured: hold.captured,
        validUntilLedger: hold.valid_until,
        openOperation,
      };
    try {
      return { state: "active", hold: await this.verified(link, 0), openOperation };
    } catch (e) {
      if (e instanceof ArrhaClientError && e.code === "HOLD_REFUSED")
        return { state: "refused", reason: e.reason ?? "UNKNOWN", openOperation };
      throw e;
    }
  }

  /**
   * Capture part or all of what is left. Returns once the chain shows it. On `OUTCOME_PENDING`,
   * `SUBMISSION_REFUSED` or any other `retryable` error, call again with the **same id and
   * amount**: a capture that went through is reported, not repeated.
   *
   * It captures up to the hold's last ledger (`minLedgersLeft` does not apply: a late capture
   * can only fail).
   */
  async capture(reference: string, params: CaptureParams): Promise<CaptureResult> {
    const p = valid(z.object({ id: OperationIdSchema, amount: AmountSchema }), params);
    const link = await this.start(reference);
    let fresh = false; // whether this call did it, or found it done
    for (let i = 0; i < STORE_ATTEMPTS; i++) {
      const journal = await this.journal(link);
      const op = journal.value.operations.find(isOp("capture", p.id));
      if (op !== undefined && op.amount !== p.amount.toString())
        throw new ArrhaClientError(
          "OPERATION_CONFLICT",
          `capture ${p.id} was made with amount ${op.amount}`,
        );
      if (op?.state === "settled")
        return {
          id: op.id,
          amount: p.amount,
          capturedTotal: BigInt(op.capturedBefore) + p.amount,
          txHash: op.txHash,
          alreadyDone: !fresh,
        };
      if (op?.state === "superseded")
        throw new ArrhaClientError(
          "OPERATION_SUPERSEDED",
          `capture ${p.id} expired unused before a later operation; use a new id`,
        );
      const next = await this.clear(link, journal, op);
      if (next === "again") continue;
      if (next === "send") {
        if (op !== undefined) await this.send(link, op);
        continue;
      }
      const hold = await this.verified(link, 0);
      if (hold.captured < BigInt(journal.value.captured))
        throw new ArrhaClientError("CHAIN_READ_FAILED", "the RPC is behind an earlier capture");
      if (p.amount > hold.remaining)
        throw new ArrhaClientError(
          "AMOUNT_ABOVE_REMAINING",
          `cannot capture ${p.amount}: ${hold.remaining} is left`,
        );
      const signed = await this.sign("capture", link, p.amount);
      const added: OperationRecord = {
        kind: "capture",
        id: p.id,
        amount: p.amount.toString(),
        capturedBefore: hold.captured.toString(),
        state: "open",
        txHash: null,
        ...signed,
      };
      // Stored before it is sent. Losing the race throws this signature away, unsent.
      if (!(await this.records.save(holdKey(link), withOp(journal.value, added), journal.raw)))
        continue;
      fresh = true;
      await this.send(link, added);
    }
    throw new ArrhaClientError("STORE_FAILED", "the hold's record kept changing");
  }

  /**
   * Give back what is left, so the hold ties up nothing more. Safe to repeat. Also succeeds,
   * with `released: false`, when the hold is already used up, expired or removed. A capture
   * that may still land blocks it (`OPERATION_IN_PROGRESS`).
   */
  async release(reference: string): Promise<ReleaseResult> {
    const link = await this.start(reference);
    for (let i = 0; i < STORE_ATTEMPTS; i++) {
      const journal = await this.journal(link);
      const op = journal.value.operations.find(isOp("release", RELEASE_ID));
      if (op?.state === "settled")
        return { released: true, amount: BigInt(op.amount), txHash: op.txHash };
      const next = await this.clear(link, journal, op?.state === "open" ? op : undefined);
      if (next === "again") continue;
      if (next === "send") {
        if (op !== undefined) await this.send(link, op);
        continue;
      }
      const { hold, ledger } = await this.readHold(link);
      if (hold?.released === true)
        return { released: true, amount: hold.authorized - hold.captured, txHash: null };
      if (hold === null || hold.captured >= hold.authorized || ledger > hold.valid_until)
        return { released: false, amount: 0n, txHash: null };
      const signed = await this.sign("release", link, 0n);
      const added: OperationRecord = {
        kind: "release",
        id: RELEASE_ID,
        amount: "0",
        capturedBefore: hold.captured.toString(),
        state: "open",
        txHash: null,
        ...signed,
      };
      if (!(await this.records.save(holdKey(link), withOp(journal.value, added), journal.raw)))
        continue;
      await this.send(link, added);
    }
    throw new ArrhaClientError("STORE_FAILED", "the hold's record kept changing");
  }

  /**
   * Settle a capture the client cannot judge (`OUTCOME_UNKNOWN`), after a person looked it up
   * in the hold feed or an explorer. This happens when the key captured outside this client, or
   * when the payer deleted the used-up hold before a retry. Refused while the client can tell
   * by itself, and `landed: false` also while the signed call could still land.
   */
  async resolveCapture(reference: string, params: { id: string; landed: boolean }): Promise<void> {
    const { id, landed } = valid(z.object({ id: OperationIdSchema, landed: z.boolean() }), params);
    const link = await this.start(reference);
    const journal = await this.journal(link);
    const op = journal.value.operations.find(isOp("capture", id));
    if (op?.state !== "open")
      throw new ArrhaClientError("INVALID_PARAMS", `no open capture ${id} on ${reference}`);
    const now = await this.readHold(link);
    if (fate(op, now) !== "?")
      throw new ArrhaClientError("INVALID_PARAMS", `capture ${id} is not unclear: repeat it`);
    if (!landed && now.ledger <= op.signedUntil)
      throw new ArrhaClientError("OPERATION_IN_PROGRESS", `capture ${id} may still land`);
    const total = now.hold?.captured.toString() ?? journal.value.captured;
    const closed = { ...op, state: landed ? "settled" : "superseded", call: null } as const;
    if (
      !(await this.records.save(holdKey(link), withOp(journal.value, closed, total), journal.raw))
    )
      throw new ArrhaClientError("STORE_FAILED", "the hold's record changed; try again");
  }

  /** Network check and the reference's hold. */
  private async start(reference: string): Promise<HoldLink> {
    const ref = valid(ReferenceSchema, reference);
    await this.onTestnet();
    return this.linkOf(ref);
  }

  private async request(reference: string): Promise<RequestRecord> {
    const r = await this.records.load(RequestRecordSchema, requestKey(reference));
    if (r === null)
      throw new ArrhaClientError("REFERENCE_UNKNOWN", `no hold was requested for ${reference}`);
    return r.value;
  }

  private async linkOf(reference: string): Promise<HoldLink> {
    const { hold } = await this.request(reference);
    if (hold === null)
      throw new ArrhaClientError("HOLD_NOT_LINKED", `${reference} has no accepted hold yet`);
    return hold;
  }

  private async journal(link: HoldLink): Promise<Loaded<HoldJournal>> {
    const j = await this.records.load(HoldJournalSchema, holdKey(link));
    if (j === null)
      throw new ArrhaClientError("STORE_CORRUPT", "the hold's record is missing from the store");
    return j;
  }

  /** The reference whose request id is in the hold's rule name. */
  private async referenceOf(link: HoldLink): Promise<string | null> {
    const rule = await this.call(ContextRuleSchema, link.account, "get_context_rule", [
      toB64(u32(link.ruleId)),
    ]);
    const id = requestIdOfRule(rule.value.name);
    if (id === null) return null;
    const r = await this.records.load(RequestIdRecordSchema, idKey(id));
    return r?.value.reference ?? null;
  }

  private async call<T>(schema: z.ZodType<T>, contract: string, fn: string, args: string[]) {
    try {
      const raw = await this.d.chain.call(contract, fn, args);
      const decoded = decodeReturn(schema, raw.value);
      if (decoded === null) throw new Error("unexpected return value");
      return { value: decoded.value, ledger: valid(U32Schema, raw.ledger) };
    } catch (e) {
      throw readFailed(fn, e);
    }
  }

  private async latestLedger(): Promise<number> {
    try {
      return valid(U32Schema, await this.d.chain.latestLedger());
    } catch (e) {
      throw readFailed("latest ledger", e);
    }
  }

  /** The policy's record, for a hold this client has verified before. */
  private async readHold(link: HoldLink): Promise<HoldState> {
    const { value: hold, ledger } = await this.call(HoldRecordSchema, this.c.policy, "get_hold", [
      toB64(addr(link.account)),
      toB64(u32(link.ruleId)),
    ]);
    if (
      hold !== null &&
      (hold.rule_id !== link.ruleId ||
        hold.merchant !== this.address ||
        hold.token !== this.c.token ||
        hold.captured < 0n ||
        hold.captured > hold.authorized)
    )
      throw readFailed("get_hold", new Error("the record is not this hold's"));
    return { hold, ledger };
  }

  /**
   * `verifyHold`, throwing: a failed read is retryable, a failed check is not. A failed read, or
   * a refusal that a lagging RPC node or a ledger closing between two reads can cause is checked again first, so
   * a fresh approval is not turned away for good.
   */
  private async verified(link: HoldLink, minLedgersLeft: number): Promise<VerifiedHold> {
    const check = () =>
      verifyHold(this.d.chain, {
        ...link,
        merchant: this.address,
        token: this.c.token,
        policy: this.c.policy,
        factory: this.c.factory,
        minLedgersLeft,
      });
    let r = await check();
    for (let i = 0; i < VERIFY_AGAIN && !r.ok && MAYBE_STALE.has(r.reason); i++) {
      await this.sleep(this.c.pollMs);
      r = await check();
    }
    if (r.ok) return r.hold;
    if (r.reason === "READ_FAILED" || r.reason === "INCONSISTENT_READS")
      throw new ArrhaClientError("CHAIN_READ_FAILED", r.detail, { reason: r.reason });
    throw new ArrhaClientError("HOLD_REFUSED", `${r.reason}: ${r.detail}`, { reason: r.reason });
  }

  /**
   * Deals with the hold's open operation before `mine` (the caller's own, if it is open) goes
   * on. "sign": nothing can land any more, sign afresh. "send": `mine` can still land, send it
   * again. "again": the journal changed, read it anew.
   */
  private async clear(
    link: HoldLink,
    journal: Loaded<HoldJournal>,
    mine: OperationRecord | undefined,
  ): Promise<"sign" | "send" | "again"> {
    const open = openOf(journal.value);
    if (open === undefined) return "sign";
    const now = await this.readHold(link);
    switch (fate(open, now)) {
      case "landed":
        await this.settle(link, open, now, null);
        return "again";
      case "open":
        if (open === mine) return "send";
        throw new ArrhaClientError(
          "OPERATION_IN_PROGRESS",
          `${open.kind} ${open.id} may still land until ledger ${open.signedUntil}; repeat it first`,
        );
      case "dead": {
        if (open === mine) return "sign";
        const closed: OperationRecord = { ...open, state: "superseded", call: null };
        await this.records.save(holdKey(link), withOp(journal.value, closed), journal.raw);
        return "again";
      }
      case "?":
        throw unknownOutcome(open);
    }
  }

  /** Builds and signs a call. The signer sees exactly that call and nothing else is accepted. */
  private async sign(
    kind: OperationRecord["kind"],
    link: HoldLink,
    amount: bigint,
  ): Promise<{ call: { func: string; auth: string[] }; signedUntil: number }> {
    const { policy, token, authLedgers } = this.c;
    const expected =
      kind === "capture"
        ? buildCapture({ ...link, token, to: this.address, amount })
        : buildRelease({ ...link, policy });
    let entries: string[];
    try {
      entries = await this.d.chain.authEntries(expected.hostFunction);
    } catch (e) {
      throw readFailed(`${kind} simulation`, e);
    }
    if (entries.length !== 1)
      throw readFailed(`${kind} simulation`, new Error(`${entries.length} auth entries, not 1`));
    const latestLedger = await this.latestLedger();
    const common = {
      entries,
      expected,
      signer: this.d.signer,
      latestLedger,
      ledgersValid: authLedgers,
      networkPassphrase: Networks.TESTNET,
    };
    try {
      const auth =
        kind === "capture"
          ? await authorizeForRule({ ...common, ...link })
          : await authorizeAsMerchant(common);
      return {
        call: { func: expected.hostFunction, auth },
        signedUntil: latestLedger + authLedgers,
      };
    } catch (e) {
      throw new ArrhaClientError("SIGNING_FAILED", errorText(e).slice(0, 300), { cause: e });
    }
  }

  /**
   * Submits a stored call and returns once the chain shows it and it is settled. The submitter's
   * word is never enough, for success or for failure.
   */
  private async send(link: HoldLink, op: OperationRecord): Promise<void> {
    const { call } = op;
    if (call === null) throw new ArrhaClientError("STORE_CORRUPT", "an open call is not stored");
    let hash: string | null = null;
    let failure: unknown = null;
    try {
      const sent = await this.submit(call);
      // An unconfirmed hash may belong to a transaction that loses to an earlier one.
      hash = sent.status === "confirmed" ? sent.hash : null;
    } catch (e) {
      failure = e;
    }
    const refused = failure instanceof SubmissionRefusedError || failure instanceof ChainCallError;
    const deadline = this.now() + (refused ? 0 : this.c.confirmTimeoutMs);
    for (;;) {
      let now: HoldState | null = null;
      try {
        now = await this.readHold(link);
      } catch (e) {
        failure ??= e;
      }
      const result = now === null ? "open" : fate(op, now);
      if (now !== null && result === "landed") return this.settle(link, op, now, hash);
      if (result === "?") throw unknownOutcome(op);
      if (result === "dead")
        throw new ArrhaClientError(
          "OPERATION_EXPIRED",
          `${op.kind} ${op.id} did not land in time and moved nothing`,
          { cause: failure ?? undefined },
        );
      if (this.now() >= deadline) break;
      await this.sleep(this.c.pollMs);
    }
    if (refused) {
      const d = decodeArrhaError(failure, { policy: this.c.policy, account: link.account });
      const reason =
        failure instanceof SubmissionRefusedError ? failure.reason : "name" in d ? d.name : d.kind;
      throw new ArrhaClientError(
        "SUBMISSION_REFUSED",
        `${op.kind} ${op.id}: ${errorText(failure).slice(0, 300)}`,
        { reason, cause: failure },
      );
    }
    throw new ArrhaClientError(
      "OUTCOME_PENDING",
      `${op.kind} ${op.id} is not on chain yet; repeat the call with the same id`,
      { cause: failure ?? undefined },
    );
  }

  /** The submitter's answer, or a timeout: a hung submitter must not hang the caller. */
  private async submit(call: SignedCall): Promise<Submission> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error("the submitter did not answer in time"));
      }, this.c.submitTimeoutMs);
    });
    try {
      return SubmissionSchema.parse(await Promise.race([this.d.submitter.submit(call), timeout]));
    } finally {
      clearTimeout(timer);
    }
  }

  /** Records that `op` is on chain. Another process may have done so already. */
  private async settle(
    link: HoldLink,
    op: OperationRecord,
    { hold }: HoldState,
    txHash: string | null,
  ): Promise<void> {
    for (let i = 0; i < STORE_ATTEMPTS; i++) {
      const j = await this.journal(link);
      const current = j.value.operations.find(isOp(op.kind, op.id));
      if (current?.state !== "open") return;
      const amount =
        op.kind === "capture"
          ? op.amount
          : (hold === null ? 0n : hold.authorized - hold.captured).toString();
      const settled: OperationRecord = { ...current, amount, state: "settled", call: null, txHash };
      const total =
        op.kind === "capture"
          ? (BigInt(op.capturedBefore) + BigInt(op.amount)).toString()
          : j.value.captured;
      if (await this.records.save(holdKey(link), withOp(j.value, settled, total), j.raw)) return;
    }
    throw new ArrhaClientError("STORE_FAILED", "the hold's record kept changing");
  }
}

const readFailed = (what: string, e: unknown): ArrhaClientError =>
  new ArrhaClientError("CHAIN_READ_FAILED", `${what}: ${errorText(e).slice(0, 300)}`, { cause: e });

const unknownOutcome = (op: OperationRecord): ArrhaClientError =>
  new ArrhaClientError(
    "OUTCOME_UNKNOWN",
    `${op.kind} ${op.id}: the hold changed in a way this client did not cause; look it up, then resolveCapture`,
  );
