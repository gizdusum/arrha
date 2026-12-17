/**
 * Fee sponsor pipeline: allowlist → rate limits → chain checks → rebuild with the
 * sponsor as source → simulate (enforce auth) → fee ceiling → sign → submit → poll.
 * Every step fails closed.
 */
import {
  Operation,
  TransactionBuilder,
  rpc,
  type Keypair,
  type Transaction,
} from "@stellar/stellar-sdk";
import { checkRelayCall, type Action, type Allowed, type DecodedCall } from "./allowlist.ts";
import { runChainChecks } from "./chain.ts";
import type { RelayConfig } from "./config.ts";
import { deny, type Denied } from "./errors.ts";
import type { SendResult, StellarNetwork } from "./network.ts";
import { HOUR_MS, hitAll, type RateLimitStore } from "./rate-limit.ts";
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

/**
 * The process-wide queue the relay and faucet use when their deps name none.
 *
 * @example
 * ```ts
 * await sponsorQueue.run(() => network.send(tx));
 * ```
 */
export const sponsorQueue = new SerialQueue();

/** Everything the pipeline needs; inject fakes in tests. */
export interface SponsorDeps {
  readonly config: RelayConfig;
  readonly sponsor: Keypair;
  readonly network: StellarNetwork;
  readonly limits: RateLimitStore;
  readonly queue?: SerialQueue;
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
}

/** Outcome of {@link sponsorCall}. */
export type SponsorResult = Sponsored | Denied;

/** Per-request facts from the transport layer. */
export interface RequestMeta {
  readonly ip: string;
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
): Promise<{ ok: true; sent: SendResult; fee: string } | Denied> {
  const { config: cfg, network: net, sponsor } = deps;
  let tx: Transaction;
  let sim: rpc.Api.SimulateTransactionResponse;
  try {
    const source = await net.getAccount(sponsor.publicKey());
    tx = new TransactionBuilder(source, { fee: "100", networkPassphrase: cfg.networkPassphrase })
      .addOperation(Operation.invokeHostFunction({ func: allowed.func, auth: [...allowed.auth] }))
      .setTimeout(60)
      .build();
    sim = await net.simulate(tx, "enforce");
  } catch {
    return deny("NETWORK_UNAVAILABLE");
  }
  if (rpc.Api.isSimulationError(sim)) return deny("SIMULATION_ERROR", sim.error.split("\n")[0]);
  if (rpc.Api.isSimulationRestore(sim)) return deny("SIMULATION_NEEDS_RESTORE");
  if (!rpc.Api.isSimulationSuccess(sim)) return deny("SIMULATION_ERROR");

  const ceiling = BigInt(cfg.feeCeilingStroops);
  if (BigInt(sim.minResourceFee) > ceiling)
    return deny("FEE_OVER_CEILING", `resource fee ${sim.minResourceFee}`);
  const prepared = rpc.assembleTransaction(tx, sim).build();
  if (BigInt(prepared.fee) > ceiling) return deny("FEE_OVER_CEILING", `fee ${prepared.fee}`);

  if (!matchesCheckedCall(prepared, allowed)) return deny("ASSEMBLY_MISMATCH");

  prepared.sign(sponsor);
  let sent: SendResult;
  try {
    sent = await net.send(prepared);
  } catch {
    return deny("NETWORK_UNAVAILABLE");
  }
  if (sent.status === "ERROR") return deny("SUBMIT_REJECTED", sent.error);
  if (sent.status === "TRY_AGAIN_LATER") return deny("NETWORK_BUSY");
  return { ok: true, sent, fee: prepared.fee };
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

  const ipKey = `relay:ip:${meta.ip}`;
  const blocked = await hitAll(
    deps.limits,
    [
      { key: ipKey, limit: cfg.relayLimits.perIpPerHour, windowMs: HOUR_MS },
      {
        key: `relay:wallet:${allowed.account}`,
        limit: cfg.relayLimits.perWalletPerHour,
        windowMs: HOUR_MS,
      },
    ],
    now,
  );
  if (blocked) return deny(blocked.rule.key === ipKey ? "RATE_LIMIT_IP" : "RATE_LIMIT_WALLET");

  const bad = await runChainChecks(allowed.checks, {
    config: cfg,
    network: net,
    reader: sponsor.publicKey(),
  });
  if (bad) return bad;

  const submitted = await (deps.queue ?? sponsorQueue).run(() => prepareAndSend(allowed, deps));
  if (!submitted.ok) return submitted;

  const polled = await net
    .poll(submitted.sent.hash)
    .catch(() => ({ status: "NOT_FOUND" as const }));
  if (polled.status === "FAILED") return deny("TX_FAILED", submitted.sent.hash);
  return {
    ok: true,
    action: allowed.action,
    account: allowed.account,
    hash: submitted.sent.hash,
    status: polled.status === "SUCCESS" ? "SUCCESS" : "PENDING",
    feeStroops: submitted.fee,
  };
}
