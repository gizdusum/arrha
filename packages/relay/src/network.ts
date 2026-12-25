/**
 * The few network operations the relay and faucet need, behind an interface so
 * the core can be unit tested with a fake.
 */
import {
  Address,
  Horizon,
  Keypair,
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
  /** The ledger it is in, once found. */
  readonly ledger?: number;
}

/** A transaction this relay sent, as {@link StellarNetwork.overtaken} needs it. */
export interface SentTx {
  /** Its hash, and for a fee bump the inner transaction's too: that one can land without ours. */
  readonly hashes: readonly string[];
  readonly source: string;
  readonly sequence: string;
  /** A ledger read before it was sent: it cannot be in an earlier one. */
  readonly ledger: number;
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
  /**
   * The ledger at which it is proven that `tx` can never land any more, or null when unsure: that
   * ledger shows its sequence number used, and a node that is as new, and that still has every
   * ledger since the send, knows none of its hashes.
   */
  overtaken(tx: SentTx): Promise<number | null>;
  /** A contract's code hash (null: no such contract) and the ledger that was read. */
  contractAsOf(contract: string): Promise<{ wasmHash: string | null; ledger: number }>;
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

/** A read without an answer after this long is asked a second time beside the first. */
export const READ_AGAIN_MS = 3_000;
const READ_TRIES = 3;
const READ_PAUSE_MS = 250;

/**
 * A read or a simulation, asked up to three times: again soon after it failed, and beside one that
 * is slow, whose answer still counts. All tries together take no longer than `limitMs`, so nothing
 * that plans with {@link RPC_TIMEOUT_MS} changes. Never for a send.
 *
 * @example
 * ```ts
 * await readAgain(() => server.getLatestLedger(), RPC_TIMEOUT_MS);
 * ```
 */
export function readAgain<T>(call: () => Promise<T>, limitMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let asked = 0;
    let open = 0;
    let last = new Error(`no answer within ${String(limitMs)} ms`);
    let next: ReturnType<typeof setTimeout> | undefined;
    const end = (settle: () => void) => {
      clearTimeout(next);
      clearTimeout(limit);
      asked = READ_TRIES;
      settle();
    };
    const limit = setTimeout(() => {
      end(() => {
        reject(last);
      });
    }, limitMs);
    const ask = () => {
      asked += 1;
      open += 1;
      clearTimeout(next);
      if (asked < READ_TRIES) next = setTimeout(ask, READ_AGAIN_MS);
      call().then(
        (value) => {
          end(() => {
            resolve(value);
          });
        },
        (e: unknown) => {
          last = e instanceof Error ? e : new Error(String(e));
          open -= 1;
          if (asked < READ_TRIES) {
            clearTimeout(next);
            next = setTimeout(ask, READ_PAUSE_MS * asked);
          } else if (open === 0)
            end(() => {
              reject(last);
            });
        },
      );
    };
    ask();
  });
}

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
  private readonly timeoutMs: number;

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
    this.timeoutMs = timeoutMs;
  }

  private again<T>(call: () => Promise<T>): Promise<T> {
    return readAgain(call, this.timeoutMs);
  }

  /** @example `await network.latestLedger()` */
  async latestLedger(): Promise<number> {
    return (await this.again(() => this.server.getLatestLedger())).sequence;
  }

  /** @example `await network.getAccount(sponsor.publicKey())` */
  getAccount(address: string): Promise<Account> {
    return this.again(() => this.server.getAccount(address));
  }

  /** @example `await network.simulate(tx, "enforce")` */
  simulate(
    tx: Transaction,
    mode: SimulationAuthMode,
  ): Promise<rpc.Api.SimulateTransactionResponse> {
    return this.again(() => this.server.simulateTransaction(tx, undefined, mode));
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
        const tx = await this.server.getTransaction(hash);
        if (tx.status !== rpc.Api.GetTransactionStatus.NOT_FOUND)
          return { status: tx.status, ledger: tx.ledger };
        if (left <= 1 || Date.now() >= end) return { status: tx.status };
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

  /** @example `await network.overtaken({ hashes: [hash], source, sequence, ledger })` */
  async overtaken({ hashes, source, sequence, ledger }: SentTx): Promise<number | null> {
    const key = xdr.LedgerKey.account(
      new xdr.LedgerKeyAccount({ accountId: Keypair.fromPublicKey(source).xdrAccountId() }),
    );
    // The account first: the lookup must be at least as new as the ledger that used the number.
    const { entries, latestLedger } = await this.server.getLedgerEntries(key);
    const val = entries[0]?.val;
    if (val?.type !== "account" || val.account.seqNum < BigInt(sequence)) return null;
    for (const hash of hashes) {
      const tx = await this.server.getTransaction(hash);
      if (tx.status !== rpc.Api.GetTransactionStatus.NOT_FOUND) return null;
      if (tx.latestLedger < latestLedger || !(tx.oldestLedger <= ledger)) return null;
    }
    return latestLedger;
  }

  /** @example `await network.contractWasmHash("C…") // "c514d35e…" or null` */
  async contractWasmHash(contract: string): Promise<string | null> {
    return (await this.contractAsOf(contract)).wasmHash;
  }

  /** @example `(await network.contractAsOf("C…")).ledger // 6321974` */
  async contractAsOf(contract: string): Promise<{ wasmHash: string | null; ledger: number }> {
    const key = xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: Address.fromString(contract).toScAddress(),
        key: xdr.ScVal.scvLedgerKeyContractInstance(),
        durability: xdr.ContractDataDurability.persistent,
      }),
    );
    const { entries, latestLedger } = await this.again(() => this.server.getLedgerEntries(key));
    const none = { wasmHash: null, ledger: latestLedger };
    const val = entries[0]?.val;
    if (val?.type !== "contractData") return none;
    const instance = val.contractData.val;
    if (instance.type !== "scvContractInstance") return none;
    const exe = instance.instance.executable;
    return exe.type === "contractExecutableWasm" ? { ...none, wasmHash: hex(exe.wasmHash) } : none;
  }

  /** @example `await network.read(sponsor.publicKey(), policyId, "held_total", [account])` */
  async read(source: string, contract: string, fn: string, args: xdr.ScVal[]): Promise<xdr.ScVal> {
    const acc = await this.getAccount(source);
    const tx = new TransactionBuilder(acc, { fee: "100", networkPassphrase: this.passphrase })
      .addOperation(Operation.invokeContractFunction({ contract, function: fn, args }))
      .setTimeout(30)
      .build();
    const sim = await this.again(() => this.server.simulateTransaction(tx));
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
