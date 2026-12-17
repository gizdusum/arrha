/**
 * Rule names that tie an on-chain hold to the merchant's request. Every contract encoding
 * comes from `@arrha/sdk` (builders and install params); `encoding.test.ts` pins it to the
 * deployed policy wasm's spec.
 */
import { HoldError } from "../types.ts";

/** Context rule names are at most 20 UTF-8 bytes (`MAX_NAME_SIZE` in the account). */
export const MAX_RULE_NAME_BYTES = 20;

/**
 * Name of the context rule that carries a hold. It ties the on-chain rule to the merchant's
 * request, so the merchant console can match them; at most 20 bytes.
 */
export function holdRuleName(requestId: string): string {
  const name = `arrha ${requestId}`;
  if (new TextEncoder().encode(name).length > MAX_RULE_NAME_BYTES) {
    throw new HoldError("BAD_STATE", `Request id ${requestId} is too long for a rule name`);
  }
  return name;
}

/** The request id in a rule name made by {@link holdRuleName}, or null. */
export function requestIdFromRuleName(name: string): string | null {
  const m = /^arrha ([A-Za-z0-9_-]{1,14})$/.exec(name);
  return m?.[1] ?? null;
}
