/**
 * Test-USDC faucet. Gives an Arrha wallet created through this relay a small amount
 * of testnet USDC once. Needs no browser: when the sponsor runs low it buys testnet USDC with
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
import { failureCounter } from "./failures.ts";
import type { WalletRegistry } from "./registry.ts";
import {
  TX_TIMEOUT_S,
  chargeFee,
  sponsorQueue,
  type RequestMeta,
  type SponsorLane,
} from "./sponsor.ts";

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
  /** Wallets the relay deployed; the faucet serves only those. */
  readonly registry: WalletRegistry;
  readonly queue?: SponsorLane;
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
 * The limits one drip counts against, in the order they are applied: the IP per day
 * (counted for every attempt, before any network lookup), then the whole faucet per day
 * and the wallet once for good (a year-long window). Each rule names its refusal.
 *
 * @example
 * ```ts
 * faucetRules(config, "C…", "1.2.3.4").map((r) => r.reason);
 * // ["FAUCET_LIMIT_IP", "FAUCET_LIMIT_TOTAL", "FAUCET_ALREADY_GIVEN"]
 * ```
 */
export function faucetRules(
  cfg: RelayConfig,
  wallet: string,
  ip: string,
): readonly (LimitRule & { readonly reason: DenyReason })[] {
  return [
    {
      key: `faucet:ip:${ip}`,
      limit: cfg.faucet.perIpPerDay,
      windowMs: DAY_MS,
      reason: "FAUCET_LIMIT_IP",
    },
    {
      key: "faucet:total",
      limit: cfg.faucet.totalPerDay,
      windowMs: DAY_MS,
      reason: "FAUCET_LIMIT_TOTAL",
    },
    {
      key: `faucet:wallet:${wallet}`,
      limit: 1,
      windowMs: 365 * DAY_MS,
      reason: "FAUCET_ALREADY_GIVEN",
    },
  ];
}

/** Store key for the faucet's daily XLM spend on refills, in stroops. */
export const XLM_BUDGET_KEY = "faucet:xlm:day";

/** Fee per classic operation the faucet offers (stroops). */
const CLASSIC_FEE_PER_OP = 1_000;

function lane(deps: FaucetDeps): SponsorLane {
  return deps.queue ?? sponsorQueue;
}

/**
 * A classic transaction's outcome. `spent` is true once the network accepted it: from
 * then on it may land (even if polling timed out), so budgets must not be given back.
 */
type ClassicResult = { ok: true; hash: string } | (Denied & { readonly spent: boolean });

const failed = (d: Denied, spent: boolean): ClassicResult => ({ ...d, spent });

/** Sign, charge, send and wait for a classic transaction. Call inside the lane. */
async function submitClassic(
  deps: FaucetDeps,
  ops: readonly xdr.Operation[],
  now: number,
): Promise<ClassicResult> {
  const { network: net, sponsor, config: cfg } = deps;
  const l = lane(deps);
  const builder = new TransactionBuilder(await l.account(net, sponsor.publicKey(), now), {
    fee: String(CLASSIC_FEE_PER_OP),
    networkPassphrase: cfg.networkPassphrase,
  }).setTimeout(TX_TIMEOUT_S);
  for (const op of ops) builder.addOperation(op);
  const tx = builder.build();
  const charged = await chargeFee(deps, tx.fee, now);
  if (!charged.ok) return failed(charged, false);
  tx.sign(sponsor);
  const sent = await net.send(tx);
  if (sent.status !== "PENDING" && sent.status !== "DUPLICATE") {
    if (sent.status === "ERROR") l.resync();
    await deps.limits.undo(charged.receipt);
    return failed(deny("FAUCET_REFILL_FAILED", sent.status), false);
  }
  l.sent(tx, now);
  const polled = await net.poll(sent.hash);
  return polled.status === "SUCCESS"
    ? { ok: true, hash: sent.hash }
    : failed(deny("FAUCET_REFILL_FAILED", polled.status), true);
}

/**
 * Make sure the sponsor holds at least `need` USDC units. If not, buy a batch on the
 * testnet DEX (adding the trustline first if missing). The batch is `refillDrips` drips,
 * or fewer so that it fits what is left of the daily XLM budget even at the price cap
 * (`maxXlmPerUsdc`); at least one drip, or `FAUCET_XLM_BUDGET`. The order book is quoted
 * first; a quote above the cap is refused, and `sendMax` is the quote plus 1 %, never above
 * the cap. The budget is charged `sendMax` and given back only if the transaction was
 * never accepted. Returns the refill hash (none if no refill was needed) or a refusal.
 * Call inside the lane.
 *
 * @example
 * ```ts
 * const r = await ensureSponsorUsdc(deps, toUnits("50"), Date.now());
 * if (!r.ok) console.log(r.reason); // e.g. "FAUCET_PRICE_TOO_HIGH"
 * ```
 */
export async function ensureSponsorUsdc(
  deps: FaucetDeps,
  need: bigint,
  now: number,
): Promise<{ ok: true; hash?: string } | Denied> {
  const { network: net, sponsor, config: cfg } = deps;
  const usdc = new Asset("USDC", cfg.usdcIssuer);
  const balance = await net.classicBalance(sponsor.publicKey(), usdc);
  if (balance !== null && toUnits(balance) >= need) return { ok: true };

  const budget = toUnits(cfg.faucet.xlmBudgetPerDay);
  const left = budget - BigInt(await deps.limits.count(XLM_BUDGET_KEY, now));
  const capPerDrip = (need * toUnits(cfg.faucet.maxXlmPerUsdc)) / UNITS_PER_TOKEN;
  const fit = capPerDrip > 0n ? left / capPerDrip : 0n;
  const drips = fit < BigInt(cfg.faucet.refillDrips) ? fit : BigInt(cfg.faucet.refillDrips);
  if (drips < 1n) return deny("FAUCET_XLM_BUDGET");

  const buy = need * drips;
  const quote = await net.quoteXlm(usdc, fromUnits(buy));
  if (quote === null) return deny("FAUCET_REFILL_FAILED", "no direct DEX liquidity");
  const quoted = toUnits(quote);
  const cap = capPerDrip * drips;
  if (quoted > cap) return deny("FAUCET_PRICE_TOO_HIGH", `quote ${quote} XLM`);
  const withSlippage = quoted + quoted / 100n + 1n;
  const sendMax = withSlippage < cap ? withSlippage : cap;

  const charged = await deps.limits.hit(
    XLM_BUDGET_KEY,
    Number(budget),
    DAY_MS,
    now,
    Number(sendMax),
  );
  if (!charged.allowed) return deny("FAUCET_XLM_BUDGET");

  const ops: xdr.Operation[] = [];
  if (balance === null) ops.push(Operation.changeTrust({ asset: usdc }));
  ops.push(
    Operation.pathPaymentStrictReceive({
      sendAsset: Asset.native(),
      sendMax: fromUnits(sendMax),
      destination: sponsor.publicKey(),
      destAsset: usdc,
      destAmount: fromUnits(buy),
      path: [],
    }),
  );
  const r = await submitClassic(deps, ops, now);
  if (r.ok) return r;
  if (!r.spent) await deps.limits.undo(charged.receipt);
  return deny(r.reason, r.detail);
}

/**
 * Refill the sponsor from the DEX if needed, then transfer `faucet.amount` USDC to
 * `address` through the SAC. No verification and no limits: {@link dripUsdc} does that.
 * Call inside the sponsor lane.
 *
 * @example
 * ```ts
 * const r = await sendUsdc("C…", deps);
 * if (r.ok) console.log(r.hash);
 * ```
 */
export async function sendUsdc(
  address: string,
  deps: FaucetDeps,
  now: number = deps.now?.() ?? Date.now(),
): Promise<FaucetResult> {
  const { config: cfg, network: net, sponsor } = deps;
  const l = lane(deps);
  const amount = toUnits(cfg.faucet.amount);
  let refill: { ok: true; hash?: string } | Denied;
  try {
    refill = await ensureSponsorUsdc(deps, amount, now);
  } catch {
    return deny("FAUCET_REFILL_FAILED");
  }
  if (!refill.ok) return refill;
  const refillHash = refill.hash;

  try {
    const acc = await l.account(net, sponsor.publicKey(), now);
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
      .setTimeout(TX_TIMEOUT_S)
      .build();
    const sim = await net.simulate(tx, "record");
    if (rpc.Api.isSimulationError(sim)) return deny("SIMULATION_ERROR", sim.error.split("\n")[0]);
    if (!rpc.Api.isSimulationSuccess(sim)) return deny("SIMULATION_ERROR");
    const prepared = rpc.assembleTransaction(tx, sim).build();
    if (BigInt(prepared.fee) > BigInt(cfg.feeCeilings.faucetTransfer))
      return deny("FEE_OVER_CEILING", `fee ${prepared.fee}`);
    const charged = await chargeFee(deps, prepared.fee, now);
    if (!charged.ok) return charged;
    prepared.sign(sponsor);
    const sent = await net.send(prepared);
    if (sent.status === "TRY_AGAIN_LATER" || sent.status === "ERROR") {
      if (sent.status === "ERROR") l.resync();
      await deps.limits.undo(charged.receipt);
      return sent.status === "ERROR" ? deny("SUBMIT_REJECTED", sent.error) : deny("NETWORK_BUSY");
    }
    l.sent(prepared, now);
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
 * Give an Arrha wallet this relay deployed test USDC once.
 *
 * A request that fails verification (not an Arrha wallet, not deployed by this relay)
 * is counted only in the client's one-minute failure window, never in the daily quotas,
 * so junk cannot use up real users' allowance; a client that keeps sending junk is
 * refused without lookups for at most a minute. Verified requests then count against
 * the IP, the daily total and the once-per-wallet limits. A drip that fails on our side
 * gives every allowance back.
 *
 * @example
 * ```ts
 * const r = await dripUsdc("C…", { ip }, { config, sponsor, network, limits, registry });
 * if (!r.ok) console.log(r.reason); // e.g. "FAUCET_ALREADY_GIVEN", "NOT_ARRHA_WALLET"
 * ```
 */
export async function dripUsdc(
  address: string,
  meta: RequestMeta,
  deps: FaucetDeps,
): Promise<FaucetResult> {
  const now = deps.now?.() ?? Date.now();
  const fails = failureCounter(
    deps.limits,
    "faucet",
    meta.ip,
    deps.config.relayLimits.failuresPerMinute,
    now,
  );
  if (await fails.blocked()) return deny("RATE_LIMIT_FAILURES");
  const refuse = async (d: Denied): Promise<Denied> => {
    await fails.record(d.reason);
    return d;
  };

  // A deployment the relay sent but never saw confirmed still counts once the chain shows it.
  const recorded = await deps.registry.has(address);
  if (!recorded && !(await deps.registry.sentByRelay(address)))
    return refuse(deny("FAUCET_WALLET_NOT_SPONSORED"));
  const notWallet = await runChainChecks([{ kind: "arrhaWallet", account: address }], {
    config: deps.config,
    network: deps.network,
    reader: deps.sponsor.publicKey(),
  });
  if (notWallet) return refuse(notWallet);
  if (!recorded && !(await deps.registry.add(address)))
    return refuse(deny("FAUCET_WALLET_NOT_SPONSORED"));

  const counted = await hitAll(deps.limits, faucetRules(deps.config, address, meta.ip), now);
  if (!counted.ok) return deny(counted.rule.reason);

  const result = await lane(deps).run(() => sendUsdc(address, deps, now));
  if (!result.ok) await undoAll(deps.limits, counted.receipts);
  return result;
}
