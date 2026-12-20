/**
 * The merchant-side check of `docs/threat-model.md` ("What a merchant must check before
 * trusting a hold"). The policy's own records are self-reported by the account, so a
 * hold is real only if the Arrha factory deployed the account (guard installed by its
 * constructor), the account has no rule besides its guard rule and Arrha hold rules,
 * and the hold's rule is exactly the rule the policy expects.
 */
import { z } from "zod";
import {
  FACTORY_WASM_HASH,
  GUARD_RULE_ID,
  KIT_ACCOUNT_WASM_HASH,
  TESTNET_FACTORY_ID,
} from "./constants.ts";
import { decodeArrhaError, errorText } from "./errors.ts";
import type { AtLedger, ChainReader } from "./reader.ts";
import { addr, hex, toB64, u32 } from "./scval.ts";
import {
  AddressSchema,
  ContextRuleSchema,
  ContractSchema,
  FactoryConfigSchema,
  GuardedTokenSchema,
  HashHexSchema,
  HoldListSchema,
  HoldRecordSchema,
  U32Schema,
  decodeReturn,
  type ContextRule,
  type HoldRecord,
} from "./schemas.ts";

/** Default `minLedgersLeft` of {@link verifyHold}: about 10 minutes at 5 s a ledger. */
export const DEFAULT_MIN_LEDGERS_LEFT = 120;

/** Default `maxLedgerSpread` of {@link verifyHold}. */
export const DEFAULT_MAX_LEDGER_SPREAD = 3;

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
  /**
   * The Arrha factory the merchant trusts; it must have deployed the account. Take it from
   * your own configuration, never from the payer or the request. Default
   * {@link TESTNET_FACTORY_ID}.
   */
  factory: ContractSchema.default(TESTNET_FACTORY_ID),
  /** Wasm hash the factory must run; defaults to {@link FACTORY_WASM_HASH}. */
  factoryWasmHash: HashHexSchema.optional(),
  /** Account wasm hash to require; defaults to {@link KIT_ACCOUNT_WASM_HASH}. */
  accountWasmHash: HashHexSchema.optional(),
  /**
   * Ledgers the hold must still have left: a capture needs time to land. A hold with
   * `valid_until <= ledger + minLedgersLeft` is `HOLD_EXPIRES_TOO_SOON`.
   */
  minLedgersLeft: U32Schema.default(DEFAULT_MIN_LEDGERS_LEFT),
  /** Most ledgers the reads may lie apart before the result counts as inconsistent. */
  maxLedgerSpread: U32Schema.default(DEFAULT_MAX_LEDGER_SPREAD),
});

/** Parameters of {@link verifyHold}. */
export type VerifyHoldParams = z.input<typeof VerifyHoldParamsSchema>;

/** Why {@link verifyHold} refused a hold. Stable codes; safe to branch on. */
export type VerifyReason =
  | "INVALID_PARAMS"
  | "READ_FAILED"
  | "INCONSISTENT_READS"
  | "FACTORY_NOT_ARRHA"
  | "FACTORY_MISMATCH"
  | "ACCOUNT_NOT_KIT"
  | "NOT_FACTORY_ACCOUNT"
  | "GUARD_MISSING"
  | "GUARD_TOKEN_MISMATCH"
  | "UNEXPECTED_RULE"
  | "RULE_NOT_FOUND"
  | "RULE_WRONG_TYPE"
  | "RULE_SIGNERS_MISMATCH"
  | "RULE_POLICIES_MISMATCH"
  | "RULE_EXPIRY_MISMATCH"
  | "HOLD_NOT_FOUND"
  | "HOLD_MISMATCH"
  | "HOLD_RELEASED"
  | "HOLD_CAPTURED"
  | "HOLD_EXPIRED"
  | "HOLD_EXPIRES_TOO_SOON"
  | "BALANCE_BELOW_HELD";

/** A hold that passed every check. */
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
  /** The newest ledger any read saw; every read lay within `maxLedgerSpread` of it. */
  readonly ledger: number;
  /** The account's `token` balance at the time of the read. */
  readonly balance: bigint;
  /**
   * Sum of `remaining` over every active hold of the account (this one included), at
   * `ledger`. Released, fully captured and expired holds do not count.
   */
  readonly heldTotal: bigint;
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
    super(result.ok ? "ok" : result.reason);
    this.result = result;
  }
}

type Params = z.output<typeof VerifyHoldParamsSchema>;

/** Collects the ledger of every read, to check they agree. */
class Reads {
  readonly ledgers: number[] = [];
  readonly reader: ChainReader;
  readonly account: string;

  constructor(reader: ChainReader, account: string) {
    this.reader = reader;
    this.account = account;
  }

  private seen<T>(r: AtLedger<T>): T {
    this.ledgers.push(r.ledger);
    return r.value;
  }

  async latest(): Promise<void> {
    this.ledgers.push(await this.reader.latestLedger());
  }

  async wasm(contract: string): Promise<string | null> {
    return this.seen(await this.reader.contractWasmHash(contract));
  }

  async call<T>(schema: z.ZodType<T>, contract: string, fn: string, args: string[]): Promise<T> {
    let raw: AtLedger<string>;
    try {
      raw = await this.reader.call(contract, fn, args);
    } catch (e) {
      const d = decodeArrhaError(e, { account: this.account });
      if (d.kind === "account" && d.name === "ContextRuleNotFound")
        throw new Refused(fail("RULE_NOT_FOUND", `${fn}: no such context rule`));
      throw new Refused(fail("READ_FAILED", `${fn}: ${errorText(e).slice(0, 300)}`));
    }
    const decoded = decodeReturn(schema, this.seen(raw));
    if (decoded === null) throw new Refused(fail("READ_FAILED", `${fn}: unexpected return value`));
    return decoded.value;
  }
}

const isOnly = <T>(list: readonly T[], want: (x: T) => boolean): boolean =>
  list.length === 1 && list[0] !== undefined && want(list[0]);

/**
 * Check, against chain state, that a hold is real and still capturable. Fail-closed:
 * any read failure, decode failure or mismatch returns `ok: false`; it never throws.
 *
 * Checks:
 * 1. the factory runs the arrha-factory wasm and is pinned to the kit wasm, `policy` and
 *    `token`; it deployed the account, and the account instance runs the kit account wasm;
 * 2. rule 0 is `Default`, carries the Arrha policy, and the guard protects `token`;
 * 3. the account has no rule besides rule 0 and the rules of the policy's hold records,
 *    and each of those is `CallContract(token)` with only `Delegated(its merchant)` and
 *    only the Arrha policy (closed holds included);
 * 4. rule `ruleId` is that shape for `merchant`, with a `valid_until`;
 * 5. the policy's record for `(account, ruleId)` names the same token, merchant and
 *    `valid_until`, is not released or fully captured, and has more than
 *    `minLedgersLeft` ledgers left;
 * 6. all reads lie within `maxLedgerSpread` ledgers of each other;
 * 7. the account's `token` balance covers the remaining amounts of all its active holds
 *    (this one and the others), so every hold could be captured in full.
 *
 * Use an RPC you trust (your own node or a provider you contract with): every check
 * reads through it. The result is a snapshot; while the hold is active the guard stops
 * the payer from changing it, so it can only shrink by the merchant's own captures or
 * end by expiry or release. Check 7 is a check of the moment: the balance can change
 * after it (the contract, not this check, keeps it at or above the held total).
 *
 * @example
 * ```ts
 * const r = await verifyHold(reader, { account, ruleId, merchant, token, policy, factory });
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
    return await check(new Reads(reader, parsed.data.account), parsed.data);
  } catch (e) {
    if (e instanceof Refused) return e.result;
    return fail("READ_FAILED", errorText(e).slice(0, 300));
  }
}

/** Shape of a hold rule: `CallContract(token)`, only `Delegated(merchant)`, only the policy. */
function holdRuleProblem(rule: ContextRule, p: Params, merchant: string): VerifyResult | null {
  const type = rule.context_type;
  if (type[0] !== "CallContract" || type[1] !== p.token)
    return fail("RULE_WRONG_TYPE", `rule ${String(rule.id)} is not CallContract(token)`);
  if (!isOnly(rule.signers, (s) => s[0] === "Delegated" && s[1] === merchant))
    return fail("RULE_SIGNERS_MISMATCH", `rule ${String(rule.id)}: signer is not the merchant`);
  if (!isOnly(rule.policies, (x) => x === p.policy))
    return fail("RULE_POLICIES_MISMATCH", `rule ${String(rule.id)}: not only the Arrha policy`);
  if (rule.valid_until === null)
    return fail("RULE_EXPIRY_MISMATCH", `rule ${String(rule.id)} has no expiry`);
  return null;
}

async function check(r: Reads, p: Params): Promise<VerifyResult> {
  const account = toB64(addr(p.account));
  const ruleArg = (id: number) => [toB64(u32(id))];
  const wantWasm = p.accountWasmHash ?? KIT_ACCOUNT_WASM_HASH;

  // Every independent read at once, so they land in as few ledgers as possible. They
  // settle before any is judged, so the first failing check names the reason (a SAC's
  // failed rule read must not hide that it is not a kit account).
  const settled = <T>(p: Promise<T>) =>
    p.then(
      (value) => () => value,
      (e: unknown) => () => {
        throw e;
      },
    );
  const [latest, factoryCode, config, vouched, wasm, count, guard, guarded, holdList, balance] =
    await Promise.all([
      settled(r.latest()),
      settled(r.wasm(p.factory)),
      settled(r.call(FactoryConfigSchema, p.factory, "config", [])),
      settled(r.call(z.boolean(), p.factory, "is_arrha_account", [account])),
      settled(r.wasm(p.account)),
      settled(r.call(U32Schema, p.account, "get_context_rules_count", [])),
      settled(r.call(ContextRuleSchema, p.account, "get_context_rule", ruleArg(GUARD_RULE_ID))),
      settled(r.call(GuardedTokenSchema, p.policy, "guarded_token", [account])),
      settled(r.call(HoldListSchema, p.policy, "get_holds", [account])),
      settled(r.call(z.bigint(), p.token, "balance", [account])),
    ]);
  latest();

  // 1. The factory is a real arrha-factory (anyone can deploy a contract that answers
  // `is_arrha_account` with true) and it made this account with the guard.
  const wantFactory = p.factoryWasmHash ?? FACTORY_WASM_HASH;
  const fcode = factoryCode();
  if (fcode !== wantFactory)
    return fail("FACTORY_NOT_ARRHA", `factory wasm is ${fcode ?? "none"}, not arrha-factory`);
  const c = config();
  if (hex(c.account_wasm_hash) !== wantWasm || c.policy !== p.policy || c.token !== p.token)
    return fail("FACTORY_MISMATCH", "the factory is not pinned to this wasm, policy and token");
  const code = wasm();
  if (code !== wantWasm) return fail("ACCOUNT_NOT_KIT", `account wasm is ${code ?? "none"}`);
  if (!vouched()) return fail("NOT_FACTORY_ACCOUNT", "the factory did not deploy this account");

  // 2. Rule 0 carries the guard, for this token.
  const rule0 = guard();
  if (rule0.context_type[0] !== "Default" || !rule0.policies.includes(p.policy))
    return fail("GUARD_MISSING", "rule 0 is not Default with the Arrha policy");
  const protects = guarded();
  if (protects !== p.token)
    return fail("GUARD_TOKEN_MISMATCH", `guard protects ${protects ?? "nothing"}`);

  // 3. No rule besides rule 0 and Arrha hold rules. Rule ids are unique and the count
  // is of live rules, so if every hold record's rule exists and the count matches,
  // there is nothing else.
  const holds = holdList();
  const byRule = new Map<number, HoldRecord>(holds.map((h) => [h.rule_id, h]));
  if (byRule.has(GUARD_RULE_ID) || byRule.size !== holds.length)
    return fail("HOLD_MISMATCH", "hold records repeat a rule id or claim rule 0");
  const rulesCount = count();
  if (rulesCount !== byRule.size + 1)
    return fail(
      "UNEXPECTED_RULE",
      `account has ${String(rulesCount)} rules; only ${String(byRule.size + 1)} are the guard and holds`,
    );
  const target = byRule.get(p.ruleId);
  if (target === undefined) return fail("HOLD_NOT_FOUND", "the policy has no hold on this rule");
  const rules = await Promise.all(
    [...byRule.keys()].map((id) =>
      r.call(ContextRuleSchema, p.account, "get_context_rule", ruleArg(id)),
    ),
  );
  for (const rule of rules) {
    const h = byRule.get(rule.id);
    if (h === undefined) return fail("UNEXPECTED_RULE", `rule ${String(rule.id)} is not a hold`);
    if (rule.id === p.ruleId) continue; // checked below with the merchant's own reasons
    if (holdRuleProblem(rule, p, h.merchant) !== null)
      return fail("UNEXPECTED_RULE", `rule ${String(rule.id)} is not an Arrha hold rule`);
  }

  // 4. The hold rule is exactly what the policy expects, for this merchant.
  const rule = rules.find((x) => x.id === p.ruleId);
  if (rule === undefined) return fail("RULE_NOT_FOUND", "the hold's rule is missing");
  const problem = holdRuleProblem(rule, p, p.merchant);
  if (problem !== null) return problem;

  // 5. The policy's record matches the rule and is still capturable.
  const hold = await r.call(HoldRecordSchema, p.policy, "get_hold", [
    account,
    ...ruleArg(p.ruleId),
  ]);
  if (hold === null) return fail("HOLD_NOT_FOUND", "the policy has no hold on this rule");
  if (hold.rule_id !== p.ruleId || hold.token !== p.token || hold.merchant !== p.merchant)
    return fail("HOLD_MISMATCH", "hold record names another rule, token or merchant");
  if (hold.valid_until !== rule.valid_until || hold.valid_until !== target.valid_until)
    return fail("RULE_EXPIRY_MISMATCH", "rule and hold expire at different ledgers");
  if (hold.authorized <= 0n || hold.captured < 0n || hold.captured > hold.authorized)
    return fail("HOLD_MISMATCH", "hold amounts are inconsistent");
  if (hold.released) return fail("HOLD_RELEASED", "the merchant released this hold");
  if (hold.captured === hold.authorized) return fail("HOLD_CAPTURED", "fully captured");

  // 6. The reads agree on the ledger, and the hold outlives the margin.
  const ledger = Math.max(...r.ledgers);
  const oldest = Math.min(...r.ledgers);
  if (ledger - oldest > p.maxLedgerSpread)
    return fail("INCONSISTENT_READS", `reads span ledgers ${String(oldest)}..${String(ledger)}`);
  if (hold.valid_until < ledger)
    return fail("HOLD_EXPIRED", `expired at ledger ${String(hold.valid_until)}`);
  if (hold.valid_until <= ledger + p.minLedgersLeft)
    return fail(
      "HOLD_EXPIRES_TOO_SOON",
      `${String(hold.valid_until - ledger)} ledgers left, need more than ${String(p.minLedgersLeft)}`,
    );

  // 7. The balance covers every active hold, not just this one. Active as the policy
  // counts it: not released, not fully captured, not expired at `ledger`.
  let heldTotal = 0n;
  for (const h of holds)
    if (!h.released && h.captured < h.authorized && h.valid_until >= ledger)
      heldTotal += h.authorized - (h.captured > 0n ? h.captured : 0n);
  const funds = balance();
  if (funds < heldTotal)
    return fail(
      "BALANCE_BELOW_HELD",
      `balance ${String(funds)} is below the ${String(heldTotal)} held by all active holds`,
    );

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
      ledger,
      balance: funds,
      heldTotal,
    },
  };
}
