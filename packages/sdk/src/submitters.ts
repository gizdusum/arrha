/** Ways to get a signed call on chain. The merchant client takes any {@link Submitter}. */
import {
  BASE_FEE,
  Networks,
  Operation,
  TransactionBuilder,
  rpc,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";
import { z } from "zod";
import { ArrhaClientError, ChainCallError, SubmissionRefusedError } from "./errors.ts";
import { rpcServer } from "./reader.ts";

/** A signed call: base64 `HostFunction` and auth entries, the relay's request body. */
export interface SignedCall {
  readonly func: string;
  readonly auth: readonly string[];
}

/** What became of a submission. */
export interface Submission {
  readonly hash: string;
  /** `pending`: accepted, not seen in a ledger yet. */
  readonly status: "confirmed" | "pending";
}

/**
 * Sends a signed call in a transaction of its own. It may be asked to send the same call again
 * after a timeout; the network accepts each signed call at most once. It throws
 * `SubmissionRefusedError` (or `ChainCallError` from a simulation) when it knows the call did
 * not go through and anything else when it cannot tell.
 */
export interface Submitter {
  submit(call: SignedCall): Promise<Submission>;
}

const HashSchema = z.string().regex(/^[0-9a-f]{64}$/);
const RelayAnswerSchema = z.union([
  z.object({
    success: z.literal(true),
    data: z.object({ hash: HashSchema, status: z.enum(["SUCCESS", "PENDING"]) }),
  }),
  z.object({ success: z.literal(false), error: z.string(), reason: z.string().optional() }),
]);

/** Options of {@link createRelaySubmitter}. */
export interface RelaySubmitterOptions {
  /** The relay endpoint, e.g. `http://localhost:3100/api/relay` of `pnpm demo`. */
  readonly url: string;
  /** Give up waiting for an answer after this many ms. Default 60 000. */
  readonly timeoutMs?: number;
  /** Replaces the global `fetch` (a proxy, tests). */
  readonly fetch?: typeof fetch;
}

/**
 * Submits through an Arrha relay, which pays the fee for expected Arrha calls only.
 *
 * @example
 * ```ts
 * const submitter = createRelaySubmitter({ url: "http://localhost:3100/api/relay" });
 * ```
 */
export function createRelaySubmitter(opts: RelaySubmitterOptions): Submitter {
  const { protocol, hostname } = new URL(opts.url);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
  if (protocol !== "https:" && !(protocol === "http:" && local))
    throw new ArrhaClientError("INVALID_PARAMS", "the relay URL must be https (or localhost)");
  const send = opts.fetch ?? fetch;
  return {
    async submit(call) {
      const res = await send(opts.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ func: call.func, auth: call.auth }),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 60_000),
      });
      const answer = RelayAnswerSchema.parse(await res.json());
      if (!answer.success)
        throw new SubmissionRefusedError(answer.reason ?? "UNKNOWN", answer.error);
      const { hash, status } = answer.data;
      return { hash, status: status === "SUCCESS" ? "confirmed" : "pending" };
    },
  };
}

/** The account that pays the fees of {@link createRpcSubmitter}. It has no say over a hold. */
export interface FeePayer {
  /** A funded testnet account (`G...`). */
  readonly address: string;
  /** Sign a base64 transaction envelope for testnet and return the signed envelope. */
  signTransaction(envelope: string): Promise<string>;
}

/** Options of {@link createRpcSubmitter}. */
export interface RpcSubmitterOptions {
  readonly rpcUrl: string;
  readonly feePayer: FeePayer;
  /**
   * Most one transaction may cost, in stroops. A dearer one is refused before signing. A single
   * transaction cannot offer more than 4 294 967 295 stroops (about 429 XLM) in any case.
   */
  readonly maxFeeStroops: bigint;
  /** Allow `http://` URLs (local RPC only). */
  readonly allowHttp?: boolean;
  /**
   * Give up on one RPC request after this many ms. Default 30 000. An RPC that takes a request
   * and never answers would otherwise block the caller for minutes.
   */
  readonly timeoutMs?: number;
  /** How often to ask for the result, one second apart, before answering `pending`. Default 20. */
  readonly pollAttempts?: number;
}

/**
 * Submits straight to a Stellar RPC, with the fee paid by your own account. Testnet only: the
 * transaction is always made for the testnet passphrase, so no other network accepts it. One
 * account can have one transaction in flight, so give busy merchants their own fee payer or
 * queue submissions.
 *
 * @example
 * ```ts
 * const submitter = createRpcSubmitter({ rpcUrl, feePayer, maxFeeStroops: 5_000_000n });
 * ```
 */
export function createRpcSubmitter(opts: RpcSubmitterOptions): Submitter {
  const server = rpcServer(opts);
  return {
    async submit(call) {
      const tx = new TransactionBuilder(await server.getAccount(opts.feePayer.address), {
        fee: BASE_FEE,
        networkPassphrase: Networks.TESTNET,
      })
        .addOperation(
          Operation.invokeHostFunction({
            func: xdr.HostFunction.fromXdr(call.func, "base64"),
            auth: call.auth.map((a) => xdr.SorobanAuthorizationEntry.fromXdr(a, "base64")),
          }),
        )
        .setTimeout(60)
        .build();
      const sim = await server.simulateTransaction(tx); // checks the signatures in `auth`
      if (rpc.Api.isSimulationError(sim))
        throw new ChainCallError(
          sim.error,
          sim.events.map((e) => e.toXdr("base64")),
        );
      const affordable = (fee: bigint) => {
        if (fee > opts.maxFeeStroops)
          throw new SubmissionRefusedError(
            "FEE_ABOVE_LIMIT",
            `the fee is ${fee} stroops, above the limit of ${opts.maxFeeStroops}`,
          );
      };
      affordable(BigInt(BASE_FEE) + BigInt(sim.minResourceFee)); // what the RPC asks for
      const prepared = rpc.assembleTransaction(tx, sim).build();
      affordable(BigInt(prepared.fee)); // what the transaction really offers
      const signed = await signedBy(opts.feePayer, prepared);
      const sent = await server.sendTransaction(signed);
      if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER")
        throw new SubmissionRefusedError(sent.status, `the network refused ${sent.hash}`);
      const done = await server.pollTransaction(sent.hash, { attempts: opts.pollAttempts ?? 20 });
      if (done.status === rpc.Api.GetTransactionStatus.FAILED)
        throw new SubmissionRefusedError("TX_FAILED", `transaction ${sent.hash} failed`);
      return {
        hash: sent.hash,
        status: done.status === rpc.Api.GetTransactionStatus.SUCCESS ? "confirmed" : "pending",
      };
    },
  };
}

/** The fee payer's signed copy of `tx`, refused if it is any other transaction. */
async function signedBy(payer: FeePayer, tx: Transaction): Promise<Transaction> {
  const signed = TransactionBuilder.fromXdr(
    await payer.signTransaction(tx.toEnvelope().toXdr("base64")),
    Networks.TESTNET,
  );
  if ("innerTransaction" in signed || !sameBytes(signed.hash(), tx.hash()))
    throw new SubmissionRefusedError("FEE_PAYER_CHANGED_TX", "the fee payer signed something else");
  return signed;
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean =>
  a.length === b.length && a.every((x, i) => x === b[i]);
