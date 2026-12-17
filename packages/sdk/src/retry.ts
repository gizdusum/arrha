/**
 * The same-ledger retry rule (`docs/LIMITATIONS.md`): the guard counts every spend it
 * approved for an account in the current ledger, so a spend or a new hold right after
 * another spend of the same account can be rejected with `InsufficientFunds` or
 * `BelowHeld` even though the funds are there. It succeeds in the next ledger.
 */
import { xdr } from "@stellar/stellar-sdk";
import { ArrhaSdkError, decodeArrhaError, type ArrhaErrorName } from "./errors.ts";
import type { ChainReader } from "./reader.ts";

/**
 * One attempt is one transaction: `build` makes, signs and returns a fresh transaction
 * envelope (base64) with exactly one `invokeHostFunction` operation; `submit` sends it.
 * On retry `build` runs again, so the transaction gets a new sequence number and new
 * auth signatures; the SDK refuses to resend the same envelope.
 */
export interface RetryAttempt<T> {
  readonly build: () => Promise<string>;
  readonly submit: (envelope: string) => Promise<T>;
}

/** Options of {@link withNextLedgerRetry}. */
export interface RetryOptions {
  /** The Arrha policy: only its own errors are retried (see `decodeArrhaError`). */
  readonly policy: string;
  /** Arrha errors that trigger the retry. Default: `InsufficientFunds`, `BelowHeld`. */
  readonly retryOn?: readonly ArrhaErrorName[];
  /**
   * Also retry an opaque `Error(Auth, InvalidAction)` that carries no attributable
   * error. A payer spend rejected inside `__check_auth` may reach clients only in that
   * form. Default false.
   */
  readonly retryOpaqueAuth?: boolean;
  /** How long to wait for the next ledger, in ms. Default 30 000. */
  readonly timeoutMs?: number;
  /** Poll interval while waiting, in ms. Default 1 000. */
  readonly pollMs?: number;
  /** Sleep function (tests replace it). */
  readonly sleep?: (ms: number) => Promise<void>;
}

const DEFAULT_RETRY_ON: readonly ArrhaErrorName[] = ["InsufficientFunds", "BelowHeld"];

/** Throws unless `envelope` is one transaction with exactly one contract invocation. */
function assertOneInvocation(envelope: string): void {
  let env: xdr.TransactionEnvelope;
  try {
    env = xdr.TransactionEnvelope.fromXdr(envelope, "base64");
  } catch {
    throw new ArrhaSdkError("INVALID_XDR", "build() must return a base64 TransactionEnvelope");
  }
  const ops =
    env.type === "envelopeTypeTx"
      ? env.v1.tx.operations
      : env.type === "envelopeTypeTxFeeBump"
        ? env.feeBump.tx.innerTx.v1.tx.operations
        : [];
  if (ops.length !== 1 || ops[0]?.body.type !== "invokeHostFunction")
    throw new ArrhaSdkError(
      "NOT_ONE_INVOCATION",
      "an attempt must be one transaction with one invokeHostFunction",
    );
}

/**
 * Build, sign and submit one transaction; if it fails with a same-ledger rejection
 * raised by the Arrha policy, wait until the chain is past the ledger that was current
 * before the attempt, then build, sign and submit it once more. Any other failure, and
 * a second failure, is rethrown unchanged. An error raised by any other contract (the
 * token's `#10`, say) is never retried.
 *
 * @example
 * ```ts
 * const hash = await withNextLedgerRetry(reader, {
 *   build: () => signHoldTx(buildHoldRule(hold)),   // fresh sequence + signatures
 *   submit: (env) => sendAndPoll(env),
 * }, { policy: TESTNET_POLICY_ID });
 * ```
 */
export async function withNextLedgerRetry<T>(
  reader: ChainReader,
  attempt: RetryAttempt<T>,
  opts: RetryOptions,
): Promise<T> {
  const retryOn = opts.retryOn ?? DEFAULT_RETRY_ON;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const before = await reader.latestLedger();
  const first = await attempt.build();
  assertOneInvocation(first);
  try {
    return await attempt.submit(first);
  } catch (e) {
    const d = decodeArrhaError(e, { policy: opts.policy });
    const retry =
      (d.kind === "arrha" && retryOn.includes(d.name)) ||
      (d.kind === "auth-rejected" && opts.retryOpaqueAuth === true);
    if (!retry) throw e;
  }
  const deadline = Date.now() + (opts.timeoutMs ?? 30_000);
  while ((await reader.latestLedger()) <= before) {
    if (Date.now() >= deadline)
      throw new ArrhaSdkError("RETRY_TIMEOUT", "the next ledger did not close in time");
    await sleep(opts.pollMs ?? 1_000);
  }
  const second = await attempt.build();
  assertOneInvocation(second);
  if (second === first)
    throw new ArrhaSdkError("RETRY_NOT_REBUILT", "build() returned the same transaction again");
  return attempt.submit(second);
}
