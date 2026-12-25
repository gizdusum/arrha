/**
 * Fee sponsor pipeline: allowlist → rate limits → chain checks → rebuild with the
 * sponsor as source → simulate (enforce auth) → fee ceiling → sign → submit → poll.
 * Every step fails closed.
 */
import {
  Account,
  Operation,
  TransactionBuilder,
  rpc,
  type FeeBumpTransaction,
  type Keypair,
  type Transaction,
} from "@stellar/stellar-sdk";
import {
  checkRelayCall,
  type Action,
  type Allowed,
  type ChainCheck,
  type DecodedCall,
} from "./allowlist.ts";
import { assembleCall, signAssembled, type Assembled } from "./assemble.ts";
import { isArrhaAccount, runChainChecks } from "./chain.ts";
import { MIN_AUTH_MARGIN_LEDGERS, type RelayConfig } from "./config.ts";
import { deny, isDenied, type Denied, type DenyReason } from "./errors.ts";
import {
  POLL_ATTEMPTS,
  POLL_STEP_MS,
  RPC_TIMEOUT_MS,
  type PollResult,
  type SentTx,
  type SendResult,
  type StellarNetwork,
} from "./network.ts";
import { failureCounter } from "./failures.ts";
import {
  DAY_MS,
  HOUR_MS,
  hitAll,
  undoAll,
  type HitReceipt,
  type LimitRule,
  type RateLimitStore,
} from "./rate-limit.ts";
import type { WalletRegistry } from "./registry.ts";
import { addressCredentials, hex, sameXdr } from "./xdr.ts";

/**
 * Runs tasks one after another. The relay and faucet share one so the sponsor's
 * sequence number never races between concurrent requests.
 *
 * @example
 * ```ts
 * const queue = new SerialQueue();
 * const [a, b] = await Promise.all([queue.run(submitA), queue.run(submitB)]); // b starts after a
 * ```
 */
export class SerialQueue {
  private tail: Promise<unknown> = Promise.resolve();

  /**
   * Run `task` after every task queued before it has settled.
   *
   * @example
   * ```ts
   * await queue.run(async () => network.send(tx));
   * ```
   */
  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task, task);
    this.tail = result.catch(() => undefined);
    return result;
  }

  /**
   * Like {@link SerialQueue.run}, but a task whose turn has not come within `waitMs` never
   * starts: its caller gets `late()` at that moment (at once if there is no time left). A task
   * that has started always finishes.
   *
   * @example
   * ```ts
   * const r = await queue.runWithin(25_000, () => submit(tx), () => deny("NETWORK_BUSY"));
   * ```
   */
  runWithin<T>(waitMs: number, task: () => Promise<T>, late: () => T): Promise<T> {
    if (waitMs <= 0) return Promise.resolve(late());
    return new Promise<T>((resolve, reject) => {
      let gone = false;
      const timer = setTimeout(() => {
        gone = true;
        resolve(late());
      }, waitMs);
      void this.run(async () => {
        if (gone) return;
        clearTimeout(timer);
        await task().then(resolve, reject);
      });
    });
  }
}

/** Seconds a sponsor transaction stays valid (its time bound). */
export const TX_TIMEOUT_S = 60;

/**
 * How long a request may wait for the sponsor's turn, counted from its arrival: in the queue
 * and then for the network. Stellar keeps one pending transaction per source account and
 * answers TRY_AGAIN_LATER to the next until a ledger closes (about 5 s), so people who act at
 * the same moment go one ledger after another. Well inside {@link TX_TIMEOUT_S}.
 */
export const SUBMIT_WAIT_MS = 25_000;

/** Pause between two sends of the same transaction while the network is busy with another. */
export const BUSY_RETRY_MS = 1_000;

/**
 * A request is answered within about this long, confirmed or PENDING: nginx cuts a relay
 * request at 60 s (deploy/app/nginx-arrha-app.conf), and a cut answer reads as a failure.
 */
export const ANSWER_WITHIN_MS = 52_000;

/**
 * How long one request may work in the lane. Each call has its own limit
 * ({@link RPC_TIMEOUT_MS}), but answers that are only slow add up: past this no new step starts
 * and nothing more is signed. With the last call's own limit, the lane is free again after about
 * 40 s at the very worst; an endpoint that does not answer at all frees it after one limit.
 */
export const LANE_HOLD_MS = 30_000;

/**
 * Until when a request that arrived at `arrived` and got its turn at `started` may begin another
 * step: {@link LANE_HOLD_MS}, or earlier so that its answer still fits {@link ANSWER_WITHIN_MS}.
 */
export function laneUntil(arrived: number, started: number): number {
  return Math.min(started + LANE_HOLD_MS, arrived + ANSWER_WITHIN_MS - RPC_TIMEOUT_MS);
}

/**
 * Confirmation attempts that still fit, for a request that arrived at `arrived`. One that
 * confirms in the lane passes `leave`, when its time there is over ({@link laneUntil}).
 */
export function pollAttempts(arrived: number, now: number, leave = Infinity): number {
  const fit = Math.floor((Math.min(arrived + ANSWER_WITHIN_MS, leave) - now) / POLL_STEP_MS);
  return Math.min(POLL_ATTEMPTS, Math.max(1, fit));
}

/** `p`, or `otherwise` when it takes longer than `ms`. */
async function soonOr<T, U = T>(p: Promise<T>, ms: number, otherwise: U): Promise<T | U> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<U>((r) => {
    timer = setTimeout(() => {
      r(otherwise);
    }, ms);
  });
  return Promise.race([p, late]).finally(() => {
    clearTimeout(timer);
  });
}

/**
 * All checks before the sponsor's lane together take no longer than this, counted from the
 * request's arrival: each has its own limit ({@link RPC_TIMEOUT_MS}), but up to six in a row add
 * up to more than nginx waits. After {@link SUBMIT_WAIT_MS} nothing could be sent anyway.
 */
export const CHECKS_WITHIN_MS = SUBMIT_WAIT_MS;

/**
 * Runs the checks of a request that arrived at `arrived` under their one limit; past it a check
 * is not started, and the answer is a refusal: nothing was signed or sent.
 *
 * @example
 * ```ts
 * const inTime = checksInTime(clock, now);
 * const bad = await inTime(() => runChainChecks(checks, chain));
 * ```
 */
export function checksInTime(
  clock: () => number,
  arrived: number,
): <T>(check: () => Promise<T>) => Promise<T | Denied> {
  return async (check) => {
    const left = arrived + CHECKS_WITHIN_MS - clock();
    const late = deny(
      "NETWORK_UNAVAILABLE",
      `the checks took more than ${String(CHECKS_WITHIN_MS)} ms`,
    );
    return left <= 0 ? late : soonOr(check(), left, late);
  };
}

/**
 * How long a failed deployment's wallet is looked for, inside {@link ANSWER_WITHIN_MS}: a
 * deployment is followed for that much less. The faucet looks again on its own.
 */
const LOOK_MS = 5_000;

/** Confirmation attempts before the relay asks whether the transaction can still land at all. */
export const CHECK_AFTER_POLLS = 4;
/** Attempts' worth of time that question may take, so the answer still fits {@link ANSWER_WITHIN_MS}. */
const CHECK_COSTS = 2;

/**
 * Looks for a sent transaction, up to `attempts` times. Another process may send from the sponsor
 * account too (the daily TTL upkeep; a second relay on a developer's machine) and use the same
 * sequence number: then this one can never land, and waiting for it only leaves people in doubt
 * (while filming, 25 Dec: a release was "maybe sent" for minutes). `GONE` says so as soon as the
 * network proves it.
 */
async function follow(
  net: StellarNetwork,
  hash: string,
  sent: SentTx,
  attempts: number,
): Promise<PollResult | { readonly status: "GONE"; readonly ledger: number }> {
  const round = CHECK_AFTER_POLLS + CHECK_COSTS;
  for (let left = attempts; left > 0; left -= round) {
    const found = await net
      .poll(hash, left >= round ? CHECK_AFTER_POLLS : left)
      .catch(() => ({ status: "NOT_FOUND" as const }));
    if (found.status !== "NOT_FOUND") return found;
    if (left < round) break;
    const ledger = await soonOr(
      net.overtaken(sent).catch(() => null),
      CHECK_COSTS * POLL_STEP_MS,
      null,
    );
    if (ledger !== null) return { status: "GONE", ledger };
  }
  return { status: "NOT_FOUND" };
}

/** What went wrong with a read, for the server's log: no URL, no more than a line. */
export function readFailure(step: string, e: unknown, ms: number): string {
  const said = e instanceof Error ? e.message : String(e);
  const line = (said.split("\n")[0] ?? "").replace(/https?:\/\/\S+/g, "<url>").slice(0, 120);
  return `${step} failed after ${String(ms)} ms: ${line}`;
}

/** How long one ledger read serves every request: a ledger takes about 5 s. */
export const LEDGER_CACHE_MS = 1_000;

const ledgers = new WeakMap<StellarNetwork, { readonly at: number; read: Promise<number> }>();

/**
 * The latest ledger, read at most once per {@link LEDGER_CACHE_MS}: requests that come together
 * share one lookup, so a flood of calls the allowlist refuses cannot become a flood of RPC calls.
 * A failed read is not kept. At most a ledger behind, which {@link MIN_AUTH_MARGIN_LEDGERS}
 * covers, and which can only make a hold look still open, never closed.
 */
async function sharedLatestLedger(net: StellarNetwork, now: number): Promise<number> {
  const kept = ledgers.get(net);
  if (kept !== undefined && now >= kept.at && now - kept.at < LEDGER_CACHE_MS) return kept.read;
  const fresh = { at: now, read: net.latestLedger() };
  ledgers.set(net, fresh);
  try {
    return await fresh.read;
  } catch (e) {
    if (ledgers.get(net) === fresh) ledgers.delete(net);
    throw e;
  }
}

const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * Send a signed transaction, and send the very same one again while the network answers
 * TRY_AGAIN_LATER (nothing was accepted), until `until`. The same bytes have the same hash and
 * sequence number, so it can never land twice. Call inside the lane.
 *
 * @example
 * ```ts
 * const sent = await sendWhenFree(deps, signedTx, arrived + SUBMIT_WAIT_MS);
 * if (sent.status === "TRY_AGAIN_LATER") return deny("NETWORK_BUSY"); // never accepted
 * ```
 */
export async function sendWhenFree(
  deps: Pick<SponsorDeps, "network" | "now" | "sleep">,
  tx: Transaction | FeeBumpTransaction,
  until: number,
): Promise<SendResult> {
  const clock = deps.now ?? Date.now;
  // Counted as well as timed, so a clock that stands still cannot make this endless.
  for (let left = SUBMIT_WAIT_MS / BUSY_RETRY_MS; ; left -= 1) {
    const sent = await deps.network.send(tx);
    if (sent.status !== "TRY_AGAIN_LATER") return sent;
    if (left <= 0 || clock() + BUSY_RETRY_MS > until) return sent;
    await (deps.sleep ?? pause)(BUSY_RETRY_MS);
  }
}

/** Rebuilds that still count on the lane's own sequence number before the network's is taken. */
const TRUST_LANE_TRIES = 3;

/**
 * After `txBadSeq` (the transaction was never accepted): waits a second and says whether to
 * build it again, until `until`. Right after a ledger closes, an RPC node that is a moment
 * behind refuses the right number and reports an old one (seen on testnet, 23 Dec), so the
 * lane's own count is kept for the first tries. Only then is it dropped for the network's,
 * for the case that the transaction before this one never landed.
 */
export async function buildAgain(
  deps: Pick<SponsorDeps, "now" | "sleep">,
  lane: SponsorLane,
  tries: number,
  until: number,
): Promise<boolean> {
  const clock = deps.now ?? Date.now;
  if (tries >= SUBMIT_WAIT_MS / BUSY_RETRY_MS || clock() + BUSY_RETRY_MS > until) return false;
  if (tries >= TRUST_LANE_TRIES) lane.resync();
  await (deps.sleep ?? pause)(BUSY_RETRY_MS);
  return true;
}

/**
 * How long a call may wait: {@link SUBMIT_WAIT_MS}, or less when a signature in it runs out
 * sooner (a ledger takes about 5 s). A call that lands with an expired signature fails and
 * still costs the sponsor its fee.
 */
export function submitWaitMs(auth: Allowed["auth"], latestLedger: number): number {
  let wait = SUBMIT_WAIT_MS;
  for (const e of auth) {
    const creds = addressCredentials(e.credentials);
    if (creds === null) continue;
    const spare = creds.signatureExpirationLedger - latestLedger - MIN_AUTH_MARGIN_LEDGERS;
    wait = Math.min(wait, Math.max(0, spare) * 5_000);
  }
  return wait;
}

/**
 * The sponsor's submission lane: a {@link SerialQueue} that also tracks the sequence
 * number of the last transaction it sent. RPC reports an account's sequence only after
 * inclusion, so two submissions a few seconds apart would otherwise both build on the
 * same stale number. Use {@link SponsorLane.account} instead of `getAccount` to build,
 * and {@link SponsorLane.sent} after each accepted submission.
 *
 * @example
 * ```ts
 * await lane.run(async () => {
 *   const source = await lane.account(network, sponsor.publicKey(), Date.now());
 *   const tx = buildWith(source);
 *   if ((await network.send(tx)).status === "PENDING") lane.sent(tx, Date.now());
 * });
 * ```
 */
export class SponsorLane extends SerialQueue {
  private pending: { readonly seq: bigint; readonly until: number } | null = null;

  /**
   * The sponsor account to build the next transaction on: the network's view, moved
   * past any transaction this lane sent that may still be in flight (until its time
   * bound passes, after which the network's view is authoritative again).
   *
   * @example
   * ```ts
   * const source = await lane.account(network, sponsor.publicKey(), Date.now());
   * ```
   */
  async account(net: StellarNetwork, publicKey: string, now: number): Promise<Account> {
    const onChain = await net.getAccount(publicKey);
    const p = this.pending;
    if (p !== null && now < p.until && p.seq > BigInt(onChain.sequenceNumber())) {
      return new Account(publicKey, p.seq.toString());
    }
    return onChain;
  }

  /**
   * Record a transaction the network accepted (PENDING or DUPLICATE).
   *
   * @example
   * ```ts
   * lane.sent(tx, Date.now());
   * ```
   */
  sent(tx: Transaction, now: number): void {
    const seq = BigInt(tx.sequence);
    if (this.pending === null || seq >= this.pending.seq) {
      this.pending = { seq, until: now + TX_TIMEOUT_S * 1000 };
    }
  }

  /**
   * Forget the tracked sequence (after a rejected submission, e.g. a bad sequence),
   * so the next build trusts the network again.
   *
   * @example
   * ```ts
   * if (sent.status === "ERROR") lane.resync();
   * ```
   */
  resync(): void {
    this.pending = null;
  }
}

/**
 * The process-wide lane the relay and faucet use when their deps name none.
 *
 * @example
 * ```ts
 * await sponsorQueue.run(() => network.send(tx));
 * ```
 */
export const sponsorQueue = new SponsorLane();

/** Store key for the sponsor's daily fee budget (shared by relay and faucet). */
export const FEE_BUDGET_KEY = "sponsor:fees:day";

/**
 * Charge `fee` stroops to the sponsor's daily budget. Returns the receipt (give it back
 * only when the network surely did not take the transaction) or a refusal.
 *
 * @example
 * ```ts
 * const charged = await chargeFee(deps, prepared.fee, Date.now());
 * if (!charged.ok) return charged; // FEE_BUDGET_EXHAUSTED
 * ```
 */
export async function chargeFee(
  deps: Pick<SponsorDeps, "config" | "limits">,
  fee: string,
  now: number,
): Promise<{ readonly ok: true; readonly receipt: HitReceipt } | Denied> {
  const r = await deps.limits.hit(
    FEE_BUDGET_KEY,
    deps.config.relayLimits.feeBudgetStroopsPerDay,
    DAY_MS,
    now,
    Number(fee),
  );
  return r.allowed ? { ok: true, receipt: r.receipt } : deny("FEE_BUDGET_EXHAUSTED");
}

/** Everything the pipeline needs; inject fakes in tests. */
export interface SponsorDeps {
  readonly config: RelayConfig;
  readonly sponsor: Keypair;
  readonly network: StellarNetwork;
  readonly limits: RateLimitStore;
  /** Wallets this relay deployed (the faucet serves only those). */
  readonly registry: WalletRegistry;
  readonly queue?: SponsorLane;
  readonly now?: () => number;
  /** Waits between sends while the network is busy (tests replace it). */
  readonly sleep?: (ms: number) => Promise<void>;
}

/** A sponsored, submitted call. */
export interface Sponsored {
  readonly ok: true;
  readonly action: Action;
  readonly account: string;
  readonly hash: string;
  /**
   * `PENDING` if the network had not confirmed it within the poll window. Also when the answer
   * to the send itself was lost: then nobody knows yet whether the network took it.
   */
  readonly status: "SUCCESS" | "PENDING";
  readonly feeStroops: string;
  /**
   * For a wallet deployment: whether the relay recorded the wallet as its own (only after
   * the deployment is confirmed). False when PENDING or if the registry refused it; the
   * faucet will not serve the wallet then.
   */
  readonly registered?: boolean;
}

/** Outcome of {@link sponsorCall}. */
/**
 * A wallet deployment whose wallet already exists: the factory derives the address from the
 * salt and the signers, so a wallet there that the factory vouches for has exactly these
 * signers. Nothing is submitted or charged.
 */
export interface AlreadyDeployed {
  readonly ok: true;
  readonly action: "createWallet";
  readonly account: string;
  readonly status: "EXISTS";
  /** Whether the relay deployed it earlier (the faucet serves only those). */
  readonly registered: boolean;
}

/**
 * A wallet deployment the relay already submitted and that may still land: nothing new is
 * submitted. `hash` is the earlier transaction (null while it is being submitted).
 */
export interface DeployInFlight {
  readonly ok: true;
  readonly action: "createWallet";
  readonly account: string;
  readonly status: "IN_FLIGHT";
  readonly hash: string | null;
}

export type SponsorResult = Sponsored | AlreadyDeployed | DeployInFlight | Denied;

/** Per-request facts from the transport layer. */
export interface RequestMeta {
  readonly ip: string;
  /**
   * The caller is trusted by the app (a hackathon jury's beta code): no per-client, hourly or
   * daily count limits apply. The allowlist, chain checks, fee ceilings, the daily fee and XLM
   * budgets and the once-per-wallet first drip still do.
   */
  readonly unmetered?: boolean;
}

/**
 * Whether a prepared transaction carries exactly the checked call: one
 * `invokeHostFunction` with the same function and the same auth entries, byte for byte.
 * Guards against simulation or assembly altering what was allowlisted.
 *
 * @example
 * ```ts
 * if (!matchesCheckedCall(rpc.assembleTransaction(tx, sim).build(), allowed)) return deny("ASSEMBLY_MISMATCH");
 * ```
 */
export function matchesCheckedCall(
  prepared: Transaction,
  checked: Pick<Allowed, "func" | "auth">,
): boolean {
  const [op, ...more] = prepared.operations;
  return (
    more.length === 0 &&
    op?.type === "invokeHostFunction" &&
    sameXdr(op.func, checked.func) &&
    op.auth?.length === checked.auth.length &&
    op.auth.every((a, i) => {
      const c = checked.auth[i];
      return c !== undefined && sameXdr(a, c);
    })
  );
}

/**
 * Rebuild the allowed call with the sponsor as source, simulate with the given auth
 * enforced, cap the fee, check nothing changed, sign and send. Runs inside the queue.
 * Waits for the network no later than `until`, and signs nothing after `leave`, when its time in
 * the lane is over ({@link laneUntil}). A transaction refused for its sequence number
 * (never accepted) is built again through all the same checks ({@link buildAgain}); `tries`
 * counts those.
 *
 * When the network's answer to the send is lost, the transaction may have been taken, so this
 * still returns its hash (known before the send): the caller follows it like any sent one. A
 * refusal from here means that nothing was accepted.
 */
async function prepareAndSend(
  allowed: Allowed,
  deps: SponsorDeps,
  lane: SponsorLane,
  until: number,
  leave: number,
  tries = 0,
): Promise<{ ok: true; hash: string; fee: string; sequence: string; inner: string } | Denied> {
  const { config: cfg, network: net, sponsor } = deps;
  const clock = deps.now ?? Date.now;
  const now = clock();
  let tx: Transaction;
  let sim: rpc.Api.SimulateTransactionResponse;
  let step = "getAccount";
  try {
    const source = await lane.account(net, sponsor.publicKey(), now);
    tx = new TransactionBuilder(source, { fee: "100", networkPassphrase: cfg.networkPassphrase })
      .addOperation(Operation.invokeHostFunction({ func: allowed.func, auth: [...allowed.auth] }))
      .setTimeout(TX_TIMEOUT_S)
      .build();
    if (clock() >= leave) return deny("NETWORK_BUSY");
    step = "simulate";
    sim = await net.simulate(tx, "enforce");
  } catch (e) {
    return deny("NETWORK_UNAVAILABLE", readFailure(step, e, clock() - now));
  }
  if (rpc.Api.isSimulationError(sim)) return deny("SIMULATION_ERROR", sim.error.split("\n")[0]);
  if (rpc.Api.isSimulationRestore(sim)) return deny("SIMULATION_NEEDS_RESTORE");
  if (!rpc.Api.isSimulationSuccess(sim)) return deny("SIMULATION_ERROR");

  const ceiling = BigInt(cfg.feeCeilings[allowed.action]);
  // The fee offered is the simulated resource fee plus a fixed inclusion bid (100 stroops, 200
  // in a fee bump): the ceiling bounds exactly what the sponsor can pay.
  const over = (fee: string) =>
    deny("FEE_OVER_CEILING", `${allowed.action}: fee ${fee} over ceiling ${ceiling.toString()}`);
  if (BigInt(sim.minResourceFee) > ceiling) return over(`${sim.minResourceFee} (resource)`);
  let assembled: Assembled;
  try {
    assembled = assembleCall(tx, sim, cfg.networkPassphrase);
  } catch {
    return deny("ASSEMBLY_MISMATCH");
  }
  const { tx: prepared, fee } = assembled;
  if (BigInt(fee) > ceiling) return over(fee);

  if (!matchesCheckedCall(prepared, allowed)) return deny("ASSEMBLY_MISMATCH");

  if (clock() >= leave) return deny("NETWORK_BUSY");
  const charged = await chargeFee(deps, fee, now);
  if (isDenied(charged)) return charged;
  const refund = (): Promise<void> => deps.limits.undo(charged.receipt);

  let signed: Transaction | FeeBumpTransaction;
  try {
    signed = signAssembled(assembled, sponsor, cfg.networkPassphrase);
  } catch {
    await refund(); // nothing left this process
    return deny("ASSEMBLY_MISMATCH");
  }
  const hash = hex(signed.hash());
  const inner = hex(prepared.hash());
  let sent: SendResult;
  try {
    sent = await sendWhenFree(deps, signed, until);
  } catch {
    // No answer is not a refusal: the network may have the transaction, and then the sponsor
    // pays. The fee stays reserved until the budget's window ends (fail closed), and the lane
    // counts the sequence number as used (`buildAgain` corrects it if it was not).
    lane.sent(prepared, clock());
    return { ok: true, hash, fee, sequence: prepared.sequence, inner };
  }
  if (sent.status === "ERROR") {
    await refund();
    if (sent.error === "txBadSeq" && (await buildAgain(deps, lane, tries, until)))
      return prepareAndSend(allowed, deps, lane, until, leave, tries + 1);
    lane.resync();
    return deny("SUBMIT_REJECTED", sent.error);
  }
  if (sent.status === "TRY_AGAIN_LATER") {
    await refund();
    return deny("NETWORK_BUSY");
  }
  lane.sent(prepared, clock());
  return { ok: true, hash, fee, sequence: prepared.sequence, inner };
}

/**
 * The limits one sponsored call counts against, global ones first so a flood of fresh
 * IPs or wallets is stopped before it creates per-client keys. Each names its refusal.
 *
 * @example
 * ```ts
 * relayRules(config, allowed, "1.2.3.4").map((r) => r.reason);
 * // ["RATE_LIMIT_GLOBAL", "RATE_LIMIT_WALLET_CREATION", "RATE_LIMIT_IP", "RATE_LIMIT_WALLET"]
 * ```
 */
export function relayRules(
  cfg: RelayConfig,
  allowed: Pick<Allowed, "action" | "account">,
  ip: string,
): readonly (LimitRule & { readonly reason: DenyReason })[] {
  const l = cfg.relayLimits;
  return [
    { key: "relay:global", limit: l.globalPerHour, windowMs: HOUR_MS, reason: "RATE_LIMIT_GLOBAL" },
    ...(allowed.action === "createWallet"
      ? [
          {
            key: "relay:creations",
            limit: l.walletCreationsPerHour,
            windowMs: HOUR_MS,
            reason: "RATE_LIMIT_WALLET_CREATION" as const,
          },
        ]
      : []),
    { key: `relay:ip:${ip}`, limit: l.perIpPerHour, windowMs: HOUR_MS, reason: "RATE_LIMIT_IP" },
    {
      key: `relay:wallet:${allowed.account}`,
      limit: l.perWalletPerHour,
      windowMs: HOUR_MS,
      reason: "RATE_LIMIT_WALLET",
    },
  ];
}

/**
 * Sponsor one decoded call: run the allowlist, rate limits and chain checks, then pay
 * for and submit it. Never throws; every failure is a typed {@link Denied}.
 *
 * @example
 * ```ts
 * const call = decodeRelayBody(body);
 * if (!call.ok) return call;
 * const r = await sponsorCall(call, { ip }, { config, sponsor, network, limits });
 * if (r.ok) console.log(r.hash, r.status);
 * else console.log(r.reason); // e.g. "RATE_LIMIT_WALLET", "FEE_OVER_CEILING"
 * ```
 */
export async function sponsorCall(
  call: DecodedCall,
  meta: RequestMeta,
  deps: SponsorDeps,
): Promise<SponsorResult> {
  const { config: cfg, network: net, sponsor } = deps;
  const clock = deps.now ?? Date.now;
  const now = clock();
  const inTime = checksInTime(clock, now);

  // Before any lookup: a client that keeps sending junk costs no RPC call at all.
  const fails = failureCounter(
    deps.limits,
    "relay",
    meta.ip,
    meta.unmetered === true ? null : cfg.relayLimits.failuresPerMinute,
    now,
  );
  if (await fails.blocked()) return deny("RATE_LIMIT_FAILURES");

  let latestLedger: number;
  try {
    const read = await inTime(() => sharedLatestLedger(net, now));
    if (typeof read !== "number") return read;
    latestLedger = read;
  } catch (e) {
    return deny("NETWORK_UNAVAILABLE", readFailure("getLatestLedger", e, clock() - now));
  }
  const allowed = checkRelayCall(call, cfg, { latestLedger, sponsor: sponsor.publicKey() });
  if (!allowed.ok) return allowed;

  const rules = meta.unmetered === true ? [] : relayRules(cfg, allowed, meta.ip);
  const counted = await hitAll(deps.limits, rules, now);
  if (!counted.ok) return deny(counted.rule.reason);

  // Until a transaction is submitted nothing is spent: give every slot back and count the
  // refusal in the client's short failure window instead of the shared quotas.
  const refuse = async (d: Denied): Promise<Denied> => {
    await undoAll(deps.limits, counted.receipts);
    await fails.record(d.reason);
    return d;
  };

  const chain = { config: cfg, network: net, reader: sponsor.publicKey(), latestLedger };
  const bad = await inTime(() => runChainChecks(allowed.checks, chain));
  if (bad) return refuse(bad);

  // One removal per rule in flight: a second one (a retry after a timeout, another tab)
  // would fail on chain and still cost the sponsor its fee. A sponsored transaction is built
  // within SUBMIT_WAIT_MS and lands within TX_TIMEOUT_S of that or never, so the claim lasts
  // that long; after it, a landed removal fails the chain check (`HOLD_NOT_FOUND`) and a lost
  // one may be sent again.
  const removal = allowed.checks.find(
    (c): c is Extract<ChainCheck, { kind: "closedHold" }> => c.kind === "closedHold",
  );
  let removalClaim: HitReceipt | null = null;
  if (removal) {
    const key = `relay:removal:${removal.account}:${String(removal.ruleId)}`;
    const claim = await deps.limits.hit(key, 1, TX_TIMEOUT_S * 1000 + SUBMIT_WAIT_MS, now);
    if (!claim.allowed) return refuse(deny("REMOVAL_IN_FLIGHT"));
    removalClaim = claim.receipt;
  }
  const unclaim = async (): Promise<void> => {
    if (removalClaim) await deps.limits.undo(removalClaim);
  };

  const deploying = allowed.action === "createWallet";
  const { registry } = deps;
  // Answered from records, with no transaction: give back the shared slots but keep the
  // client's own IP hit, so repeated lookups stay bounded by the per-IP limit.
  const ipKey = `relay:ip:${meta.ip}`;
  const answered = (): Promise<void> =>
    undoAll(
      deps.limits,
      counted.receipts.filter((r) => r.key !== ipKey),
    );
  /**
   * After a deployment of ours that did not land: is the wallet there all the same (somebody sent
   * the same one first, or an earlier try of ours landed)? Then it is recorded and answered like
   * any wallet that exists. If it is surely not ours, it is forgotten. If the look fails nothing
   * is granted: the pending record stays, and the faucet makes the same checks before it serves.
   * But nothing of ours is on its way any more, so the next try does not wait for it.
   * "Surely" needs a node at `since` or later, the ledger by which the wallet would be there: one
   * that is behind does not know it yet.
   */
  const settleDeployment = async (since: number): Promise<AlreadyDeployed | null> => {
    const account = allowed.account;
    const end = Math.min(clock() + LOOK_MS, now + ANSWER_WITHIN_MS);
    const left = () => Math.max(0, end - clock());
    const bad = await soonOr(
      runChainChecks([{ kind: "arrhaWallet", account }], chain),
      left(),
      deny("CHAIN_STATE_UNAVAILABLE"),
    );
    if (bad === null) {
      const registered = await registry.add(account);
      return { ok: true, action: "createWallet", account, status: "EXISTS", registered };
    }
    const seen =
      bad.reason === "NOT_ARRHA_WALLET"
        ? await soonOr(
            net.contractAsOf(account).catch(() => null),
            left(),
            null,
          )
        : null;
    if (seen && seen.ledger >= since && seen.wasmHash !== cfg.accountWasmHash)
      await registry.release(account);
    else await registry.settled(account);
    return null;
  };
  let sentBefore = false;
  if (deploying) {
    const account = allowed.account;
    // A repeated deploy fails on chain; the wallet is already there with these signers.
    const exists = await inTime(() => isArrhaAccount(account, chain));
    if (!exists.ok) return refuse(exists);
    if (exists.value) {
      await answered();
      // Our own deployment whose confirmation we missed: record it now.
      const registered =
        (await registry.has(account)) ||
        ((await registry.sentByRelay(account)) && (await registry.add(account)));
      return { ok: true, action: "createWallet", account, status: "EXISTS", registered };
    }
    sentBefore = await registry.sentByRelay(account);
    const claim = await registry.claim(account, now, now + SUBMIT_WAIT_MS + TX_TIMEOUT_S * 1000);
    if (claim.kind === "full") return refuse(deny("INTERNAL"));
    if (claim.kind === "inFlight") {
      await answered();
      return { ok: true, action: "createWallet", account, status: "IN_FLIGHT", hash: claim.hash };
    }
  }

  const lane = deps.queue ?? sponsorQueue;
  const until = now + submitWaitMs(allowed.auth, latestLedger);
  const submitted = await lane.runWithin<Awaited<ReturnType<typeof prepareAndSend>>>(
    until - clock(),
    () => prepareAndSend(allowed, deps, lane, until, laneUntil(now, clock())),
    () => deny("NETWORK_BUSY"),
  );
  if (!submitted.ok) {
    // Certainly not accepted by the network: the claims may go at once. Not the record of an
    // earlier try, which may have landed.
    if (deploying) {
      const there = sentBefore ? await settleDeployment(latestLedger) : null;
      if (there) {
        await answered();
        return there;
      }
      if (!sentBefore) await registry.release(allowed.account);
    }
    await unclaim();
    return refuse(submitted);
  }
  if (deploying) {
    const sentAt = clock();
    await registry.submitted(allowed.account, submitted.hash, sentAt + TX_TIMEOUT_S * 1000);
  }

  // Not found, or no answer: it may still land, so the claims stay until its time bound passes.
  const followUntil = now + ANSWER_WITHIN_MS - (deploying ? LOOK_MS : 0);
  const { status, ledger } = await follow(
    net,
    submitted.hash,
    {
      hashes: [...new Set([submitted.hash, submitted.inner])],
      source: sponsor.publicKey(),
      sequence: submitted.sequence,
      ledger: latestLedger,
    },
    clock() + POLL_STEP_MS > followUntil ? 0 : pollAttempts(now, clock(), followUntil),
  );
  if (status === "FAILED" || status === "GONE") {
    const there = deploying ? await settleDeployment(ledger ?? Infinity) : null;
    if (there) return there;
    await unclaim();
    return deny(status === "GONE" ? "NOT_LANDED" : "TX_FAILED", submitted.hash);
  }
  const confirmed = status === "SUCCESS";
  const base = {
    ok: true,
    action: allowed.action,
    account: allowed.account,
    hash: submitted.hash,
    status: confirmed ? "SUCCESS" : "PENDING",
    feeStroops: submitted.fee,
  } as const;
  if (allowed.action !== "createWallet") return base;
  return { ...base, registered: confirmed && (await registry.add(allowed.account)) };
}
