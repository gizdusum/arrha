/**
 * Test-USDC faucet. Gives a verified Arrha wallet a small amount of testnet
 * USDC once. Needs no browser: when the sponsor runs low it buys testnet USDC
 * with friendbot XLM through a path payment on the testnet DEX, then sends it
 * to the wallet with a Stellar Asset Contract transfer (C-addresses hold SAC
 * balances and cannot receive classic payments).
 */
import { Address, Asset, Operation, StrKey, TransactionBuilder, nativeToScVal, rpc, type Keypair } from "@stellar/stellar-sdk";
import { z } from "zod";
import { deny, type Denied } from "./allowlist.ts";
import type { RelayConfig } from "./config.ts";
import type { StellarNetwork } from "./network.ts";
import { DAY_MS, hitAll, type LimitRule, type RateLimitStore } from "./rate-limit.ts";
import { runChainChecks, serial } from "./sponsor.ts";

export const FaucetBodySchema = z.object({
  address: z.string().refine((s) => StrKey.isValidContract(s), "must be a C… wallet address"),
}).strict();

export interface FaucetDeps {
  config: RelayConfig;
  sponsor: Keypair;
  network: StellarNetwork;
  limits: RateLimitStore;
  now?: () => number;
}

export interface Dripped {
  ok: true;
  address: string;
  amount: string;
  hash: string;
  refillHash?: string;
}
export type FaucetResult = Dripped | Denied;

/** "12.5" → 125000000n (7 decimals). */
export function toUnits(amount: string): bigint {
  const m = /^(\d+)(?:\.(\d{1,7}))?$/.exec(amount);
  if (!m) throw new Error("bad amount");
  return BigInt(m[1]!) * 10_000_000n + BigInt((m[2] ?? "").padEnd(7, "0"));
}

export function fromUnits(units: bigint): string {
  const s = units.toString().padStart(8, "0");
  return `${s.slice(0, -7)}.${s.slice(-7)}`;
}

/** Wallet: once for good (a year-long window); IP and global: per day. */
export function faucetRules(cfg: RelayConfig, wallet: string, ip: string): LimitRule[] {
  return [
    { key: "faucet:total", limit: cfg.faucet.totalPerDay, windowMs: DAY_MS },
    { key: `faucet:ip:${ip}`, limit: cfg.faucet.perIpPerDay, windowMs: DAY_MS },
    { key: `faucet:wallet:${wallet}`, limit: 1, windowMs: 365 * DAY_MS },
  ];
}

async function submitClassic(deps: FaucetDeps, ops: ReturnType<typeof Operation.changeTrust>[]): Promise<string> {
  const { network: net, sponsor, config: cfg } = deps;
  const acc = await net.getAccount(sponsor.publicKey());
  const b = new TransactionBuilder(acc, { fee: "1000", networkPassphrase: cfg.networkPassphrase }).setTimeout(60);
  for (const op of ops) b.addOperation(op);
  const tx = b.build();
  tx.sign(sponsor);
  const sent = await net.send(tx);
  if (sent.status !== "PENDING" && sent.status !== "DUPLICATE") throw new Error(`classic tx ${sent.status} ${sent.error ?? ""}`);
  const p = await net.poll(sent.hash);
  if (p.status !== "SUCCESS") throw new Error(`classic tx ${p.status}`);
  return sent.hash;
}

/** Make sure the sponsor holds at least `need` USDC units; buy more on the DEX if not. */
export async function ensureSponsorUsdc(deps: FaucetDeps, need: bigint): Promise<string | undefined> {
  const { network: net, sponsor, config: cfg } = deps;
  const usdc = new Asset("USDC", cfg.usdcIssuer);
  const bal = await net.classicBalance(sponsor.publicKey(), usdc);
  const have = bal === null ? 0n : toUnits(bal);
  if (have >= need) return undefined;
  const buy = need * BigInt(cfg.faucet.refillDrips);
  const ops = [];
  if (bal === null) ops.push(Operation.changeTrust({ asset: usdc }));
  ops.push(
    Operation.pathPaymentStrictReceive({
      sendAsset: Asset.native(),
      sendMax: cfg.faucet.maxXlmPerRefill,
      destination: sponsor.publicKey(),
      destAsset: usdc,
      destAmount: fromUnits(buy),
      path: [],
    }),
  );
  return submitClassic(deps, ops);
}

export async function dripUsdc(address: string, meta: { ip: string }, deps: FaucetDeps): Promise<FaucetResult> {
  const now = deps.now?.() ?? Date.now();

  const notWallet = await runChainChecks([{ kind: "arrhaWallet", account: address }], deps);
  if (notWallet) return notWallet;

  const rules = faucetRules(deps.config, address, meta.ip);
  const blocked = await hitAll(deps.limits, rules, now);
  if (blocked) {
    const why = blocked.rule.key.startsWith("faucet:wallet:") ? "this wallet already received test USDC" : "faucet limit reached";
    return deny("RATE_LIMITED", why);
  }

  // One sponsor sequence number: run after any in-flight relay or faucet submission.
  const r = await serial(() => sendUsdc(address, deps));
  // A failed drip does not use up the wallet's (or the IP's) allowance.
  if (!r.ok) for (const rule of rules) await deps.limits.undo(rule.key, now);
  return r;
}

/**
 * Refill the sponsor from the DEX if needed, then transfer `cfg.faucet.amount`
 * USDC to `address` through the SAC. No verification or limits: callers do that.
 */
export async function sendUsdc(address: string, deps: FaucetDeps): Promise<FaucetResult> {
  const { config: cfg, network: net, sponsor } = deps;
  const amount = toUnits(cfg.faucet.amount);
  let refillHash: string | undefined;
  try {
    refillHash = await ensureSponsorUsdc(deps, amount);
  } catch {
    return deny("UNAVAILABLE", "could not refill faucet USDC on the testnet DEX");
  }

  try {
    const acc = await net.getAccount(sponsor.publicKey());
    const tx = new TransactionBuilder(acc, { fee: "100", networkPassphrase: cfg.networkPassphrase })
      .addOperation(
        Operation.invokeContractFunction({
          contract: cfg.usdcSacId,
          function: "transfer",
          args: [
            Address.fromString(sponsor.publicKey()).toScVal(),
            Address.fromString(address).toScVal(),
            nativeToScVal(amount, { type: "i128" }),
          ],
        }),
      )
      .setTimeout(60)
      .build();
    const sim = await net.simulate(tx, "record");
    if (!rpc.Api.isSimulationSuccess(sim)) {
      return deny("SIMULATION_FAILED", rpc.Api.isSimulationError(sim) ? sim.error.split("\n")[0]!.slice(0, 300) : "simulation failed");
    }
    const prepared = rpc.assembleTransaction(tx, sim).build();
    if (BigInt(prepared.fee) > BigInt(cfg.feeCeilingStroops)) {
      return deny("FEE_LIMIT_EXCEEDED", `fee ${prepared.fee} exceeds ceiling`);
    }
    prepared.sign(sponsor);
    const sent = await net.send(prepared);
    if (sent.status !== "PENDING" && sent.status !== "DUPLICATE") {
      return deny("ONCHAIN_FAILED", sent.error ?? sent.status);
    }
    const p = await net.poll(sent.hash);
    if (p.status === "FAILED") return deny("ONCHAIN_FAILED", `transaction ${sent.hash} failed`);
    return { ok: true, address, amount: cfg.faucet.amount, hash: sent.hash, ...(refillHash ? { refillHash } : {}) };
  } catch {
    return deny("UNAVAILABLE", "faucet transfer failed");
  }
}
