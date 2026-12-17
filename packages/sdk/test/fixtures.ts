/** Chain-state fixtures and a scriptable fake {@link ChainReader}. */
import { Keypair, StrKey, xdr } from "@stellar/stellar-sdk";
import { randomBytes } from "node:crypto";
import { KIT_ACCOUNT_WASM_HASH } from "../src/constants.ts";
import type { ChainReader } from "../src/reader.ts";
import { addr, delegated, fromB64, i128, struct, toB64, u32, variant } from "../src/scval.ts";

export const contract = (): string => StrKey.encodeContract(randomBytes(32));
export const gAddress = (): string => Keypair.random().publicKey();

export const LATEST = 1_000_000;
export const UNTIL = LATEST + 500;

/** A context rule as the account stores it. */
export interface RuleState {
  id: number;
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
  policy: string;
  token: string;
  merchant: string;
  ruleId: number;
  latest: number;
  wasm: string | null;
  rules: Map<number, RuleState>;
  guardedToken: string | null;
  hold: HoldState | null;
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
  return {
    account,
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
    name: xdr.ScVal.scvString("rule"),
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

/** A {@link ChainReader} answering from `w`, with the account's real error for a missing rule. */
export function fakeReader(w: World): ChainReader & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    latestLedger() {
      w.fault?.("latestLedger");
      return Promise.resolve(w.latest);
    },
    contractWasmHash(id) {
      w.fault?.("contractWasmHash");
      return Promise.resolve(id === w.account ? w.wasm : null);
    },
    call(id, fn, args) {
      calls.push(fn);
      w.fault?.(fn);
      const a = args.map(fromB64);
      if (id === w.account && fn === "get_context_rule") {
        const first = a[0];
        const rule = w.rules.get(first?.type === "scvU32" ? first.u32 : -1);
        if (!rule) return Promise.reject(new Error("HostError: Error(Contract, #3000)"));
        return Promise.resolve(toB64(ruleVal(rule)));
      }
      if (id === w.policy && fn === "guarded_token")
        return Promise.resolve(
          toB64(w.guardedToken === null ? xdr.ScVal.scvVoid() : addr(w.guardedToken)),
        );
      if (id === w.policy && fn === "get_hold")
        return Promise.resolve(toB64(w.hold === null ? xdr.ScVal.scvVoid() : holdVal(w.hold)));
      return Promise.reject(new Error(`HostError: Error(WasmVm, MissingValue) ${fn}`));
    },
  };
}

/** The verifyHold parameters matching `w`. */
export const paramsOf = (w: World) => ({
  account: w.account,
  ruleId: w.ruleId,
  merchant: w.merchant,
  token: w.token,
  policy: w.policy,
});
