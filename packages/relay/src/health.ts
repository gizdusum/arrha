/**
 * Can the fee sponsor serve somebody right now? Asked by the server's own status job through
 * `GET /api/health`, so a stuck or misconfigured sponsor does not go unseen (25 Dec 2026).
 *
 * It sends a made-up wallet creation down the real pipeline ({@link sponsorCall}: allowlist, chain
 * checks, simulation, fee ceiling, signature) with a network whose `send` sends nothing. So it
 * costs nothing, leaves no wallet, and uses up nobody's limits.
 */
import { randomBytes } from "node:crypto";
import { Address, xdr } from "@stellar/stellar-sdk";
import { PASSKEY_PUBLIC_KEY_BYTES, type DecodedCall } from "./allowlist.ts";
import type { RelayConfig } from "./config.ts";
import type { DenyReason } from "./errors.ts";
import type { StellarNetwork } from "./network.ts";
import { MemoryRateLimitStore } from "./rate-limit.ts";
import { MemoryWalletRegistry } from "./registry.ts";
import {
  FEE_BUDGET_KEY,
  SUBMIT_WAIT_MS,
  SponsorLane,
  sponsorCall,
  sponsorQueue,
  type SponsorDeps,
} from "./sponsor.ts";

/** Whether the sponsor can serve, and what stopped it: a relay refusal or one of our own. */
export type RelayHealth =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: DenyReason | "LANE_STUCK" | "TIMEOUT" | "UNEXPECTED" };

/** The probe gives up after this long. */
export const HEALTH_TIMEOUT_MS = 40_000;

/** A wallet creation the allowlist accepts, for a passkey nobody has. */
function probeCall(cfg: RelayConfig): DecodedCall {
  const keyData = Buffer.concat([Buffer.from([4]), randomBytes(PASSKEY_PUBLIC_KEY_BYTES - 1 + 16)]);
  const passkey = xdr.ScVal.scvVec([
    xdr.ScVal.scvSymbol("External"),
    Address.fromString(cfg.webauthnVerifier).toScVal(),
    xdr.ScVal.scvBytes(keyData),
  ]);
  const func = xdr.HostFunction.hostFunctionTypeInvokeContract(
    new xdr.InvokeContractArgs({
      contractAddress: Address.fromString(cfg.factoryId).toScAddress(),
      functionName: "deploy",
      args: [xdr.ScVal.scvBytes(randomBytes(32)), xdr.ScVal.scvVec([passkey])],
    }),
  );
  return { ok: true, func, auth: [] };
}

/** `net` without the power to submit: `send` notes that it was reached and answers a refusal. */
function withoutSending(net: StellarNetwork, reached: () => void): StellarNetwork {
  return {
    latestLedger: () => net.latestLedger(),
    getAccount: (a) => net.getAccount(a),
    simulate: (tx, mode) => net.simulate(tx, mode),
    send: () => {
      reached();
      return Promise.resolve({ hash: "", status: "ERROR", error: "HEALTH_CHECK" });
    },
    poll: () => Promise.resolve({ status: "NOT_FOUND" }),
    overtaken: () => Promise.resolve(null),
    contractAsOf: (c) => net.contractAsOf(c),
    contractWasmHash: (c) => net.contractWasmHash(c),
    read: (source, c, fn, args) => net.read(source, c, fn, args),
    classicBalance: (a, asset) => net.classicBalance(a, asset),
    quoteXlm: (asset, amount) => net.quoteXlm(asset, amount),
  };
}

/**
 * Checks the live sponsor without spending: today's fee budget (in the real store), the live lane's
 * queue still moving, then a wallet creation up to the point of sending.
 *
 * @example
 * ```ts
 * const health = await checkSponsor({ config, sponsor, network, limits, registry });
 * if (!health.ok) console.warn(health.reason); // e.g. "FEE_OVER_CEILING"
 * ```
 */
export async function checkSponsor(deps: SponsorDeps): Promise<RelayHealth> {
  const { config: cfg, limits } = deps;
  const spent = await limits.count(FEE_BUDGET_KEY, deps.now?.() ?? Date.now());
  if (spent + cfg.feeCeilings.createWallet > cfg.relayLimits.feeBudgetStroopsPerDay)
    return { ok: false, reason: "FEE_BUDGET_EXHAUSTED" };

  // An empty task: it keeps nobody waiting, and it never runs behind a task that hangs.
  const moving = await (deps.queue ?? sponsorQueue).runWithin(
    SUBMIT_WAIT_MS,
    () => Promise.resolve(true),
    () => false,
  );
  if (!moving) return { ok: false, reason: "LANE_STUCK" };

  const seen = { send: false };
  const probe: SponsorDeps = {
    ...deps,
    network: withoutSending(deps.network, () => {
      seen.send = true;
    }),
    // Its own counters and lane, so that the probe never touches a visitor's.
    limits: new MemoryRateLimitStore(),
    registry: new MemoryWalletRegistry(),
    queue: new SponsorLane(),
  };
  const r = await sponsorCall(probeCall(cfg), { ip: "health", unmetered: true }, probe);
  if (seen.send) return { ok: true };
  return { ok: false, reason: r.ok ? "UNEXPECTED" : r.reason };
}

/** {@link checkSponsor} with a time limit; it never throws. */
export async function sponsorHealth(
  deps: SponsorDeps,
  timeoutMs: number = HEALTH_TIMEOUT_MS,
): Promise<RelayHealth> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<RelayHealth>((resolve) => {
    timer = setTimeout(() => {
      resolve({ ok: false, reason: "TIMEOUT" });
    }, timeoutMs);
  });
  try {
    return await Promise.race([checkSponsor(deps), late]);
  } catch {
    return { ok: false, reason: "UNEXPECTED" };
  } finally {
    clearTimeout(timer);
  }
}
