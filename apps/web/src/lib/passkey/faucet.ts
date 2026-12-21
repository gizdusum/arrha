/**
 * The faucet serves each wallet once. Its refusal for a wallet it already served
 * (`FAUCET_ALREADY_GIVEN`) is not a failure: the guest has their test dollars. On 22 Dec the
 * owner's iPhone showed it in red right after approving a hold (docs/sealed-fixes.md).
 * Pure, so the node test runner can check it.
 */

/** Said instead of the refusal, calmly. */
export const FAUCET_ALREADY_HAD = "You already have your test dollars.";

/** True when the error is the relay's "already received test USDC" refusal (or wraps it). */
export function isFaucetAlreadyGiven(e: unknown): boolean {
  for (let cur = e, depth = 0; cur instanceof Error && depth < 5; depth++) {
    if ((cur as { reason?: unknown }).reason === "FAUCET_ALREADY_GIVEN") return true;
    cur = cur.cause;
  }
  return false;
}
