/**
 * Zod schemas for everything that crosses the SDK boundary: caller parameters and
 * contract return values (decoded with `scValToNative`).
 */
import { StrKey, scValToNative } from "@stellar/stellar-sdk";
import { z } from "zod";
import { fromB64 } from "./scval.ts";

/** Any `G…` account or `C…` contract address. */
export const AddressSchema = z
  .string()
  .refine((s) => StrKey.isValidEd25519PublicKey(s) || StrKey.isValidContract(s), {
    error: "expected a G… or C… address",
  });

/** A `C…` contract address. */
export const ContractSchema = z
  .string()
  .refine((s) => StrKey.isValidContract(s), { error: "expected a C… contract address" });

/** A `u32` such as a ledger sequence or a context rule id. */
export const U32Schema = z.number().int().min(0).max(0xffff_ffff);

/** A positive `i128` amount in the token's smallest unit. */
export const AmountSchema = z
  .bigint()
  .refine((n) => n > 0n && n < 2n ** 127n, { error: "expected 0 < amount < 2^127" });

/** 32-byte hash as lowercase hex. */
export const HashHexSchema = z.string().regex(/^[0-9a-f]{64}$/);

/** `ArrhaPolicy.get_hold` → `Option<Hold>` (`None` decodes to null). */
export const HoldRecordSchema = z
  .object({
    rule_id: U32Schema,
    token: AddressSchema,
    merchant: AddressSchema,
    authorized: z.bigint(),
    captured: z.bigint(),
    valid_until: U32Schema,
    released: z.boolean(),
  })
  .nullable();

/** A stored hold as the policy reports it. */
export type HoldRecord = NonNullable<z.infer<typeof HoldRecordSchema>>;

/** `ArrhaPolicy.get_holds` → `Vec<Hold>`: every hold still stored for the account. */
export const HoldListSchema = z.array(HoldRecordSchema.unwrap());

/** `ArrhaFactory.config` → `Config`. */
export const FactoryConfigSchema = z.object({
  account_wasm_hash: z.instanceof(Uint8Array),
  policy: ContractSchema,
  token: ContractSchema,
});

/** `ArrhaPolicy.guarded_token` → `Option<Address>`. */
export const GuardedTokenSchema = AddressSchema.nullable();

/** OZ `ContextRuleType`. */
export const ContextRuleTypeSchema = z.union([
  z.tuple([z.literal("Default")]),
  z.tuple([z.literal("CallContract"), AddressSchema]),
  z.tuple([z.literal("CreateContract"), z.instanceof(Uint8Array)]),
]);

/** OZ `Signer`. */
export const SignerSchema = z.union([
  z.tuple([z.literal("Delegated"), AddressSchema]),
  z.tuple([z.literal("External"), AddressSchema, z.instanceof(Uint8Array)]),
]);

/** OZ `SmartAccount.get_context_rule` → `ContextRule`. */
export const ContextRuleSchema = z.object({
  id: U32Schema,
  context_type: ContextRuleTypeSchema,
  name: z.string(),
  signers: z.array(SignerSchema),
  signer_ids: z.array(U32Schema),
  policies: z.array(ContractSchema),
  policy_ids: z.array(U32Schema),
  valid_until: U32Schema.nullable(),
});

/** A context rule as the account reports it. */
export type ContextRule = z.infer<typeof ContextRuleSchema>;

/**
 * Decode a base64 contract return value with a Zod schema. `Option::None` (`Void`)
 * decodes to `null`. Returns `null` on any failure, so callers fail closed.
 *
 * @example
 * ```ts
 * decodeReturn(GuardedTokenSchema, toB64(xdr.ScVal.scvVoid())); // { value: null }
 * ```
 */
export function decodeReturn<T>(schema: z.ZodType<T>, b64: string): { value: T } | null {
  let native: unknown;
  try {
    native = scValToNative(fromB64(b64));
  } catch {
    return null;
  }
  const parsed = schema.safeParse(native ?? null);
  return parsed.success ? { value: parsed.data } : null;
}
