/**
 * Unsigned invocations for every Arrha action, with the exact argument encoding the
 * contracts expect (checked against the testnet e2e run in `docs/testnet.md`). Each
 * builder validates its parameters with Zod and throws {@link ArrhaSdkError}
 * `INVALID_PARAMS` on bad input; nothing here touches the network or signs.
 */
import { Address, xdr } from "@stellar/stellar-sdk";
import { z } from "zod";
import { GUARD_RULE_ID } from "./constants.ts";
import { ArrhaSdkError } from "./errors.ts";
import { addr, delegated, i128, map, struct, sym, toB64, u32, variant } from "./scval.ts";
import { AddressSchema, AmountSchema, ContractSchema, U32Schema } from "./schemas.ts";

/**
 * One contract call, unsigned. `args` are base64 `ScVal`s; `hostFunction` is the base64
 * `HostFunction` (InvokeContract) for `Operation.invokeHostFunction` after simulation.
 */
export interface Invocation {
  readonly contractId: string;
  readonly functionName: string;
  readonly args: readonly string[];
  readonly hostFunction: string;
}

/** Which context rule the account must be authorized with, and who signs it. */
export interface SignedBy {
  /** Context rule id to put in the account's `AuthPayload`. */
  readonly ruleId: number;
  /** Who signs: the payer (rule 0), the merchant (hold rule), or the merchant's own auth. */
  readonly signer: "payer" | "merchant";
}

/** An {@link Invocation} plus how it must be authorized. */
export interface ArrhaCall extends Invocation {
  readonly auth: SignedBy;
}

function parse<T>(schema: z.ZodType<T>, params: unknown): T {
  const r = schema.safeParse(params);
  if (!r.success)
    throw new ArrhaSdkError(
      "INVALID_PARAMS",
      r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
    );
  return r.data;
}

function invocation(contractId: string, functionName: string, args: xdr.ScVal[]): Invocation {
  const hostFunction = xdr.HostFunction.hostFunctionTypeInvokeContract(
    new xdr.InvokeContractArgs({
      contractAddress: Address.fromString(contractId).toScAddress(),
      functionName,
      args,
    }),
  );
  return {
    contractId,
    functionName,
    args: args.map(toB64),
    hostFunction: hostFunction.toXdr("base64"),
  };
}

/**
 * `InstallParams::Hold(HoldParams { token, merchant, amount })` as base64: the policy's
 * value in the `policies` map of `add_context_rule` (what {@link buildHoldRule} uses).
 *
 * @example
 * ```ts
 * const params = holdInstallParams({ token, merchant, amount: 50_0000000n });
 * ```
 */
export function holdInstallParams(params: {
  token: string;
  merchant: string;
  amount: bigint;
}): string {
  const p = parse(
    z.object({ token: ContractSchema, merchant: AddressSchema, amount: AmountSchema }),
    params,
  );
  return toB64(holdParamsVal(p.token, p.merchant, p.amount));
}

const holdParamsVal = (token: string, merchant: string, amount: bigint): xdr.ScVal =>
  variant("Hold", struct({ amount: i128(amount), merchant: addr(merchant), token: addr(token) }));

/**
 * `InstallParams::Guard(GuardParams { token })`: the value for the Arrha policy in the
 * account constructor's policy map (the guard on rule 0).
 *
 * @example
 * ```ts
 * const guard = guardInstallParams({ token: usdcSac }); // base64 ScVal
 * ```
 */
export function guardInstallParams(p: { token: string }): string {
  const { token } = parse(z.object({ token: ContractSchema }), p);
  return toB64(variant("Guard", struct({ token: addr(token) })));
}

/** Parameters of {@link buildHoldRule}. */
export const HoldRuleParamsSchema = z.object({
  /** Payer's smart account. */
  account: ContractSchema,
  /** The Arrha policy. */
  policy: ContractSchema,
  /** Token contract (the one the guard protects). */
  token: ContractSchema,
  /** The merchant that may capture (`G…` or `C…`). Arrha's relay pays no fees for a `C…` one. */
  merchant: AddressSchema,
  /** Amount the payer approves. */
  amount: AmountSchema,
  /** Last ledger (inclusive) at which the merchant can capture; ≤ 31 days ahead. */
  validUntilLedger: U32Schema,
  /** Rule name shown in wallets (≤ 20 bytes in OZ 0.8). */
  name: z.string().min(1).max(20).default("arrha hold"),
});

/**
 * The payer's approval of a hold: `account.add_context_rule(CallContract(token), name,
 * Some(valid_until), [Delegated(merchant)], { policy: Hold { amount, merchant, token } })`.
 * The payer signs it on rule 0; the new rule id is the call's return value.
 *
 * @example
 * ```ts
 * const call = buildHoldRule({ account, policy, token, merchant, amount: 200_0000000n,
 *   validUntilLedger: latest + 17_280 });
 * ```
 */
export function buildHoldRule(params: z.input<typeof HoldRuleParamsSchema>): ArrhaCall {
  const p = parse(HoldRuleParamsSchema, params);
  return {
    ...invocation(p.account, "add_context_rule", [
      variant("CallContract", addr(p.token)),
      xdr.ScVal.scvString(p.name),
      u32(p.validUntilLedger),
      xdr.ScVal.scvVec([delegated(p.merchant)]),
      map([[addr(p.policy), holdParamsVal(p.token, p.merchant, p.amount)]]),
    ]),
    auth: { ruleId: GUARD_RULE_ID, signer: "payer" },
  };
}

/** Parameters of {@link buildCapture} and {@link buildSpend}. */
export const TransferParamsSchema = z.object({
  /** Payer's smart account (the `from`). */
  account: ContractSchema,
  /** Token contract. */
  token: ContractSchema,
  /** Recipient. For a capture, the merchant itself (the policy allows nothing else). */
  to: AddressSchema,
  /** Amount in the token's smallest unit. */
  amount: AmountSchema,
});

/** Parameters of {@link buildCapture}. */
export const CaptureParamsSchema = TransferParamsSchema.extend({
  /** Context rule id of the hold. */
  ruleId: U32Schema.refine((n) => n !== GUARD_RULE_ID, { error: "rule 0 is the guard" }),
});

/**
 * A merchant capture: `token.transfer(account, to, amount)`, authorized for the account
 * by the merchant on the hold's rule. `to` must be the merchant and the total of all
 * captures must stay within the hold; the policy rejects anything else.
 *
 * @example
 * ```ts
 * const call = buildCapture({ account, token, to: merchant, amount: 140_0000000n, ruleId });
 * ```
 */
export function buildCapture(params: z.input<typeof CaptureParamsSchema>): ArrhaCall {
  const p = parse(CaptureParamsSchema, params);
  return {
    ...invocation(p.token, "transfer", [addr(p.account), addr(p.to), i128(p.amount)]),
    auth: { ruleId: p.ruleId, signer: "merchant" },
  };
}

/** Parameters of {@link buildRelease}. */
export const ReleaseParamsSchema = z.object({
  policy: ContractSchema,
  account: ContractSchema,
  ruleId: U32Schema.refine((n) => n !== GUARD_RULE_ID, { error: "rule 0 is the guard" }),
});

/**
 * The merchant voids what is left of a hold: `policy.release(account, ruleId)`. Needs
 * the merchant's own authorization (not the account's).
 *
 * @example
 * ```ts
 * const call = buildRelease({ policy, account, ruleId });
 * ```
 */
export function buildRelease(params: z.input<typeof ReleaseParamsSchema>): Invocation {
  const p = parse(ReleaseParamsSchema, params);
  return invocation(p.policy, "release", [addr(p.account), u32(p.ruleId)]);
}

/**
 * A payer spend: `account.execute(token, "transfer", [account, to, amount])`, signed by
 * the payer on rule 0. While anything is held this is the only way to spend, and it may
 * not dip into held funds.
 *
 * @example
 * ```ts
 * const call = buildSpend({ account, token, to: friend, amount: 10_0000000n });
 * ```
 */
export function buildSpend(params: z.input<typeof TransferParamsSchema>): ArrhaCall {
  const p = parse(TransferParamsSchema, params);
  return {
    ...invocation(p.account, "execute", [
      addr(p.token),
      sym("transfer"),
      xdr.ScVal.scvVec([addr(p.account), addr(p.to), i128(p.amount)]),
    ]),
    auth: { ruleId: GUARD_RULE_ID, signer: "payer" },
  };
}

/** Parameters of {@link buildRemoveRule}. */
export const RemoveRuleParamsSchema = z.object({
  account: ContractSchema,
  ruleId: U32Schema.refine((n) => n !== GUARD_RULE_ID, { error: "rule 0 is the guard" }),
});

/**
 * The payer deletes a closed hold's rule: `account.remove_context_rule(ruleId)`, signed by the
 * payer on rule 0. The policy refuses it for an active hold and for the guard's rule, so only
 * fully captured, released or expired holds can go; the hold's record goes with the rule.
 *
 * @example
 * ```ts
 * const call = buildRemoveRule({ account, ruleId: 3 });
 * ```
 */
export function buildRemoveRule(params: z.input<typeof RemoveRuleParamsSchema>): ArrhaCall {
  const p = parse(RemoveRuleParamsSchema, params);
  return {
    ...invocation(p.account, "remove_context_rule", [u32(p.ruleId)]),
    auth: { ruleId: GUARD_RULE_ID, signer: "payer" },
  };
}
