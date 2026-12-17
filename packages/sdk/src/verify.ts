/**
 * The merchant-side check of `docs/threat-model.md` ("What a merchant must check before
 * trusting a hold"). The policy's own records are self-reported by the account, so a
 * hold is real only if the account runs the kit wasm, its rule 0 carries the Arrha guard
 * and the hold's rule is exactly the rule the policy expects.
 */
import { z } from "zod";
import { GUARD_RULE_ID, KIT_ACCOUNT_WASM_HASH } from "./constants.ts";
import { decodeArrhaError, errorText } from "./errors.ts";
import type { ChainReader } from "./reader.ts";
import { addr, toB64, u32 } from "./scval.ts";
import {
  AddressSchema,
  ContextRuleSchema,
  ContractSchema,
  GuardedTokenSchema,
  HashHexSchema,
  HoldRecordSchema,
  U32Schema,
  decodeReturn,
  type ContextRule,
} from "./schemas.ts";

/** Parameters of {@link verifyHold}. */
export const VerifyHoldParamsSchema = z.object({
  /** Payer's smart account (`C…`). */
  account: ContractSchema,
  /** Context rule id of the hold, as returned by `add_context_rule`. */
  ruleId: U32Schema.refine((n) => n !== GUARD_RULE_ID, { error: "rule 0 is the guard" }),
  /** The merchant that must be the rule's only signer (`G…` or `C…`). */
  merchant: AddressSchema,
  /** Token contract the hold must be in. */
  token: ContractSchema,
  /** The Arrha policy contract the merchant trusts. */
  policy: ContractSchema,
  /** Account wasm hash to require; defaults to {@link KIT_ACCOUNT_WASM_HASH}. */
  accountWasmHash: HashHexSchema.optional(),
});

/** Parameters of {@link verifyHold}. */
export type VerifyHoldParams = z.input<typeof VerifyHoldParamsSchema>;

/** Why {@link verifyHold} refused a hold. Stable codes; safe to branch on. */
export type VerifyReason =
  | "INVALID_PARAMS"
  | "READ_FAILED"
  | "ACCOUNT_NOT_KIT"
  | "GUARD_MISSING"
  | "GUARD_TOKEN_MISMATCH"
  | "RULE_NOT_FOUND"
  | "RULE_WRONG_TYPE"
  | "RULE_SIGNERS_MISMATCH"
  | "RULE_POLICIES_MISMATCH"
  | "RULE_EXPIRY_MISMATCH"
  | "HOLD_NOT_FOUND"
  | "HOLD_MISMATCH"
  | "HOLD_RELEASED"
  | "HOLD_CAPTURED"
  | "HOLD_EXPIRED";

/** A hold that passed every check, at `latestLedger`. */
export interface VerifiedHold {
  readonly account: string;
  readonly ruleId: number;
  readonly token: string;
  readonly merchant: string;
  /** Amount the payer approved. */
  readonly amount: bigint;
  /** Sum of captures so far. */
  readonly captured: bigint;
  /** What the merchant can still capture: `amount - captured` (> 0). */
  readonly remaining: bigint;
  /** Last ledger (inclusive) at which the merchant can capture. */
  readonly validUntilLedger: number;
  /** Ledger the check ran against. */
  readonly latestLedger: number;
}

/** Result of {@link verifyHold}. */
export type VerifyResult =
  | { readonly ok: true; readonly hold: VerifiedHold }
  | { readonly ok: false; readonly reason: VerifyReason; readonly detail: string };

const fail = (reason: VerifyReason, detail: string): VerifyResult => ({
  ok: false,
  reason,
  detail,
});

class Refused extends Error {
  readonly result: VerifyResult;
  constructor(result: VerifyResult) {
    super("refused");
    this.result = result;
  }
}

async function read<T>(
  reader: ChainReader,
  schema: z.ZodType<T>,
  contract: string,
  fn: string,
  args: string[],
): Promise<T> {
  let raw: string;
  try {
    raw = await reader.call(contract, fn, args);
  } catch (e) {
    const decoded = decodeArrhaError(e);
    if (decoded.kind === "account" && decoded.name === "ContextRuleNotFound")
      throw new Refused(fail("RULE_NOT_FOUND", `${fn}: no such context rule`));
    throw new Refused(fail("READ_FAILED", `${fn}: ${errorText(e).slice(0, 300)}`));
  }
  const decoded = decodeReturn(schema, raw);
  if (decoded === null) throw new Refused(fail("READ_FAILED", `${fn}: unexpected return value`));
  return decoded.value;
}

const isOnly = <T>(list: readonly T[], want: (x: T) => boolean): boolean =>
  list.length === 1 && list[0] !== undefined && want(list[0]);

/**
 * Check, against chain state, that a hold is real and still capturable. Fail-closed:
 * any read failure, decode failure or mismatch returns `ok: false`; it never throws.
 *
 * Checks, in order:
 * 1. the account instance runs the kit account wasm;
 * 2. rule 0 is `Default`, carries the Arrha policy, and the guard protects `token`;
 * 3. rule `ruleId` is `CallContract(token)`, its only signer is `Delegated(merchant)`,
 *    its only policy is the Arrha policy, and its `valid_until` is set;
 * 4. the policy's hold record for `(account, ruleId)` names the same token, merchant
 *    and `valid_until`, is not released or fully captured, and has not expired.
 *
 * The result is a snapshot at `latestLedger`. While the hold is active the guard stops
 * the payer from changing it, so it can only shrink by the merchant's own captures or
 * end by expiry or release.
 *
 * @example
 * ```ts
 * const r = await verifyHold(reader, { account, ruleId, merchant, token, policy });
 * if (!r.ok) return refuse(r.reason);
 * ship(r.hold.remaining);
 * ```
 */
export async function verifyHold(
  reader: ChainReader,
  params: VerifyHoldParams,
): Promise<VerifyResult> {
  const parsed = VerifyHoldParamsSchema.safeParse(params);
  if (!parsed.success)
    return fail("INVALID_PARAMS", parsed.error.issues.map((i) => i.message).join("; "));
  try {
    return await check(reader, parsed.data);
  } catch (e) {
    if (e instanceof Refused) return e.result;
    return fail("READ_FAILED", errorText(e).slice(0, 300));
  }
}

async function check(
  reader: ChainReader,
  p: z.output<typeof VerifyHoldParamsSchema>,
): Promise<VerifyResult> {
  const account = toB64(addr(p.account));
  const latest = U32Schema.safeParse(await reader.latestLedger());
  if (!latest.success) return fail("READ_FAILED", "latest ledger is not a u32");

  // 1. The account runs the kit wasm, so it enforces its rules' policies.
  const wasm = await reader.contractWasmHash(p.account);
  if (wasm !== (p.accountWasmHash ?? KIT_ACCOUNT_WASM_HASH))
    return fail("ACCOUNT_NOT_KIT", `account wasm is ${wasm ?? "none"}`);

  // 2. Rule 0 carries the guard, for this token.
  const guard: ContextRule = await read(reader, ContextRuleSchema, p.account, "get_context_rule", [
    toB64(u32(GUARD_RULE_ID)),
  ]);
  if (guard.context_type[0] !== "Default" || !guard.policies.includes(p.policy))
    return fail("GUARD_MISSING", "rule 0 is not Default with the Arrha policy");
  const guarded = await read(reader, GuardedTokenSchema, p.policy, "guarded_token", [account]);
  if (guarded !== p.token)
    return fail("GUARD_TOKEN_MISMATCH", `guard protects ${guarded ?? "nothing"}`);

  // 3. The hold rule is exactly what the policy expects.
  const rule = await read(reader, ContextRuleSchema, p.account, "get_context_rule", [
    toB64(u32(p.ruleId)),
  ]);
  const type = rule.context_type;
  if (rule.id !== p.ruleId || type[0] !== "CallContract" || type[1] !== p.token)
    return fail("RULE_WRONG_TYPE", "rule is not CallContract(token)");
  if (!isOnly(rule.signers, (s) => s[0] === "Delegated" && s[1] === p.merchant))
    return fail("RULE_SIGNERS_MISMATCH", "rule's only signer is not Delegated(merchant)");
  if (!isOnly(rule.policies, (x) => x === p.policy))
    return fail("RULE_POLICIES_MISMATCH", "rule's only policy is not the Arrha policy");
  if (rule.valid_until === null) return fail("RULE_EXPIRY_MISMATCH", "rule has no expiry");

  // 4. The policy's record matches the rule and is still capturable.
  const hold = await read(reader, HoldRecordSchema, p.policy, "get_hold", [
    account,
    toB64(u32(p.ruleId)),
  ]);
  if (hold === null) return fail("HOLD_NOT_FOUND", "the policy has no hold on this rule");
  if (hold.rule_id !== p.ruleId || hold.token !== p.token || hold.merchant !== p.merchant)
    return fail("HOLD_MISMATCH", "hold record names another rule, token or merchant");
  if (hold.valid_until !== rule.valid_until)
    return fail("RULE_EXPIRY_MISMATCH", "rule and hold expire at different ledgers");
  if (hold.authorized <= 0n || hold.captured < 0n || hold.captured > hold.authorized)
    return fail("HOLD_MISMATCH", "hold amounts are inconsistent");
  if (hold.released) return fail("HOLD_RELEASED", "the merchant released this hold");
  if (hold.captured === hold.authorized) return fail("HOLD_CAPTURED", "fully captured");
  if (hold.valid_until < latest.data)
    return fail("HOLD_EXPIRED", `expired at ledger ${String(hold.valid_until)}`);

  return {
    ok: true,
    hold: {
      account: p.account,
      ruleId: p.ruleId,
      token: p.token,
      merchant: p.merchant,
      amount: hold.authorized,
      captured: hold.captured,
      remaining: hold.authorized - hold.captured,
      validUntilLedger: hold.valid_until,
      latestLedger: latest.data,
    },
  };
}
