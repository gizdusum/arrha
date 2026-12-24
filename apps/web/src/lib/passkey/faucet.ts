/**
 * The faucet gives a wallet $250 once, then tops it back up to $250 when it holds less than $200,
 * at most every 6 hours (packages/relay `topUpRules`). Its refusal for a wallet it already served
 * that still holds $200 or more (`FAUCET_ALREADY_GIVEN`) is not a failure: the guest has their
 * test dollars. On 22 Dec the owner's iPhone showed it in red right after approving a hold
 * (docs/sealed-fixes.md). Pure, so the node test runner can check it.
 */
import { msg } from "../i18n/translate.ts";

/** Said instead of the refusal, calmly. */
export const FAUCET_ALREADY_HAD = msg("You already have your test dollars.");

/** Its answer was lost, so nobody here knows; asking again never pays twice (the relay checks). */
export const FAUCET_NO_ANSWER = msg(
  "The answer was lost on the way, so your test dollars may be coming. If they are not here in two minutes, ask again.",
);

/** True when the error is the relay's "already received test USDC" refusal (or wraps it). */
export function isFaucetAlreadyGiven(e: unknown): boolean {
  for (let cur = e, depth = 0; cur instanceof Error && depth < 5; depth++) {
    if ((cur as { reason?: unknown }).reason === "FAUCET_ALREADY_GIVEN") return true;
    cur = cur.cause;
  }
  return false;
}
