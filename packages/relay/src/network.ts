/**
 * The few network operations the relay and faucet need, behind an interface so
 * the core can be unit tested with a fake.
 */
import {
  Address,
  Horizon,
  Operation,
  TransactionBuilder,
  rpc,
  xdr,
  Asset,
  type Account,
  type FeeBumpTransaction,
  type Transaction,
} from "@stellar/stellar-sdk";
import { z } from "zod";
import { hex } from "./xdr.ts";

/** Result of submitting a transaction. */
export interface SendResult {
  readonly hash: string;
  readonly status: "PENDING" | "DUPLICATE" | "TRY_AGAIN_LATER" | "ERROR";
  /** Result code name when `status` is `ERROR` (e.g. `txInsufficientBalance`). */
  readonly error?: string;
}

/** Final state of a submitted transaction. */
export interface PollResult {
  readonly status: "SUCCESS" | "FAILED" | "NOT_FOUND";
}

/** How simulation treats auth entries. */
export type SimulationAuthMode = "enforce" | "record";

/** Stellar access used by the relay and faucet. */
export interface StellarNetwork {
  latestLedger(): Promise<number>;
  getAccount(address: string): Promise<Account>;
  /**
   * Simulate. `enforce` requires the attached auth entries to be valid as they are (relay);
   * `record` lets the sponsor's own source-account auth be recorded (faucet transfer).
   */
  simulate(tx: Transaction, mode: SimulationAuthMode): Promise<rpc.Api.SimulateTransactionResponse>;
  send(tx: Transaction | FeeBumpTransaction): Promise<SendResult>;
  poll(hash: string, attempts?: number): Promise<PollResult>;
  /** Hex wasm hash of a deployed contract, or null if it is not a wasm contract or not found. */
  contractWasmHash(contract: string): Promise<string | null>;
  /** Read-only contract call (simulation). Throws if the call fails. */
  read(source: string, contract: string, fn: string, args: xdr.ScVal[]): Promise<xdr.ScVal>;
  /** Classic balance of an asset (decimal string, 7 places) or null if there is no trustline. */
  classicBalance(account: string, asset: Asset): Promise<string | null>;
  /**
   * XLM needed to buy exactly `amount` (decimal, 7 places) of `asset` straight off the
   * order book (no intermediate assets), or null if the book cannot fill it.
   */
  quoteXlm(asset: Asset, amount: string): Promise<string | null>;
}

const PathRecordsSchema = z.object({
  records: z.array(
    z.object({
      source_asset_type: z.string(),
      source_amount: z.string().regex(/^\d+(\.\d{1,7})?$/),
      path: z.array(z.unknown()),
    }),
  ),
});

/**
 * No single RPC or Horizon call takes longer than this. Calls made in the sponsor's lane keep
 * everyone else waiting, so an endpoint that accepts a request and never answers must not hold it
 * (the platform's own limit is 5 minutes).
 */
export const RPC_TIMEOUT_MS = 10_000;

/** Settings of {@link RpcNetwork}; the defaults are for the live relay. */
export interface RpcNetworkOptions {
  /** Default {@link RPC_TIMEOUT_MS}. */
  readonly timeoutMs?: number;
  /** Allow `http://` URLs (a local server in tests). */
  readonly allowHttp?: boolean;
}

/** Poll for up to ~30 s, once a second. */
export const POLL_ATTEMPTS = 30;
const POLL_INTERVAL_MS = 1_000;
/** One confirmation attempt: a second's pause and the lookup itself. */
export const POLL_STEP_MS = 1_250;

/**
 * Soroban RPC + Horizon implementation.
 *
 * @example
 * ```ts
 * const network = new RpcNetwork(config.rpcUrl, config.horizonUrl, config.networkPassphrase);
 * await network.latestLedger(); // 1234567
 * ```
 */
export class RpcNetwork implements StellarNetwork {
  readonly server: rpc.Server;
  readonly horizon: Horizon.Server;
  private readonly passphrase: string;

  /**
   * @example
   * ```ts
   * new RpcNetwork("https://soroban-testnet.stellar.org", "https://horizon-testnet.stellar.org", Networks.TESTNET);
   * ```
   */
  constructor(
    rpcUrl: string,
    horizonUrl: string,
    passphrase: string,
    { timeoutMs = RPC_TIMEOUT_MS, allowHttp = false }: RpcNetworkOptions = {},
  ) {
    this.server = new rpc.Server(rpcUrl, { timeout: timeoutMs, allowHttp });
    this.horizon = new Horizon.Server(horizonUrl, { allowHttp });
    // Horizon.Server takes no timeout option (stellar-sdk 17.5.0 ignores one without a word).
    this.horizon.httpClient.defaults.timeout = timeoutMs;
    this.passphrase = passphrase;
  }

  /** @example `await network.latestLedger()` */
  async latestLedger(): Promise<number> {
    return (await this.server.getLatestLedger()).sequence;
  }

  /** @example `await network.getAccount(sponsor.publicKey())` */
  getAccount(address: string): Promise<Account> {
    return this.server.getAccount(address);
  }

  /** @example `await network.simulate(tx, "enforce")` */
  simulate(
    tx: Transaction,
    mode: SimulationAuthMode,
  ): Promise<rpc.Api.SimulateTransactionResponse> {
    return this.server.simulateTransaction(tx, undefined, mode);
  }

  /** @example `const { hash, status } = await network.send(signedTx)` */
  async send(tx: Transaction | FeeBumpTransaction): Promise<SendResult> {
    const r = await this.server.sendTransaction(tx);
    const result = r.status === "ERROR" ? r.errorResult?.result : undefined;
    // A fee bump hides why its inner transaction was refused (a used sequence number, say).
    const error =
      result?.type === "txFeeBumpInnerFailed"
        ? result.innerResultPair.result.result.type
        : result?.type;
    return { hash: r.hash, status: r.status, ...(error === undefined ? {} : { error }) };
  }

  /** @example `(await network.poll(hash)).status // "SUCCESS"` */
  async poll(hash: string, attempts = POLL_ATTEMPTS): Promise<PollResult> {
    const end = Date.now() + attempts * POLL_STEP_MS;
    const look = async (): Promise<PollResult> => {
      for (let left = attempts; ; left -= 1) {
        const { status } = await this.server.getTransaction(hash);
        if (status !== rpc.Api.GetTransactionStatus.NOT_FOUND || left <= 1 || Date.now() >= end)
          return { status };
        await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
      }
    };
    // The caller planned with POLL_STEP_MS a look, however slowly the lookups are answered.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const over = new Promise<PollResult>((r) => {
      timer = setTimeout(() => {
        r({ status: "NOT_FOUND" });
      }, attempts * POLL_STEP_MS);
    });
    return Promise.race([look(), over]).finally(() => {
      clearTimeout(timer);
    });
  }

  /** @example `await network.contractWasmHash("C…") // "c514d35e…" or null` */
  async contractWasmHash(contract: string): Promise<string | null> {
    const key = xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: Address.fromString(contract).toScAddress(),
        key: xdr.ScVal.scvLedgerKeyContractInstance(),
        durability: xdr.ContractDataDurability.persistent,
      }),
    );
    const [entry] = (await this.server.getLedgerEntries(key)).entries;
    if (entry?.val.type !== "contractData") return null;
    const val = entry.val.contractData.val;
    if (val.type !== "scvContractInstance") return null;
    const exe = val.instance.executable;
    return exe.type === "contractExecutableWasm" ? hex(exe.wasmHash) : null;
  }

  /** @example `await network.read(sponsor.publicKey(), policyId, "held_total", [account])` */
  async read(source: string, contract: string, fn: string, args: xdr.ScVal[]): Promise<xdr.ScVal> {
    const acc = await this.getAccount(source);
    const tx = new TransactionBuilder(acc, { fee: "100", networkPassphrase: this.passphrase })
      .addOperation(Operation.invokeContractFunction({ contract, function: fn, args }))
      .setTimeout(30)
      .build();
    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
    if (!rpc.Api.isSimulationSuccess(sim) || sim.result === undefined)
      throw new Error("no simulation result");
    return sim.result.retval;
  }

  /** @example `await network.classicBalance(sponsor.publicKey(), usdc) // "200.0000000"` */
  async classicBalance(account: string, asset: Asset): Promise<string | null> {
    const acc = await this.horizon.loadAccount(account);
    for (const b of acc.balances) {
      if (
        (b.asset_type === "credit_alphanum4" || b.asset_type === "credit_alphanum12") &&
        b.asset_code === asset.getCode() &&
        b.asset_issuer === asset.getIssuer()
      ) {
        return b.balance;
      }
    }
    return null;
  }

  /** @example `await network.quoteXlm(usdc, "200.0000000") // "88.1234567"` */
  async quoteXlm(asset: Asset, amount: string): Promise<string | null> {
    const raw: unknown = await this.horizon
      .strictReceivePaths([Asset.native()], asset, amount)
      .call();
    const parsed = PathRecordsSchema.safeParse(raw);
    if (!parsed.success) return null;
    const direct = parsed.data.records.find(
      (r) => r.source_asset_type === "native" && r.path.length === 0,
    );
    return direct?.source_amount ?? null;
  }
}
