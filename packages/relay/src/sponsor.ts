/**
 * Fee sponsor pipeline: allowlist → rate limits → chain checks → rebuild with
 * the sponsor as source → simulate (enforce auth) → fee ceiling → sign → submit.
 * Every step fails closed.
 */
import { Address, Operation, TransactionBuilder, rpc, xdr, type Keypair } from "@stellar/stellar-sdk";
import { checkRelayCall, deny, type ChainCheck, type Decoded, type Denied, type Action } from "./allowlist.ts";
import type { RelayConfig } from "./config.ts";
import type { StellarNetwork } from "./network.ts";
import { HOUR_MS, hitAll, type RateLimitStore } from "./rate-limit.ts";
import { asAddress, asSymbolMap, sameXdr } from "./xdr.ts";

export interface SponsorDeps {
  config: RelayConfig;
  sponsor: Keypair;
  network: StellarNetwork;
  limits: RateLimitStore;
  now?: () => number;
}

export interface Sponsored {
  ok: true;
  action: Action;
  account: string;
  hash: string;
  status: "SUCCESS" | "PENDING";
  feeStroops: string;
}
export type SponsorResult = Sponsored | Denied;

/** Run the chain-state checks an allowed call carries. */
export async function runChainChecks(
  checks: ChainCheck[],
  deps: Pick<SponsorDeps, "config" | "network" | "sponsor">,
): Promise<Denied | null> {
  const { config: cfg, network: net } = deps;
  const source = deps.sponsor.publicKey();
  const addr = (a: string) => Address.fromString(a).toScVal();
  for (const c of checks) {
    try {
      if (c.kind === "arrhaWallet") {
        const wasm = await net.contractWasmHash(c.account);
        if (wasm !== cfg.accountWasmHash) return deny("UNAUTHORIZED", "not an Arrha wallet (account wasm)");
        const token = await net.read(source, cfg.policyId, "guarded_token", [addr(c.account)]);
        if (asAddress(token) !== cfg.usdcSacId) return deny("UNAUTHORIZED", "not an Arrha wallet (no USDC guard)");
      } else {
        const v = await net.read(source, cfg.policyId, "get_hold", [addr(c.account), xdr.ScVal.scvU32(c.ruleId)]);
        const hold = asSymbolMap(v);
        if (!hold) return deny("UNAUTHORIZED", "no such hold");
        if (asAddress(hold.get("token")) !== cfg.usdcSacId) return deny("UNAUTHORIZED", "hold is not in USDC");
        const merchant = asAddress(hold.get("merchant"));
        if (!merchant || !c.merchants.includes(merchant)) return deny("UNAUTHORIZED", "signer is not the hold's merchant");
      }
    } catch {
      return deny("UNAVAILABLE", "could not verify chain state");
    }
  }
  return null;
}


/** Serialize submissions so the sponsor's sequence number never races. */
let queue: Promise<unknown> = Promise.resolve();
export function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

export interface SponsorRequestMeta {
  ip: string;
}

export async function sponsorCall(decoded: Decoded, meta: SponsorRequestMeta, deps: SponsorDeps): Promise<SponsorResult> {
  const { config: cfg, network: net, sponsor } = deps;
  const now = deps.now?.() ?? Date.now();

  let latest: number;
  try {
    latest = await net.latestLedger();
  } catch {
    return deny("UNAVAILABLE", "network unavailable");
  }
  const decision = checkRelayCall(decoded.func, decoded.auth, cfg, { latestLedger: latest, sponsor: sponsor.publicKey() });
  if (!decision.ok) return decision;

  const blocked = await hitAll(
    deps.limits,
    [
      { key: `relay:ip:${meta.ip}`, limit: cfg.relayLimits.perIpPerHour, windowMs: HOUR_MS },
      { key: `relay:wallet:${decision.account}`, limit: cfg.relayLimits.perWalletPerHour, windowMs: HOUR_MS },
    ],
    now,
  );
  if (blocked) return deny("RATE_LIMITED", `rate limit reached; retry in ${Math.ceil(blocked.retryAfterMs / 1000)} s`);

  const bad = await runChainChecks(decision.checks, deps);
  if (bad) return bad;

  return serial(async () => {
    let source;
    try {
      source = await net.getAccount(sponsor.publicKey());
    } catch {
      return deny("UNAVAILABLE", "sponsor account unavailable");
    }
    const tx = new TransactionBuilder(source, { fee: "100", networkPassphrase: cfg.networkPassphrase })
      .addOperation(Operation.invokeHostFunction({ func: decision.func, auth: decision.auth }))
      .setTimeout(60)
      .build();

    let sim: rpc.Api.SimulateTransactionResponse;
    try {
      sim = await net.simulate(tx);
    } catch {
      return deny("UNAVAILABLE", "simulation unavailable");
    }
    if (!rpc.Api.isSimulationSuccess(sim) || rpc.Api.isSimulationRestore(sim)) {
      const msg = rpc.Api.isSimulationError(sim) ? sim.error : "simulation needs a restore";
      return deny("SIMULATION_FAILED", msg.split("\n")[0]!.slice(0, 300));
    }
    if (BigInt(sim.minResourceFee) > BigInt(cfg.feeCeilingStroops)) {
      return deny("FEE_LIMIT_EXCEEDED", `resource fee ${sim.minResourceFee} exceeds ceiling ${cfg.feeCeilingStroops}`);
    }
    const prepared = rpc.assembleTransaction(tx, sim).build();
    if (BigInt(prepared.fee) > BigInt(cfg.feeCeilingStroops)) {
      return deny("FEE_LIMIT_EXCEEDED", `fee ${prepared.fee} exceeds ceiling ${cfg.feeCeilingStroops}`);
    }
    // The signed auth must go on chain exactly as checked.
    const op = prepared.operations[0];
    if (
      prepared.operations.length !== 1 ||
      op?.type !== "invokeHostFunction" ||
      op.auth?.length !== decision.auth.length ||
      op.auth.some((a, i) => !sameXdr(a, decision.auth[i]!)) ||
      !sameXdr(op.func, decision.func)
    ) {
      return deny("UNAUTHORIZED", "assembled transaction differs from the checked call");
    }
    prepared.sign(sponsor);
    let sent;
    try {
      sent = await net.send(prepared);
    } catch {
      return deny("UNAVAILABLE", "submission failed");
    }
    if (sent.status === "ERROR") return deny("ONCHAIN_FAILED", sent.error ?? "transaction rejected");
    if (sent.status === "TRY_AGAIN_LATER") return deny("UNAVAILABLE", "network busy, try again");
    return { sent, fee: prepared.fee };
  }).then(async (r) => {
    if ("ok" in r) return r;
    const polled = await net.poll(r.sent.hash).catch(() => ({ status: "NOT_FOUND" as const }));
    if (polled.status === "FAILED") return deny("ONCHAIN_FAILED", `transaction ${r.sent.hash} failed`);
    return {
      ok: true as const,
      action: decision.action,
      account: decision.account,
      hash: r.sent.hash,
      status: polled.status === "SUCCESS" ? ("SUCCESS" as const) : ("PENDING" as const),
      feeStroops: r.fee,
    };
  });
}
