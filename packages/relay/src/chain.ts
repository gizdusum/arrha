/**
 * Chain-state checks the allowlist cannot do offline: did the Arrha factory deploy this wallet,
 * does this hold exist and belong to this merchant. Contract return values are
 * decoded with `scValToNative` and validated with Zod before use.
 */
import { Address, StrKey, scValToNative, xdr } from "@stellar/stellar-sdk";
import { z } from "zod";
import type { ChainCheck } from "./allowlist.ts";
import type { RelayConfig } from "./config.ts";
import { deny, type Denied } from "./errors.ts";
import type { StellarNetwork } from "./network.ts";

const strkey = z
  .string()
  .refine((s) => StrKey.isValidContract(s) || StrKey.isValidEd25519PublicKey(s));

/** `ArrhaPolicy.get_hold` → `Option<Hold>` (None decodes to null). */
export const HoldSchema = z
  .object({
    rule_id: z.number().int().nonnegative(),
    token: strkey,
    merchant: strkey,
    authorized: z.bigint(),
    captured: z.bigint(),
    valid_until: z.number().int().nonnegative(),
    released: z.boolean(),
  })
  .nullable();
export type Hold = NonNullable<z.infer<typeof HoldSchema>>;

/** `ArrhaFactory.is_arrha_account` → `bool`. */
export const IsArrhaAccountSchema = z.boolean();

/**
 * Decode a contract return value with a Zod schema; `null` if it does not fit.
 *
 * @example
 * ```ts
 * decodeReturn(IsArrhaAccountSchema, xdr.ScVal.scvBool(true)); // { ok: true, value: true }
 * ```
 */
export function decodeReturn<T>(
  schema: z.ZodType<T>,
  v: xdr.ScVal,
): { ok: true; value: T } | { ok: false } {
  let native: unknown;
  try {
    native = scValToNative(v);
  } catch {
    return { ok: false };
  }
  const parsed = schema.safeParse(native ?? null);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false };
}

/** What {@link runChainChecks} needs. */
export interface ChainDeps {
  readonly config: RelayConfig;
  readonly network: StellarNetwork;
  /** Source account for read-only simulations. */
  readonly reader: string;
}

async function checkOne(c: ChainCheck, deps: ChainDeps): Promise<Denied | null> {
  const { config: cfg, network: net, reader } = deps;
  const account = Address.fromString(c.account).toScVal();
  if (c.kind === "arrhaWallet") {
    if ((await net.contractWasmHash(c.account)) !== cfg.accountWasmHash)
      return deny("NOT_ARRHA_WALLET");
    // Only the factory deploys with the guard on rule 0 before any other rule can exist.
    const vouched = decodeReturn(
      IsArrhaAccountSchema,
      await net.read(reader, cfg.factoryId, "is_arrha_account", [account]),
    );
    if (!vouched.ok) return deny("CHAIN_STATE_UNAVAILABLE");
    return vouched.value ? null : deny("NOT_ARRHA_WALLET");
  }
  const raw = await net.read(reader, cfg.policyId, "get_hold", [
    account,
    xdr.ScVal.scvU32(c.ruleId),
  ]);
  const hold = decodeReturn(HoldSchema, raw);
  if (!hold.ok) return deny("CHAIN_STATE_UNAVAILABLE");
  if (hold.value === null) return deny("HOLD_NOT_FOUND");
  if (hold.value.token !== cfg.usdcSacId) return deny("HOLD_TOKEN");
  return c.merchants.includes(hold.value.merchant) ? null : deny("HOLD_WRONG_MERCHANT");
}

/**
 * Run the chain checks an allowed call carries. Fail-closed: a network error or an
 * unexpected return shape is a refusal (`CHAIN_STATE_UNAVAILABLE`), never a pass.
 *
 * @example
 * ```ts
 * const bad = await runChainChecks([{ kind: "arrhaWallet", account: "C…" }], { config, network, reader: sponsor.publicKey() });
 * if (bad) return bad; // e.g. reason "NOT_ARRHA_WALLET"
 * ```
 */
export async function runChainChecks(
  checks: readonly ChainCheck[],
  deps: ChainDeps,
): Promise<Denied | null> {
  for (const c of checks) {
    let result: Denied | null;
    try {
      result = await checkOne(c, deps);
    } catch {
      return deny("CHAIN_STATE_UNAVAILABLE");
    }
    if (result) return result;
  }
  return null;
}
