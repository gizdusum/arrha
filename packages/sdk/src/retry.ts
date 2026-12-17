/**
 * The same-ledger retry rule (`docs/LIMITATIONS.md`): the guard counts every spend it
 * approved for an account in the current ledger, so a spend or a new hold right after
 * another spend of the same account can be rejected with `InsufficientFunds` or
 * `BelowHeld` even though the funds are there. It succeeds in the next ledger.
 */
import { ArrhaSdkError, decodeArrhaError, type ArrhaErrorName } from "./errors.ts";
import type { ChainReader } from "./reader.ts";

/** Options of {@link withNextLedgerRetry}. */
export interface RetryOptions {
  /** Arrha errors that trigger the retry. Default: `InsufficientFunds`, `BelowHeld`. */
  readonly retryOn?: readonly ArrhaErrorName[];
  /**
   * Also retry an opaque `Error(Auth, InvalidAction)`. A payer spend rejected inside
   * `__check_auth` reaches clients only in that form. Default false.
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

/**
 * Run `attempt`; if it fails with a same-ledger rejection, wait until the chain is past
 * the ledger that was current before the attempt and run it exactly once more. Any
 * other failure, and a second failure, is rethrown unchanged.
 *
 * @example
 * ```ts
 * await submit(buildSpend({ account, token, to, amount }));
 * const hash = await withNextLedgerRetry(reader, () => submit(buildHoldRule(hold)));
 * ```
 */
export async function withNextLedgerRetry<T>(
  reader: ChainReader,
  attempt: () => Promise<T>,
  opts: RetryOptions = {},
): Promise<T> {
  const retryOn = opts.retryOn ?? DEFAULT_RETRY_ON;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const before = await reader.latestLedger();
  try {
    return await attempt();
  } catch (e) {
    const d = decodeArrhaError(e);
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
  return attempt();
}
