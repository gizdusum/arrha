/**
 * The same-ledger retry rule (docs/LIMITATIONS.md, "Same-ledger spends are counted
 * conservatively"): the guard counts every spend it approved for an account in the current
 * ledger, even one that later failed, so a second spend or hold of the same account in that
 * ledger can be rejected and succeed one ledger later. On such a rejection, wait for the next
 * ledger and try once more before showing the error.
 */
import { ChainError } from "./errors.ts";

/**
 * Rejections that may be the same-ledger effect: `BelowHeld` (#10), `InsufficientFunds`
 * (#16), the opaque auth rejection a payer spend gets, and the relay's simulation refusal
 * (the relay keeps the detail server-side).
 */
const SAME_LEDGER =
  /Error\(Contract, #1[06]\)|Error\(Auth, InvalidAction\)|SIMULATION_ERROR|SIMULATION_FAILED/;

export function isSameLedgerRejection(e: unknown): boolean {
  if (e instanceof Error)
    return SAME_LEDGER.test(`${e.name} ${e.message}`) || isSameLedgerRejection(e.cause);
  if (typeof e === "string") return SAME_LEDGER.test(e);
  return false;
}

/**
 * Runs `attempt`; if it fails with a same-ledger rejection, waits for the next ledger and runs
 * it exactly once more. Any other failure, or a second failure, is thrown as is.
 */
export async function retryOnceNextLedger<T>(
  attempt: () => Promise<T>,
  waitForNextLedger: () => Promise<void>,
  isRetryable: (e: unknown) => boolean = isSameLedgerRejection,
): Promise<T> {
  try {
    return await attempt();
  } catch (e) {
    if (!isRetryable(e)) throw e;
    await waitForNextLedger();
    return attempt();
  }
}

/** Polls `latestLedger` until it moves past the current one (about 5 s on testnet). */
export async function waitForNextLedger(
  latestLedger: () => Promise<number>,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  maxPolls = 20,
): Promise<void> {
  const start = await latestLedger();
  for (let i = 0; i < maxPolls; i++) {
    await sleep(1000);
    if ((await latestLedger()) > start) return;
  }
  throw new ChainError(
    "NO_NEW_LEDGER",
    "The network did not close a new ledger in time. Try again.",
  );
}
