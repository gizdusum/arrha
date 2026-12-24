/**
 * Read-only access to chain state. {@link verifyHold} and {@link withNextLedgerRetry}
 * need only this interface, so tests and other RPC stacks can supply their own.
 */
import { ChainCallError } from "./errors.ts";
import { Account, Address, Operation, TransactionBuilder, rpc, xdr } from "@stellar/stellar-sdk";
import { READ_ONLY_SOURCE } from "./constants.ts";
import { refuseMainnet } from "./network.ts";
import { fromB64, hex } from "./scval.ts";

/** A value read from the chain and the ledger the RPC read it at. */
export interface AtLedger<T> {
  readonly value: T;
  /** The RPC's latest ledger when it served the read. */
  readonly ledger: number;
}

/**
 * What the SDK reads from the chain. Every method throws on any failure. Use an RPC you
 * trust: a lying RPC can make any read say anything.
 */
export interface ChainReader {
  /** Sequence of the latest closed ledger. */
  latestLedger(): Promise<number>;
  /**
   * Hex wasm hash a contract instance runs, or null if it runs none (a SAC, say) or
   * there is no such contract instance.
   */
  contractWasmHash(contractId: string): Promise<AtLedger<string | null>>;
  /**
   * Simulate `contractId.fn(args)` and return its return value. Arguments and result
   * are base64 `ScVal`s. Throws if the call fails (the error text carries the host
   * error and its diagnostic events, for {@link decodeArrhaError}).
   */
  call(contractId: string, fn: string, args: readonly string[]): Promise<AtLedger<string>>;
}

/** Options of {@link createRpcReader}. */
export interface RpcReaderOptions {
  /** Stellar RPC endpoint, e.g. `https://soroban-testnet.stellar.org`. */
  readonly rpcUrl: string;
  /** Network passphrase, e.g. `Networks.TESTNET`. */
  readonly networkPassphrase: string;
  /** Allow `http://` URLs (local RPC only). */
  readonly allowHttp?: boolean;
  /**
   * Give up on one RPC request after this many ms. Default 30 000. An RPC that takes a request
   * and never answers would otherwise block the caller for minutes.
   */
  readonly timeoutMs?: number;
}

/** The RPC client of every reader and submitter: it always has a time limit. */
export function rpcServer(
  opts: Pick<RpcReaderOptions, "rpcUrl" | "allowHttp" | "timeoutMs">,
): rpc.Server {
  return new rpc.Server(opts.rpcUrl, {
    allowHttp: opts.allowHttp ?? false,
    timeout: opts.timeoutMs ?? 30_000,
  });
}

/**
 * A {@link ChainReader} over a Stellar RPC server.
 *
 * @example
 * ```ts
 * const reader = createRpcReader({
 *   rpcUrl: "https://soroban-testnet.stellar.org",
 *   networkPassphrase: Networks.TESTNET,
 * });
 * await reader.latestLedger();
 * ```
 */
export function createRpcReader(opts: RpcReaderOptions): ChainReader {
  refuseMainnet(opts.networkPassphrase);
  const server = rpcServer(opts);
  return {
    async latestLedger() {
      return (await server.getLatestLedger()).sequence;
    },
    async contractWasmHash(contractId) {
      const key = xdr.LedgerKey.contractData(
        new xdr.LedgerKeyContractData({
          contract: Address.fromString(contractId).toScAddress(),
          key: xdr.ScVal.scvLedgerKeyContractInstance(),
          durability: xdr.ContractDataDurability.persistent,
        }),
      );
      const res = await server.getLedgerEntries(key);
      const [entry] = res.entries;
      const at = (value: string | null) => ({ value, ledger: res.latestLedger });
      if (entry === undefined) return at(null); // no such contract (or not readable)
      if (entry.val.type !== "contractData") return at(null);
      const val = entry.val.contractData.val;
      if (val.type !== "scvContractInstance") return at(null);
      const exe = val.instance.executable;
      return at(exe.type === "contractExecutableWasm" ? hex(exe.wasmHash) : null);
    },
    async call(contractId, fn, args) {
      const tx = new TransactionBuilder(new Account(READ_ONLY_SOURCE, "0"), {
        fee: "100",
        networkPassphrase: opts.networkPassphrase,
      })
        .addOperation(
          Operation.invokeContractFunction({
            contract: contractId,
            function: fn,
            args: args.map(fromB64),
          }),
        )
        .setTimeout(30)
        .build();
      const sim = await server.simulateTransaction(tx);
      if (rpc.Api.isSimulationError(sim))
        throw new ChainCallError(
          `${fn}: ${sim.error}`,
          sim.events.map((ev) => ev.toXdr("base64")),
        );
      if (!rpc.Api.isSimulationSuccess(sim) || sim.result === undefined)
        throw new Error(`${fn}: no simulation result`);
      return { value: sim.result.retval.toXdr("base64"), ledger: sim.latestLedger };
    },
  };
}
