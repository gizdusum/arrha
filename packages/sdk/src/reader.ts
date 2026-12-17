/**
 * Read-only access to chain state. {@link verifyHold} and {@link withNextLedgerRetry}
 * need only this interface, so tests and other RPC stacks can supply their own.
 */
import { Account, Address, Operation, TransactionBuilder, rpc, xdr } from "@stellar/stellar-sdk";
import { READ_ONLY_SOURCE } from "./constants.ts";
import { fromB64, hex } from "./scval.ts";

/** What the SDK reads from the chain. Every method throws on any failure. */
export interface ChainReader {
  /** Sequence of the latest closed ledger. */
  latestLedger(): Promise<number>;
  /** Hex wasm hash a contract instance runs, or null if it has none (a SAC, say). */
  contractWasmHash(contractId: string): Promise<string | null>;
  /**
   * Simulate `contractId.fn(args)` and return its return value. Arguments and result
   * are base64 `ScVal`s. Throws if the call fails (the error text carries the host
   * error, for {@link decodeArrhaError}).
   */
  call(contractId: string, fn: string, args: readonly string[]): Promise<string>;
}

/** Options of {@link createRpcReader}. */
export interface RpcReaderOptions {
  /** Stellar RPC endpoint, e.g. `https://soroban-testnet.stellar.org`. */
  readonly rpcUrl: string;
  /** Network passphrase, e.g. `Networks.TESTNET`. */
  readonly networkPassphrase: string;
  /** Allow `http://` URLs (local RPC only). */
  readonly allowHttp?: boolean;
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
  const server = new rpc.Server(opts.rpcUrl, { allowHttp: opts.allowHttp ?? false });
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
      const [entry] = (await server.getLedgerEntries(key)).entries;
      if (entry === undefined) throw new Error(`no contract instance for ${contractId}`);
      if (entry.val.type !== "contractData") return null;
      const val = entry.val.contractData.val;
      if (val.type !== "scvContractInstance") return null;
      const exe = val.instance.executable;
      return exe.type === "contractExecutableWasm" ? hex(exe.wasmHash) : null;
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
      if (rpc.Api.isSimulationError(sim)) throw new Error(`${fn}: ${sim.error}`);
      if (!rpc.Api.isSimulationSuccess(sim) || sim.result === undefined)
        throw new Error(`${fn}: no simulation result`);
      return sim.result.retval.toXdr("base64");
    },
  };
}
