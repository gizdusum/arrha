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
  scValToNative,
  rpc,
  type Keypair,
  type xdr,
} from "@stellar/stellar-sdk";
import { z } from "zod";
import { assembleCall, signAssembled } from "./assemble.ts";
import { runChainChecks } from "./chain.ts";
import type { RelayConfig } from "./config.ts";
import { deny, type Denied, type DenyReason } from "./errors.ts";
import type { SendResult, StellarNetwork } from "./network.ts";
import {
  DAY_MS,
  HOUR_MS,
  hitAll,
  undoAll,
  type HitReceipt,
  type LimitRule,
  type RateLimitStore,
} from "./rate-limit.ts";
import { failureCounter } from "./failures.ts";
import type { WalletRegistry } from "./registry.ts";
import {
  SUBMIT_WAIT_MS,
  TX_TIMEOUT_S,
  buildAgain,
  checksInTime,
  chargeFee,
  laneUntil,
  pollAttempts,
  sendWhenFree,
  sponsorQueue,
  type RequestMeta,
  type SponsorLane,
} from "./sponsor.ts";
import { hex } from "./xdr.ts";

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
  /** Waits between sends while the network is busy (tests replace it). */
  readonly sleep?: (ms: number) => Promise<void>;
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
export type FaucetResult =
  | Dripped
  /** `maySend`: the transfer was sent and nobody knows whether it landed, or still will. */
  | (Denied & { readonly maySend?: true });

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
      key: walletKey(wallet),
      limit: 1,
      windowMs: 365 * DAY_MS,
      reason: "FAUCET_ALREADY_GIVEN",
    },
  ];
}

/** Store key of the once-per-wallet first drip. */
export const walletKey = (wallet: string): string => `faucet:wallet:${wallet}`;

/**
 * The limits a top-up counts against: the same IP and daily total as a drip, then the wallet
 * once per `faucet.topUpEveryHours`.
 *
 * @example
 * ```ts
 * topUpRules(config, "C…", "1.2.3.4").map((r) => r.reason);
 * // ["FAUCET_LIMIT_IP", "FAUCET_LIMIT_TOTAL", "FAUCET_TOPUP_TOO_SOON"]
 * ```
 */
export function topUpRules(
  cfg: RelayConfig,
  wallet: string,
  ip: string,
): readonly (LimitRule & { readonly reason: DenyReason })[] {
  const [byIp, total] = faucetRules(cfg, wallet, ip);
  if (byIp === undefined || total === undefined) throw new Error("faucet rules changed");
  return [
    byIp,
    total,
    {
      key: `faucet:topup:${wallet}`,
      limit: 1,
      windowMs: cfg.faucet.topUpEveryHours * HOUR_MS,
      reason: "FAUCET_TOPUP_TOO_SOON",
    },
  ];
}

/**
 * How much a top-up sends: enough to bring `balance` back to `faucet.amount`, or null when the
 * wallet holds `faucet.topUpBelow` or more. A top-up never leaves a wallet above
 * `faucet.amount`, whatever it held.
 *
 * @example
 * ```ts
 * topUpAmount(config, toUnits("110")); // 1_400_000_000n (140 USDC, back to 250)
 * topUpAmount(config, toUnits("200")); // null
 * ```
 */
export function topUpAmount(cfg: RelayConfig, balance: bigint): bigint | null {
  if (balance < 0n || balance >= toUnits(cfg.faucet.topUpBelow)) return null;
  const amount = toUnits(cfg.faucet.amount) - balance;
  return amount > 0n ? amount : null;
}

/** The wallet's test-USDC balance on chain (its SAC `balance`), or null if it cannot be read. */
async function walletUsdc(deps: FaucetDeps, address: string): Promise<bigint | null> {
  try {
    const v: unknown = scValToNative(
      await deps.network.read(deps.sponsor.publicKey(), deps.config.usdcSacId, "balance", [
        Address.fromString(address).toScVal(),
      ]),
    );
    return typeof v === "bigint" ? v : null;
  } catch {
    return null;
  }
}

/** "140.0000000" → "140", "12.5000000" → "12.5". */
const plain = (units: bigint): string => fromUnits(units).replace(/\.?0+$/, "");

/** Store key for the faucet's daily XLM spend on refills, in stroops. */
export const XLM_BUDGET_KEY = "faucet:xlm:day";

/** Fee per classic operation the faucet offers (stroops). */
const CLASSIC_FEE_PER_OP = 1_000;

function lane(deps: FaucetDeps): SponsorLane {
  return deps.queue ?? sponsorQueue;
}

/** Runs a transfer in the sponsor's lane, or refuses if its turn does not come in time. */
function inLane(
  deps: FaucetDeps,
  arrived: number,
  task: () => Promise<FaucetResult>,
): Promise<FaucetResult> {
  const waited = (deps.now ?? Date.now)() - arrived;
  return lane(deps).runWithin(SUBMIT_WAIT_MS - waited, task, () => deny("NETWORK_BUSY"));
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
  leave: number,
  tries = 0,
): Promise<ClassicResult> {
  const { network: net, sponsor, config: cfg } = deps;
  const l = lane(deps);
  const clock = deps.now ?? Date.now;
  if (clock() >= leave) return failed(deny("NETWORK_BUSY"), false);
  const builder = new TransactionBuilder(await l.account(net, sponsor.publicKey(), clock()), {
    fee: String(CLASSIC_FEE_PER_OP),
    networkPassphrase: cfg.networkPassphrase,
  }).setTimeout(TX_TIMEOUT_S);
  for (const op of ops) builder.addOperation(op);
  const tx = builder.build();
  if (clock() >= leave) return failed(deny("NETWORK_BUSY"), false);
  const charged = await chargeFee(deps, tx.fee, now);
  if (!charged.ok) return failed(charged, false);
  tx.sign(sponsor);
  let sent: SendResult;
  try {
    sent = await sendWhenFree(deps, tx, now + SUBMIT_WAIT_MS);
  } catch {
    // No answer: the network may have it, so it is followed by its hash like one it accepted.
    sent = { hash: hex(tx.hash()), status: "PENDING" };
  }
  if (sent.status !== "PENDING" && sent.status !== "DUPLICATE") {
    await deps.limits.undo(charged.receipt);
    if (sent.error === "txBadSeq" && (await buildAgain(deps, l, tries, now + SUBMIT_WAIT_MS)))
      return submitClassic(deps, ops, now, leave, tries + 1);
    if (sent.status === "ERROR") l.resync();
    return failed(deny("FAUCET_REFILL_FAILED", sent.status), false);
  }
  l.sent(tx, clock());
  const polled = await net
    .poll(sent.hash, pollAttempts(now, clock(), leave))
    .catch(() => ({ status: "NOT_FOUND" as const }));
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
 * never accepted. Returns the refill hash (none if no refill was needed) or a refusal. No step
 * starts after `leave` ({@link laneUntil}).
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
  leave: number = laneUntil(now, (deps.now ?? Date.now)()),
): Promise<{ ok: true; hash?: string } | Denied> {
  const { network: net, sponsor, config: cfg } = deps;
  const usdc = new Asset("USDC", cfg.usdcIssuer);
  const balance = await net.classicBalance(sponsor.publicKey(), usdc);
  if (balance !== null && toUnits(balance) >= need) return { ok: true };
  const clock = deps.now ?? Date.now;
  if (clock() >= leave) return deny("NETWORK_BUSY");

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
  const r = await submitClassic(deps, ops, now, leave);
  if (r.ok) return r;
  if (!r.spent) await deps.limits.undo(charged.receipt);
  return deny(r.reason, r.detail);
}

/**
 * Refill the sponsor from the DEX if needed, then transfer `amount` units (by default
 * `faucet.amount`) of USDC to `address` through the SAC. No verification and no limits:
 * {@link dripUsdc} does that.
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
  amount: bigint = toUnits(deps.config.faucet.amount),
): Promise<FaucetResult> {
  // This runs in the lane, so its turn starts here.
  const leave = laneUntil(now, (deps.now ?? Date.now)());
  let refill: { ok: true; hash?: string } | Denied;
  try {
    refill = await ensureSponsorUsdc(deps, amount, now, leave);
  } catch {
    return deny("FAUCET_REFILL_FAILED");
  }
  if (!refill.ok) return refill;
  return transfer(address, deps, now, amount, refill.hash, leave);
}

/** The transfer itself, built again after a refused sequence number ({@link buildAgain}). */
async function transfer(
  address: string,
  deps: FaucetDeps,
  now: number,
  amount: bigint,
  refillHash: string | undefined,
  leave: number,
  tries = 0,
): Promise<FaucetResult> {
  const { config: cfg, network: net, sponsor } = deps;
  const l = lane(deps);
  const clock = deps.now ?? Date.now;
  if (clock() >= leave) return deny("NETWORK_BUSY");
  let sending = false;
  try {
    const acc = await l.account(net, sponsor.publicKey(), clock());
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
    if (clock() >= leave) return deny("NETWORK_BUSY");
    const sim = await net.simulate(tx, "record");
    if (rpc.Api.isSimulationError(sim)) return deny("SIMULATION_ERROR", sim.error.split("\n")[0]);
    if (!rpc.Api.isSimulationSuccess(sim)) return deny("SIMULATION_ERROR");
    const assembled = assembleCall(tx, sim, cfg.networkPassphrase);
    if (BigInt(assembled.fee) > BigInt(cfg.feeCeilings.faucetTransfer))
      return deny("FEE_OVER_CEILING", `fee ${assembled.fee}`);
    if (clock() >= leave) return deny("NETWORK_BUSY");
    const charged = await chargeFee(deps, assembled.fee, now);
    if (!charged.ok) return charged;
    const signed = signAssembled(assembled, sponsor, cfg.networkPassphrase);
    sending = true;
    const sent = await sendWhenFree(deps, signed, now + SUBMIT_WAIT_MS).catch((e: unknown) => {
      l.sent(assembled.tx, clock()); // no answer: the network may have it
      throw e;
    });
    if (sent.status === "TRY_AGAIN_LATER" || sent.status === "ERROR") {
      sending = false;
      await deps.limits.undo(charged.receipt);
      if (sent.error === "txBadSeq" && (await buildAgain(deps, l, tries, now + SUBMIT_WAIT_MS)))
        return await transfer(address, deps, now, amount, refillHash, leave, tries + 1);
      if (sent.status === "ERROR") l.resync();
      return sent.status === "ERROR" ? deny("SUBMIT_REJECTED", sent.error) : deny("NETWORK_BUSY");
    }
    l.sent(assembled.tx, clock());
    const polled = await net.poll(sent.hash, pollAttempts(now, clock(), leave));
    if (polled.status === "FAILED") return deny("TX_FAILED", sent.hash);
    return {
      ok: true,
      address,
      amount: plain(amount),
      hash: sent.hash,
      ...(refillHash === undefined ? {} : { refillHash }),
    };
  } catch {
    const d = deny("NETWORK_UNAVAILABLE");
    return sending ? { ...d, maySend: true } : d;
  }
}

/** Give the allowances back, unless the test USDC may still arrive. */
async function giveBack(
  deps: FaucetDeps,
  result: FaucetResult,
  receipts: readonly HitReceipt[],
): Promise<void> {
  if (!result.ok && result.maySend !== true) await undoAll(deps.limits, receipts);
}

/**
 * Give an Arrha wallet this relay deployed test USDC once.
 *
 * A request that fails verification (not an Arrha wallet, not deployed by this relay)
 * is counted only in the client's one-minute failure window, never in the daily quotas,
 * so junk cannot use up real users' allowance; a client that keeps sending junk is
 * refused without lookups for at most a minute. Verified requests then count against
 * the IP, the daily total and the once-per-wallet limits. A drip that fails on our side
 * gives every allowance back, except when the transfer was sent and its answer was lost: then
 * they stay used. If nothing arrived, the wallet can ask again and gets a top-up, which reads
 * the balance first.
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
    meta.unmetered === true ? null : deps.config.relayLimits.failuresPerMinute,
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
  const inTime = checksInTime(deps.now ?? Date.now, now);
  const notWallet = await inTime(() =>
    runChainChecks([{ kind: "arrhaWallet", account: address }], {
      config: deps.config,
      network: deps.network,
      reader: deps.sponsor.publicKey(),
    }),
  );
  if (notWallet) return refuse(notWallet);
  if (!recorded && !(await deps.registry.add(address)))
    return refuse(deny("FAUCET_WALLET_NOT_SPONSORED"));

  // A wallet that already had its drip may get a top-up instead (topUpRules, topUpAmount).
  if ((await deps.limits.count(walletKey(address), now)) > 0)
    return topUp(address, meta, deps, now);

  // An unmetered caller still gets one first drip per wallet (then top-ups), nothing else counts.
  const rules = faucetRules(deps.config, address, meta.ip).filter(
    (r) => meta.unmetered !== true || r.reason === "FAUCET_ALREADY_GIVEN",
  );
  const counted = await hitAll(deps.limits, rules, now);
  if (!counted.ok) return deny(counted.rule.reason);

  const result = await inLane(deps, now, () => sendUsdc(address, deps, now));
  await giveBack(deps, result, counted.receipts);
  return result;
}

/**
 * Top a wallet that already had its drip back up to `faucet.amount`, if it holds less than
 * `faucet.topUpBelow` and had no top-up in the last `faucet.topUpEveryHours`. Same IP and
 * daily limits, same XLM budget and fee caps as a drip. Fails closed: a balance that cannot
 * be read sends nothing.
 */
async function topUp(
  address: string,
  meta: RequestMeta,
  deps: FaucetDeps,
  now: number,
): Promise<FaucetResult> {
  const inTime = checksInTime(deps.now ?? Date.now, now);
  const balance = await inTime(() => walletUsdc(deps, address));
  if (balance === null) return deny("NETWORK_UNAVAILABLE");
  if (typeof balance !== "bigint") return balance;
  const amount = topUpAmount(deps.config, balance);
  // Enough left for the demo: the first drip stands as the wallet's one gift.
  if (amount === null) return deny("FAUCET_ALREADY_GIVEN");
  const rules = meta.unmetered === true ? [] : topUpRules(deps.config, address, meta.ip);
  const counted = await hitAll(deps.limits, rules, now);
  if (!counted.ok) return deny(counted.rule.reason);
  const result = await inLane(deps, now, () => sendUsdc(address, deps, now, amount));
  await giveBack(deps, result, counted.receipts);
  return result;
}
