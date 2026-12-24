/**
 * Server-side reader for the Reflector FX price oracle on Stellar testnet (SEP-40 interface).
 * Read-only: it simulates `decimals()` and `lastprice(Other(<currency>))`, never signs or sends
 * anything, and is never on a signing or capture path. Any error, timeout, malformed answer or
 * stale price gives `null`, and the page shows no estimate.
 *
 * Env (server only, all optional):
 * - `ARRHA_FX_MODE`: `reflector`, `demo` or `off`. Default: `demo` with the mock backend
 *   (offline demo, CI), else `reflector`.
 * - `ARRHA_FX_CURRENCY`: one of FX_CURRENCIES. Default `EUR`.
 * - `ARRHA_FX_ORACLE_ID`: the oracle contract. Default: Reflector's testnet FX oracle.
 */
import {
  Account,
  Contract,
  Keypair,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { z } from "zod";
import { config } from "../arrha/config.ts";
import { FX_CURRENCIES, type FxCurrency, type FxQuote, isStale } from "./quote.ts";

/** Reflector's FX oracle on testnet: base USD, 14 decimals, 5-minute resolution. */
export const REFLECTOR_TESTNET_FX = "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W";

/** A good price is reused this long; the oracle itself moves every 5 minutes. */
export const FX_TTL_MS = 3 * 60_000;
/** After a failure, wait this long before asking the RPC again. */
export const FX_RETRY_MS = 30_000;
/** One read (both simulations) gives up after this. */
export const FX_TIMEOUT_MS = 2_500;

/** The fixed demo rate: 1 EUR = 1.08 USD. Labelled "demo rate, not live" on screen. */
const DEMO_PRICE = "108000000000000";
const DEMO_DECIMALS = 14;

const settingsSchema = z.object({
  mode: z.enum(["reflector", "demo", "off"]),
  currency: z.enum(FX_CURRENCIES),
  oracleId: z.string().regex(/^C[A-Z2-7]{55}$/),
});
export type FxSettings = z.infer<typeof settingsSchema>;

/** Settings from env; a bad value turns the feature off rather than failing the page. */
export function fxSettings(env: Record<string, string | undefined> = process.env): FxSettings {
  const set = (v: string | undefined) => (v === "" ? undefined : v);
  const parsed = settingsSchema.safeParse({
    mode: set(env.ARRHA_FX_MODE) ?? (config.backend === "mock" ? "demo" : "reflector"),
    currency: set(env.ARRHA_FX_CURRENCY) ?? "EUR",
    oracleId: set(env.ARRHA_FX_ORACLE_ID) ?? REFLECTOR_TESTNET_FX,
  });
  if (parsed.success) return parsed.data;
  return { mode: "off", currency: "EUR", oracleId: REFLECTOR_TESTNET_FX };
}

/** Runs a read-only contract call and returns the result value (throws on any failure). */
export type Simulate = (contractId: string, fn: string, args: xdr.ScVal[]) => Promise<xdr.ScVal>;

/** `lastprice` answers `Option<PriceData>`: `{ price: i128, timestamp: u64 }` or nothing. */
const priceDataSchema = z.object({ price: z.bigint().positive(), timestamp: z.bigint() });
const decimalsSchema = z.number().int().min(0).max(30);

/**
 * Turns the two raw answers into a quote, or null if they are missing, malformed or stale.
 * Exported for the unit tests.
 */
export function parseOracleAnswer(
  currency: FxCurrency,
  decimalsVal: xdr.ScVal,
  priceVal: xdr.ScVal,
  nowS: number,
): FxQuote | null {
  const decimals = decimalsSchema.safeParse(scValToNative(decimalsVal));
  const data = priceDataSchema.safeParse(scValToNative(priceVal));
  if (!decimals.success || !data.success) return null;
  const quote: FxQuote = {
    currency,
    price: data.data.price.toString(),
    decimals: decimals.data,
    timestampS: Number(data.data.timestamp),
    source: "reflector",
  };
  return isStale(quote, nowS) ? null : quote;
}

/** SEP-40 `Asset::Other(Symbol)`. */
function otherAsset(symbol: string): xdr.ScVal {
  return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol(symbol)]);
}

/** Rejects after `ms`, so a slow RPC never holds a page. */
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("fx: timeout")), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

/** One live read. Null on any failure. */
export async function readReflector(
  settings: FxSettings,
  simulate: Simulate,
  nowS: () => number,
  timeoutMs = FX_TIMEOUT_MS,
): Promise<FxQuote | null> {
  try {
    const [d, p] = await withTimeout(
      Promise.all([
        simulate(settings.oracleId, "decimals", []),
        simulate(settings.oracleId, "lastprice", [otherAsset(settings.currency)]),
      ]),
      timeoutMs,
    );
    return parseOracleAnswer(settings.currency, d, p, nowS());
  } catch {
    return null;
  }
}

/** Simulation against the configured testnet RPC, from a throwaway source account. */
function rpcSimulate(rpcUrl: string, passphrase: string): Simulate {
  const server = new rpc.Server(rpcUrl, {
    allowHttp: rpcUrl.startsWith("http://"),
    timeout: FX_TIMEOUT_MS,
  });
  return async (contractId, fn, args) => {
    // Simulation does not load or charge the source account; it only has to be well formed.
    const source = new Account(Keypair.random().publicKey(), "0");
    const tx = new TransactionBuilder(source, { fee: "100", networkPassphrase: passphrase })
      .addOperation(new Contract(contractId).call(fn, ...args))
      .setTimeout(30)
      .build();
    const sim = await server.simulateTransaction(tx);
    if (!rpc.Api.isSimulationSuccess(sim) || !sim.result) throw new Error(`fx: ${fn} failed`);
    return sim.result.retval;
  };
}

/**
 * A cached quote source: one read at a time, a good answer kept for `FX_TTL_MS`, a failure
 * kept for `FX_RETRY_MS`. Exported so the tests can drive it with a fake clock.
 */
export function makeFxSource(
  settings: FxSettings,
  simulate: Simulate,
  nowMs: () => number = Date.now,
): () => Promise<FxQuote | null> {
  let cached: { value: FxQuote | null; until: number } | null = null;
  let inflight: Promise<FxQuote | null> | null = null;
  const nowS = () => Math.floor(nowMs() / 1000);

  return () => {
    if (settings.mode === "off") return Promise.resolve(null);
    if (settings.mode === "demo") {
      return Promise.resolve({
        currency: settings.currency,
        price: DEMO_PRICE,
        decimals: DEMO_DECIMALS,
        timestampS: nowS(),
        source: "demo",
      });
    }
    // A cached price is dropped as soon as it turns stale, whatever the TTL says.
    if (
      cached &&
      nowMs() < cached.until &&
      (cached.value === null || !isStale(cached.value, nowS()))
    )
      return Promise.resolve(cached.value);
    inflight ??= readReflector(settings, simulate, nowS).then((value) => {
      cached = { value, until: nowMs() + (value ? FX_TTL_MS : FX_RETRY_MS) };
      inflight = null;
      return value;
    });
    return inflight;
  };
}

let shared: (() => Promise<FxQuote | null>) | null = null;

/** The app's quote for this server process. Never throws. */
export function fxQuote(): Promise<FxQuote | null> {
  shared ??= makeFxSource(fxSettings(), rpcSimulate(config.rpcUrl, config.networkPassphrase));
  return shared();
}
