/** Chain-state fixtures and a scriptable fake {@link ChainReader}. */
import { Address, Keypair, StrKey, xdr } from "@stellar/stellar-sdk";
import { randomBytes } from "node:crypto";
import { FACTORY_WASM_HASH, KIT_ACCOUNT_WASM_HASH } from "../src/constants.ts";
import type { ChainReader } from "../src/reader.ts";
import { addr, delegated, fromB64, i128, struct, toB64, u32, variant } from "../src/scval.ts";

export const contract = (): string => StrKey.encodeContract(randomBytes(32));
export const gAddress = (): string => Keypair.random().publicKey();

export const LATEST = 1_000_000;
export const UNTIL = LATEST + 500;

/** A context rule as the account stores it. */
export interface RuleState {
  id: number;
  /** Default "rule". */
  name?: string;
  type: xdr.ScVal;
  signers: xdr.ScVal[];
  policies: string[];
  validUntil: number | null;
}

/** A hold record as the policy stores it. */
export interface HoldState {
  ruleId: number;
  token: string;
  merchant: string;
  authorized: bigint;
  captured: bigint;
  validUntil: number;
  released: boolean;
}

/** Everything the fake chain knows. Tests mutate a fresh copy. */
export interface World {
  account: string;
  factory: string;
  /** Accounts the factory vouches for. */
  vouched: Set<string>;
  /** Wasm the factory contract runs (null: not a wasm contract). */
  factoryWasm: string | null;
  /** What `factory.config` returns. */
  factoryConfig: { wasm: string; policy: string; token: string };
  policy: string;
  token: string;
  merchant: string;
  ruleId: number;
  latest: number;
  wasm: string | null;
  rules: Map<number, RuleState>;
  guardedToken: string | null;
  hold: HoldState | null;
  /** The account's balance of `token`. */
  balance: bigint;
  /** Other hold records of the account (closed or for other merchants). */
  otherHolds: HoldState[];
  /** Ledger each read reports, by function name; defaults to `latest`. */
  readLedger: Map<string, number>;
  /** Called before every read; throw to simulate an RPC failure. */
  fault?: (fn: string) => void;
}

/** A valid Arrha wallet with one active 200-unit hold on rule 1. */
export function world(): World {
  const account = contract();
  const policy = contract();
  const token = contract();
  const merchant = gAddress();
  const payer = gAddress();
  const factory = contract();
  return {
    account,
    factory,
    vouched: new Set([account]),
    factoryWasm: FACTORY_WASM_HASH,
    factoryConfig: { wasm: KIT_ACCOUNT_WASM_HASH, policy, token },
    balance: 1_000n,
    otherHolds: [],
    readLedger: new Map(),
    policy,
    token,
    merchant,
    ruleId: 1,
    latest: LATEST,
    wasm: KIT_ACCOUNT_WASM_HASH,
    rules: new Map([
      [
        0,
        {
          id: 0,
          type: variant("Default"),
          signers: [delegated(payer)],
          policies: [policy],
          validUntil: null,
        },
      ],
      [
        1,
        {
          id: 1,
          type: variant("CallContract", addr(token)),
          signers: [delegated(merchant)],
          policies: [policy],
          validUntil: UNTIL,
        },
      ],
    ]),
    guardedToken: token,
    hold: {
      ruleId: 1,
      token,
      merchant,
      authorized: 200n,
      captured: 60n,
      validUntil: UNTIL,
      released: false,
    },
  };
}

const ids = (n: number, from: number): xdr.ScVal =>
  xdr.ScVal.scvVec(Array.from({ length: n }, (_, i) => u32(from + i)));

/** `ContextRule` as the OZ account returns it. */
export function ruleVal(r: RuleState): xdr.ScVal {
  return struct({
    id: u32(r.id),
    context_type: r.type,
    name: xdr.ScVal.scvString(r.name ?? "rule"),
    signers: xdr.ScVal.scvVec(r.signers),
    signer_ids: ids(r.signers.length, 10),
    policies: xdr.ScVal.scvVec(r.policies.map(addr)),
    policy_ids: ids(r.policies.length, 20),
    valid_until: r.validUntil === null ? xdr.ScVal.scvVoid() : u32(r.validUntil),
  });
}

/** `Hold` as the policy returns it. */
export function holdVal(h: HoldState): xdr.ScVal {
  return struct({
    rule_id: u32(h.ruleId),
    token: addr(h.token),
    merchant: addr(h.merchant),
    authorized: i128(h.authorized),
    captured: i128(h.captured),
    valid_until: u32(h.validUntil),
    released: xdr.ScVal.scvBool(h.released),
  });
}

/** The hold records the policy stores: the main one (if any) and the others. */
export const allHolds = (w: World): HoldState[] => [...(w.hold ? [w.hold] : []), ...w.otherHolds];

/** Adds a well-formed hold rule and its record for `merchant`; returns the rule id. */
export function addHold(w: World, merchant: string, closed = false): number {
  const id = Math.max(...w.rules.keys()) + 1;
  w.rules.set(id, {
    id,
    type: variant("CallContract", addr(w.token)),
    signers: [delegated(merchant)],
    policies: [w.policy],
    validUntil: UNTIL,
  });
  w.otherHolds.push({
    ruleId: id,
    token: w.token,
    merchant,
    authorized: 10n,
    captured: closed ? 10n : 0n,
    validUntil: UNTIL,
    released: false,
  });
  return id;
}

/**
 * A {@link ChainReader} answering from `w`, with the account's real error (attributed
 * to the account, as in a host diagnostic log) for a missing rule.
 */
export function fakeReader(w: World): ChainReader & { calls: string[] } {
  const calls: string[] = [];
  const at = <T>(fn: string, value: T) =>
    Promise.resolve({ value, ledger: w.readLedger.get(fn) ?? w.latest });
  return {
    calls,
    latestLedger() {
      w.fault?.("latestLedger");
      return Promise.resolve(w.readLedger.get("latestLedger") ?? w.latest);
    },
    contractWasmHash(id) {
      w.fault?.("contractWasmHash");
      const code = id === w.account ? w.wasm : id === w.factory ? w.factoryWasm : null;
      return at("contractWasmHash", code);
    },
    call(id, fn, args) {
      calls.push(fn);
      w.fault?.(fn);
      const a = args.map(fromB64);
      const first = a[0];
      const arg0 = first?.type === "scvAddress" ? Address.fromScVal(first).toString() : null;
      if (id === w.account && fn === "get_context_rule") {
        const rule = w.rules.get(first?.type === "scvU32" ? first.u32 : -1);
        if (!rule)
          return Promise.reject(
            new Error(
              `HostError: Error(Contract, #3000)\n0: [Diagnostic Event] contract:${w.account}, topics:[error, Error(Contract, #3000)]`,
            ),
          );
        return at(fn, toB64(ruleVal(rule)));
      }
      if (id === w.account && fn === "get_context_rules_count")
        return at(fn, toB64(u32(w.rules.size)));
      if (id === w.factory && fn === "is_arrha_account")
        return at(fn, toB64(xdr.ScVal.scvBool(arg0 !== null && w.vouched.has(arg0))));
      if (id === w.factory && fn === "config")
        return at(
          fn,
          toB64(
            struct({
              account_wasm_hash: xdr.ScVal.scvBytes(Buffer.from(w.factoryConfig.wasm, "hex")),
              policy: addr(w.factoryConfig.policy),
              token: addr(w.factoryConfig.token),
            }),
          ),
        );
      if (id === w.policy && fn === "guarded_token")
        return at(fn, toB64(w.guardedToken === null ? xdr.ScVal.scvVoid() : addr(w.guardedToken)));
      if (id === w.policy && fn === "get_hold")
        return at(fn, toB64(w.hold === null ? xdr.ScVal.scvVoid() : holdVal(w.hold)));
      if (id === w.policy && fn === "get_holds")
        return at(fn, toB64(xdr.ScVal.scvVec(allHolds(w).map(holdVal))));
      if (id === w.token && fn === "balance")
        return at(fn, toB64(arg0 === w.account ? i128(w.balance) : i128(0n)));
      return Promise.reject(new Error(`HostError: Error(WasmVm, MissingValue) ${fn}`));
    },
  };
}

/** The verifyHold parameters matching `w`. */
export const paramsOf = (w: World) => ({
  account: w.account,
  factory: w.factory,
  ruleId: w.ruleId,
  merchant: w.merchant,
  token: w.token,
  policy: w.policy,
});
