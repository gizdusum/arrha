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
import type { RelayConfig } from "./config.ts";
import { deny, isDenied, type Denied, type DenyReason } from "./errors.ts";
import type { SendResult, StellarNetwork } from "./network.ts";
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
import { sameXdr } from "./xdr.ts";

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
}

/** Seconds a sponsor transaction stays valid (its time bound). */
export const TX_TIMEOUT_S = 60;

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
 * if the transaction is never submitted) or a refusal.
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
}

/** A sponsored, submitted call. */
export interface Sponsored {
  readonly ok: true;
  readonly action: Action;
  readonly account: string;
  readonly hash: string;
  /** `PENDING` if the network had not confirmed it within the poll window. */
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
 */
async function prepareAndSend(
  allowed: Allowed,
  deps: SponsorDeps,
  lane: SponsorLane,
  now: number,
): Promise<{ ok: true; sent: SendResult; fee: string } | Denied> {
  const { config: cfg, network: net, sponsor } = deps;
  let tx: Transaction;
  let sim: rpc.Api.SimulateTransactionResponse;
  try {
    const source = await lane.account(net, sponsor.publicKey(), now);
    tx = new TransactionBuilder(source, { fee: "100", networkPassphrase: cfg.networkPassphrase })
      .addOperation(Operation.invokeHostFunction({ func: allowed.func, auth: [...allowed.auth] }))
      .setTimeout(TX_TIMEOUT_S)
      .build();
    sim = await net.simulate(tx, "enforce");
  } catch {
    return deny("NETWORK_UNAVAILABLE");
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

  const charged = await chargeFee(deps, fee, now);
  if (isDenied(charged)) return charged;
  const refund = (): Promise<void> => deps.limits.undo(charged.receipt);

  let sent: SendResult;
  try {
    sent = await net.send(signAssembled(assembled, sponsor, cfg.networkPassphrase));
  } catch {
    await refund();
    return deny("NETWORK_UNAVAILABLE");
  }
  if (sent.status === "ERROR") {
    lane.resync();
    await refund();
    return deny("SUBMIT_REJECTED", sent.error);
  }
  if (sent.status === "TRY_AGAIN_LATER") {
    await refund();
    return deny("NETWORK_BUSY");
  }
  lane.sent(prepared, now);
  return { ok: true, sent, fee };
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
  const now = deps.now?.() ?? Date.now();

  let latestLedger: number;
  try {
    latestLedger = await net.latestLedger();
  } catch {
    return deny("NETWORK_UNAVAILABLE");
  }
  const allowed = checkRelayCall(call, cfg, { latestLedger, sponsor: sponsor.publicKey() });
  if (!allowed.ok) return allowed;

  const fails = failureCounter(
    deps.limits,
    "relay",
    meta.ip,
    meta.unmetered === true ? null : cfg.relayLimits.failuresPerMinute,
    now,
  );
  if (await fails.blocked()) return deny("RATE_LIMIT_FAILURES");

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
  const bad = await runChainChecks(allowed.checks, chain);
  if (bad) return refuse(bad);

  // One removal per rule in flight: a second one (a retry after a timeout, another tab)
  // would fail on chain and still cost the sponsor its fee. A sponsored transaction lands
  // within TX_TIMEOUT_S or never, so the claim lasts that long; after it, a landed removal
  // fails the chain check (`HOLD_NOT_FOUND`) and a lost one may be sent again.
  const removal = allowed.checks.find(
    (c): c is Extract<ChainCheck, { kind: "closedHold" }> => c.kind === "closedHold",
  );
  let removalClaim: HitReceipt | null = null;
  if (removal) {
    const key = `relay:removal:${removal.account}:${String(removal.ruleId)}`;
    const claim = await deps.limits.hit(key, 1, TX_TIMEOUT_S * 1000, now);
    if (!claim.allowed) return refuse(deny("REMOVAL_IN_FLIGHT"));
    removalClaim = claim.receipt;
  }
  const unclaim = async (): Promise<void> => {
    if (removalClaim) await deps.limits.undo(removalClaim);
  };

  const deploying = allowed.action === "createWallet";
  const { registry } = deps;
  if (deploying) {
    // Answered from records, with no transaction: give back the shared slots but keep the
    // client's own IP hit, so repeated lookups stay bounded by the per-IP limit.
    const ipKey = `relay:ip:${meta.ip}`;
    const answered = (): Promise<void> =>
      undoAll(
        deps.limits,
        counted.receipts.filter((r) => r.key !== ipKey),
      );
    const account = allowed.account;
    // A repeated deploy fails on chain; the wallet is already there with these signers.
    const exists = await isArrhaAccount(account, chain);
    if (!exists.ok) return refuse(exists);
    if (exists.value) {
      await answered();
      // Our own deployment whose confirmation we missed: record it now.
      const registered =
        (await registry.has(account)) ||
        ((await registry.sentByRelay(account)) && (await registry.add(account)));
      return { ok: true, action: "createWallet", account, status: "EXISTS", registered };
    }
    const claim = await registry.claim(account, now, now + TX_TIMEOUT_S * 1000);
    if (claim.kind === "full") return refuse(deny("INTERNAL"));
    if (claim.kind === "inFlight") {
      await answered();
      return { ok: true, action: "createWallet", account, status: "IN_FLIGHT", hash: claim.hash };
    }
  }

  const lane = deps.queue ?? sponsorQueue;
  const submitted = await lane.run(() => prepareAndSend(allowed, deps, lane, now));
  if (!submitted.ok) {
    if (deploying) await registry.release(allowed.account);
    await unclaim();
    return refuse(submitted);
  }
  if (deploying) {
    const sentAt = deps.now?.() ?? Date.now();
    await registry.submitted(allowed.account, submitted.sent.hash, sentAt + TX_TIMEOUT_S * 1000);
  }

  const polled = await net
    .poll(submitted.sent.hash)
    .catch(() => ({ status: "NOT_FOUND" as const }));
  if (polled.status === "FAILED") {
    if (deploying) await registry.release(allowed.account);
    await unclaim();
    return deny("TX_FAILED", submitted.sent.hash);
  }
  const confirmed = polled.status === "SUCCESS";
  const base = {
    ok: true,
    action: allowed.action,
    account: allowed.account,
    hash: submitted.sent.hash,
    status: confirmed ? "SUCCESS" : "PENDING",
    feeStroops: submitted.fee,
  } as const;
  if (allowed.action !== "createWallet") return base;
  return { ...base, registered: confirmed && (await registry.add(allowed.account)) };
}
