/**
 * Chain-state checks the allowlist cannot do offline: did the Arrha factory deploy this wallet,
 * does this hold exist and belong to this merchant, is the hold whose rule is removed closed. Contract return values are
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
  /** The latest ledger, if the caller already read it (saves an RPC call). */
  readonly latestLedger?: number;
}

/** Factories already seen running the expected wasm (a contract's code never changes here). */
const genuineFactories = new Set<string>();

/** `ArrhaFactory.config` → `{account_wasm_hash, policy, token}`. */
export const FactoryConfigSchema = z.object({
  account_wasm_hash: z.instanceof(Uint8Array).refine((b) => b.length === 32),
  policy: strkey,
  token: strkey,
});

/**
 * The factory runs the `arrha-factory` wasm and pins the relay's kit wasm, policy and token:
 * otherwise its wallets would not carry the guard this relay checks holds against.
 */
async function factoryCheck(
  cfg: RelayConfig,
  net: StellarNetwork,
  reader: string,
): Promise<Denied | null> {
  const key = [
    cfg.rpcUrl,
    cfg.factoryId,
    cfg.factoryWasmHash,
    cfg.accountWasmHash,
    cfg.policyId,
    cfg.usdcSacId,
  ].join(" ");
  if (genuineFactories.has(key)) return null;
  if ((await net.contractWasmHash(cfg.factoryId)) !== cfg.factoryWasmHash)
    return deny("FACTORY_UNTRUSTED");
  const pinned = decodeReturn(
    FactoryConfigSchema,
    await net.read(reader, cfg.factoryId, "config", []),
  );
  if (!pinned.ok) return deny("CHAIN_STATE_UNAVAILABLE");
  const { account_wasm_hash, policy, token } = pinned.value;
  if (
    Buffer.from(account_wasm_hash).toString("hex") !== cfg.accountWasmHash ||
    policy !== cfg.policyId ||
    token !== cfg.usdcSacId
  ) {
    return deny("FACTORY_UNTRUSTED");
  }
  genuineFactories.add(key);
  return null;
}

/**
 * Whether the configured Arrha factory deployed `account` (`factory.is_arrha_account`), after
 * checking the factory runs the `arrha-factory` wasm. Fail-closed like {@link runChainChecks}.
 *
 * @example
 * ```ts
 * const r = await isArrhaAccount("C…", { config, network, reader: sponsor.publicKey() });
 * if (isDenied(r)) return r; // FACTORY_UNTRUSTED or CHAIN_STATE_UNAVAILABLE
 * r.value; // true for wallets the factory deployed
 * ```
 */
export async function isArrhaAccount(
  account: string,
  deps: ChainDeps,
): Promise<{ readonly ok: true; readonly value: boolean } | Denied> {
  const { config: cfg, network: net, reader } = deps;
  try {
    const untrusted = await factoryCheck(cfg, net, reader);
    if (untrusted) return untrusted;
    const vouched = decodeReturn(
      IsArrhaAccountSchema,
      await net.read(reader, cfg.factoryId, "is_arrha_account", [
        Address.fromString(account).toScVal(),
      ]),
    );
    return vouched.ok ? { ok: true, value: vouched.value } : deny("CHAIN_STATE_UNAVAILABLE");
  } catch {
    return deny("CHAIN_STATE_UNAVAILABLE");
  }
}

async function checkOne(c: ChainCheck, deps: ChainDeps): Promise<Denied | null> {
  const { config: cfg, network: net, reader } = deps;
  switch (c.kind) {
    case "factory":
      return factoryCheck(cfg, net, reader);
    case "arrhaWallet": {
      if ((await net.contractWasmHash(c.account)) !== cfg.accountWasmHash)
        return deny("NOT_ARRHA_WALLET");
      // Only the factory deploys with the guard on rule 0 before any other rule can exist.
      const vouched = await isArrhaAccount(c.account, deps);
      if (!vouched.ok) return vouched;
      return vouched.value ? null : deny("NOT_ARRHA_WALLET");
    }
    case "hold": {
      const raw = await net.read(reader, cfg.policyId, "get_hold", [
        Address.fromString(c.account).toScVal(),
        xdr.ScVal.scvU32(c.ruleId),
      ]);
      const hold = decodeReturn(HoldSchema, raw);
      if (!hold.ok) return deny("CHAIN_STATE_UNAVAILABLE");
      if (hold.value === null) return deny("HOLD_NOT_FOUND");
      if (hold.value.token !== cfg.usdcSacId) return deny("HOLD_TOKEN");
      return c.merchants.includes(hold.value.merchant) ? null : deny("HOLD_WRONG_MERCHANT");
    }
    case "closedHold": {
      const raw = await net.read(reader, cfg.policyId, "get_hold", [
        Address.fromString(c.account).toScVal(),
        xdr.ScVal.scvU32(c.ruleId),
      ]);
      const hold = decodeReturn(HoldSchema, raw);
      if (!hold.ok) return deny("CHAIN_STATE_UNAVAILABLE");
      if (hold.value === null) return deny("HOLD_NOT_FOUND");
      if (hold.value.token !== cfg.usdcSacId) return deny("HOLD_TOKEN");
      const h = hold.value;
      if (h.rule_id !== c.ruleId) return deny("CHAIN_STATE_UNAVAILABLE");
      if (h.released || h.captured >= h.authorized) return null;
      // As the policy decides: expired once `valid_until` is below the current ledger.
      const latest = deps.latestLedger ?? (await net.latestLedger());
      return h.valid_until < latest ? null : deny("HOLD_ACTIVE");
    }
  }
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
