/**
 * Everything the merchant client and the hold feed need from the chain, on top of
 * {@link ChainReader}: the network's name, recording simulation and paged events.
 */
import { Account, Operation, TransactionBuilder, rpc, xdr } from "@stellar/stellar-sdk";
import { READ_ONLY_SOURCE } from "./constants.ts";
import { ChainCallError } from "./errors.ts";
import { createRpcReader, type ChainReader, type RpcReaderOptions } from "./reader.ts";

/** One contract event, undecoded. */
export interface ChainEvent {
  /** Unique and ordered; the same event always has the same id. */
  readonly id: string;
  readonly ledger: number;
  readonly txHash: string;
  readonly contractId: string;
  /** Base64 `ScVal`s. */
  readonly topics: readonly string[];
  /** Base64 `ScVal`. */
  readonly value: string;
}

/** Which events to read. */
export interface EventQuery {
  readonly contractId: string;
  /** Alternatives; each is one base64 `ScVal` (or `"*"`) per topic. */
  readonly topics: readonly (readonly string[])[];
  readonly from: { readonly cursor: string } | { readonly startLedger: number };
  readonly limit: number;
}

/** A page of events. An empty page is not the end: the RPC scans a bounded range at a time. */
export interface EventPage {
  readonly events: readonly ChainEvent[];
  /** Where the next page starts. */
  readonly cursor: string;
  readonly latestLedger: number;
}

/** Chain access of the merchant client and the hold feed. Every method throws on failure. */
export interface ArrhaChain extends ChainReader {
  /** The passphrase of the network the RPC serves, as the RPC itself reports it. */
  networkPassphrase(): Promise<string>;
  /** Simulate an unsigned call (base64 `HostFunction`): the base64 auth entries it needs. */
  authEntries(hostFunction: string): Promise<string[]>;
  /** The ledgers the RPC still has events for. */
  eventWindow(): Promise<{ readonly oldestLedger: number; readonly latestLedger: number }>;
  /** One page of events, oldest first. */
  events(query: EventQuery): Promise<EventPage>;
}

/**
 * An {@link ArrhaChain} over a Stellar RPC server. Use an RPC you trust.
 *
 * @example
 * ```ts
 * const chain = createRpcChain({
 *   rpcUrl: "https://soroban-testnet.stellar.org",
 *   networkPassphrase: Networks.TESTNET,
 * });
 * ```
 */
export function createRpcChain(opts: RpcReaderOptions): ArrhaChain {
  const reader = createRpcReader(opts);
  const server = new rpc.Server(opts.rpcUrl, { allowHttp: opts.allowHttp ?? false });
  return {
    ...reader,
    async networkPassphrase() {
      return (await server.getNetwork()).passphrase;
    },
    async authEntries(hostFunction) {
      // A placeholder source, so no entry turns into source-account auth, which has no nonce.
      const tx = new TransactionBuilder(new Account(READ_ONLY_SOURCE, "0"), {
        fee: "100",
        networkPassphrase: opts.networkPassphrase,
      })
        .addOperation(
          Operation.invokeHostFunction({
            func: xdr.HostFunction.fromXdr(hostFunction, "base64"),
            auth: [],
          }),
        )
        .setTimeout(30)
        .build();
      const sim = await server.simulateTransaction(tx);
      if (rpc.Api.isSimulationError(sim))
        throw new ChainCallError(
          sim.error,
          sim.events.map((e) => e.toXdr("base64")),
        );
      return (sim.result?.auth ?? []).map((a) => a.toXdr("base64"));
    },
    async eventWindow() {
      const { oldestLedger, latestLedger } = await server.getHealth();
      return { oldestLedger, latestLedger };
    },
    async events({ contractId, topics, from, limit }) {
      const filters: rpc.Api.EventFilter[] = [
        { type: "contract", contractIds: [contractId], topics: topics.map((t) => [...t]) },
      ];
      const page = await server.getEvents(
        "cursor" in from
          ? { cursor: from.cursor, filters, limit }
          : { startLedger: from.startLedger, filters, limit },
      );
      return {
        cursor: page.cursor,
        latestLedger: page.latestLedger,
        events: page.events.map((e) => ({
          id: e.id,
          ledger: e.ledger,
          txHash: e.txHash,
          contractId: e.contractId?.contractId() ?? "",
          topics: e.topic.map((t) => t.toXdr("base64")),
          value: e.value.toXdr("base64"),
        })),
      };
    },
  };
}
