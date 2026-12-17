/**
 * Test-USDC faucet. Gives a verified Arrha wallet a small amount of testnet USDC
 * once. Needs no browser: when the sponsor runs low it buys testnet USDC with
 * friendbot XLM through a path payment on the testnet DEX, then sends it to the
 * wallet with a Stellar Asset Contract transfer (C-addresses hold SAC balances
 * and cannot receive classic payments).
 */
import {
  Address,
  Asset,
  Operation,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  type Keypair,
  type xdr,
} from "@stellar/stellar-sdk";
import { z } from "zod";
import { runChainChecks } from "./chain.ts";
import type { RelayConfig } from "./config.ts";
import { deny, type Denied, type DenyReason } from "./errors.ts";
import type { StellarNetwork } from "./network.ts";
import { DAY_MS, hitAll, undoAll, type LimitRule, type RateLimitStore } from "./rate-limit.ts";
import { sponsorQueue, type RequestMeta, type SerialQueue } from "./sponsor.ts";

/** Faucet request body. */
export const FaucetBodySchema = z.strictObject({
  address: z.string().refine((s) => StrKey.isValidContract(s), "must be a C… wallet address"),
});

/** Everything the faucet needs; inject fakes in tests. */
export interface FaucetDeps {
  readonly config: RelayConfig;
  readonly sponsor: Keypair;
  readonly network: StellarNetwork;
  readonly limits: RateLimitStore;
  readonly queue?: SerialQueue;
  readonly now?: () => number;
}

/** Test USDC sent. */
export interface Dripped {
  readonly ok: true;
  readonly address: string;
  readonly amount: string;
  readonly hash: string;
  /** Set when the sponsor first bought USDC on the DEX. */
  readonly refillHash?: string;
}

/** Outcome of {@link dripUsdc} / {@link sendUsdc}. */
export type FaucetResult = Dripped | Denied;

const UNITS_PER_TOKEN = 10_000_000n;

/**
 * Decimal amount → smallest units (7 decimals). Throws on more than 7 decimals.
 *
 * @example
 * ```ts
 * toUnits("12.5"); // 125000000n
 * ```
 */
export function toUnits(amount: string): bigint {
  const m = /^(\d+)(?:\.(\d{1,7}))?$/.exec(amount);
  const whole = m?.[1];
  if (whole === undefined) throw new RangeError(`not a 7-decimal amount: ${amount}`);
  return BigInt(whole) * UNITS_PER_TOKEN + BigInt((m?.[2] ?? "").padEnd(7, "0"));
}

/**
 * Smallest units → decimal string with 7 places (the form classic operations take).
 *
 * @example
 * ```ts
 * fromUnits(2_000_000_000n); // "200.0000000"
 * ```
 */
export function fromUnits(units: bigint): string {
  const s = units.toString().padStart(8, "0");
  return `${s.slice(0, -7)}.${s.slice(-7)}`;
}

/**
 * The limits one drip counts against: the wallet once for good (a year-long window),
 * the IP and the whole faucet per day. Each rule names the reason it refuses with.
 *
 * @example
 * ```ts
 * faucetRules(config, "C…", "1.2.3.4").map((r) => r.reason);
 * // ["FAUCET_LIMIT_TOTAL", "FAUCET_LIMIT_IP", "FAUCET_ALREADY_GIVEN"]
 * ```
 */
export function faucetRules(
  cfg: RelayConfig,
  wallet: string,
  ip: string,
): readonly (LimitRule & { readonly reason: DenyReason })[] {
  return [
    {
      key: "faucet:total",
      limit: cfg.faucet.totalPerDay,
      windowMs: DAY_MS,
      reason: "FAUCET_LIMIT_TOTAL",
    },
    {
      key: `faucet:ip:${ip}`,
      limit: cfg.faucet.perIpPerDay,
      windowMs: DAY_MS,
      reason: "FAUCET_LIMIT_IP",
    },
    {
      key: `faucet:wallet:${wallet}`,
      limit: 1,
      windowMs: 365 * DAY_MS,
      reason: "FAUCET_ALREADY_GIVEN",
    },
  ];
}

async function submitClassic(deps: FaucetDeps, ops: xdr.Operation[]): Promise<string> {
  const { network: net, sponsor, config: cfg } = deps;
  const acc = await net.getAccount(sponsor.publicKey());
  const builder = new TransactionBuilder(acc, {
    fee: "1000",
    networkPassphrase: cfg.networkPassphrase,
  }).setTimeout(60);
  for (const op of ops) builder.addOperation(op);
  const tx = builder.build();
  tx.sign(sponsor);
  const sent = await net.send(tx);
  if (sent.status !== "PENDING" && sent.status !== "DUPLICATE")
    throw new Error(`refill ${sent.status}`);
  const polled = await net.poll(sent.hash);
  if (polled.status !== "SUCCESS") throw new Error(`refill ${polled.status}`);
  return sent.hash;
}

/**
 * Make sure the sponsor holds at least `need` USDC units; if not, buy
 * `need × refillDrips` on the testnet DEX (adding the trustline first if missing),
 * spending at most `maxXlmPerRefill` XLM. Returns the refill hash, or undefined if
 * no refill was needed. Throws on failure.
 *
 * @example
 * ```ts
 * await ensureSponsorUsdc(deps, toUnits("50")); // "ab12…" or undefined
 * ```
 */
export async function ensureSponsorUsdc(
  deps: FaucetDeps,
  need: bigint,
): Promise<string | undefined> {
  const { network: net, sponsor, config: cfg } = deps;
  const usdc = new Asset("USDC", cfg.usdcIssuer);
  const balance = await net.classicBalance(sponsor.publicKey(), usdc);
  if (balance !== null && toUnits(balance) >= need) return undefined;
  const ops: xdr.Operation[] = [];
  if (balance === null) ops.push(Operation.changeTrust({ asset: usdc }));
  ops.push(
    Operation.pathPaymentStrictReceive({
      sendAsset: Asset.native(),
      sendMax: cfg.faucet.maxXlmPerRefill,
      destination: sponsor.publicKey(),
      destAsset: usdc,
      destAmount: fromUnits(need * BigInt(cfg.faucet.refillDrips)),
      path: [],
    }),
  );
  return submitClassic(deps, ops);
}

/**
 * Refill the sponsor from the DEX if needed, then transfer `faucet.amount` USDC to
 * `address` through the SAC. No verification and no limits: {@link dripUsdc} does that.
 * Call inside the sponsor queue.
 *
 * @example
 * ```ts
 * const r = await sendUsdc("C…", deps);
 * if (r.ok) console.log(r.hash);
 * ```
 */
export async function sendUsdc(address: string, deps: FaucetDeps): Promise<FaucetResult> {
  const { config: cfg, network: net, sponsor } = deps;
  const amount = toUnits(cfg.faucet.amount);
  let refillHash: string | undefined;
  try {
    refillHash = await ensureSponsorUsdc(deps, amount);
  } catch {
    return deny("FAUCET_REFILL_FAILED");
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
    if (rpc.Api.isSimulationError(sim)) return deny("SIMULATION_ERROR", sim.error.split("\n")[0]);
    if (!rpc.Api.isSimulationSuccess(sim)) return deny("SIMULATION_ERROR");
    const prepared = rpc.assembleTransaction(tx, sim).build();
    if (BigInt(prepared.fee) > BigInt(cfg.feeCeilingStroops))
      return deny("FEE_OVER_CEILING", `fee ${prepared.fee}`);
    prepared.sign(sponsor);
    const sent = await net.send(prepared);
    if (sent.status === "TRY_AGAIN_LATER") return deny("NETWORK_BUSY");
    if (sent.status === "ERROR") return deny("SUBMIT_REJECTED", sent.error);
    const polled = await net.poll(sent.hash);
    if (polled.status === "FAILED") return deny("TX_FAILED", sent.hash);
    return {
      ok: true,
      address,
      amount: cfg.faucet.amount,
      hash: sent.hash,
      ...(refillHash === undefined ? {} : { refillHash }),
    };
  } catch {
    return deny("NETWORK_UNAVAILABLE");
  }
}

/**
 * Give a verified Arrha wallet test USDC once. Refuses wallets that are not Arrha
 * wallets, repeat requests, and requests over the IP or daily limits. A failed drip
 * does not use up any allowance.
 *
 * @example
 * ```ts
 * const r = await dripUsdc("C…", { ip }, { config, sponsor, network, limits });
 * if (!r.ok) console.log(r.reason); // e.g. "FAUCET_ALREADY_GIVEN", "NOT_ARRHA_WALLET"
 * ```
 */
export async function dripUsdc(
  address: string,
  meta: RequestMeta,
  deps: FaucetDeps,
): Promise<FaucetResult> {
  const now = deps.now?.() ?? Date.now();
  const notWallet = await runChainChecks([{ kind: "arrhaWallet", account: address }], {
    config: deps.config,
    network: deps.network,
    reader: deps.sponsor.publicKey(),
  });
  if (notWallet) return notWallet;

  const rules = faucetRules(deps.config, address, meta.ip);
  const blocked = await hitAll(deps.limits, rules, now);
  if (blocked) {
    const rule = rules.find((r) => r.key === blocked.rule.key);
    return deny(rule?.reason ?? "FAUCET_LIMIT_TOTAL");
  }

  const result = await (deps.queue ?? sponsorQueue).run(() => sendUsdc(address, deps));
  if (!result.ok) await undoAll(deps.limits, rules, now);
  return result;
}
