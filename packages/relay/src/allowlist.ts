/**
 * Fail-closed allowlist for the fee sponsor. Pure: no network, no clock.
 *
 * Input is a HostFunction plus its auth entries (base64). The sponsor pays only
 * for these Arrha calls; everything else is denied:
 *   createWallet      createContractV2(kit account wasm, [one passkey signer], {policy: Guard{usdc}})
 *   addHold           account.add_context_rule(CallContract(usdc), name, until, [Delegated(m)], {policy: Hold{…}})
 *   capture           usdc.transfer(account, merchant, amount) signed by Delegated(merchant) on one rule
 *   execute           account.execute(usdc, "transfer", [account, to, amount])
 *   release           policy.release(account, rule_id)
 *   removeRule        account.remove_context_rule(rule_id)
 *
 * Checks that need chain state (is this an Arrha wallet, does the hold exist and
 * belong to this merchant) are returned as `checks` for the pipeline to run.
 */
import { StrKey, hash, xdr } from "@stellar/stellar-sdk";
import { z } from "zod";
import type { RelayConfig } from "./config.ts";
import {
  addressCredentials,
  asAddress,
  asBytes,
  asContract,
  asEnumTuple,
  asI128,
  asMapEntries,
  asString,
  asSymbol,
  asSymbolMap,
  asU32,
  asVec,
  hex,
  isB64,
  hasExactKeys,
  sameXdr,
  scAddressToString,
} from "./xdr.ts";

export type DenyCode =
  | "INVALID_PARAMS"
  | "INVALID_XDR"
  | "UNAUTHORIZED"
  | "INVALID_AUTH"
  | "FEE_LIMIT_EXCEEDED"
  | "RATE_LIMITED"
  | "SIMULATION_FAILED"
  | "ONCHAIN_FAILED"
  | "UNAVAILABLE";

export type Action = "createWallet" | "addHold" | "capture" | "execute" | "release" | "removeRule";

export type ChainCheck =
  /** Account runs the kit wasm and is guarded by the Arrha policy for USDC. */
  | { kind: "arrhaWallet"; account: string }
  /** policy.get_hold(account, ruleId) exists, is for USDC, and its merchant is one of `merchants`. */
  | { kind: "hold"; account: string; ruleId: number; merchants: string[] };

export interface Allowed {
  ok: true;
  action: Action;
  /** The smart account the call is about (rate-limit key). */
  account: string;
  func: xdr.HostFunction;
  auth: xdr.SorobanAuthorizationEntry[];
  checks: ChainCheck[];
}
export interface Denied {
  ok: false;
  code: DenyCode;
  reason: string;
}
export type Decision = Allowed | Denied;

export const deny = (code: DenyCode, reason: string): Denied => ({ ok: false, code, reason });

export const MAX_AUTH_ENTRIES = 4;
const MAX_B64 = 64 * 1024;
const b64 = z.string().min(4).max(MAX_B64);

export const RelayBodySchema = z.union([
  z.object({ func: b64, auth: z.array(b64).max(MAX_AUTH_ENTRIES) }).strict(),
  z.object({ xdr: b64 }).strict(),
]);
export type RelayBody = z.infer<typeof RelayBodySchema>;

export interface Decoded {
  func: xdr.HostFunction;
  auth: xdr.SorobanAuthorizationEntry[];
}

/** Decode `{func, auth}` (preferred, what smart-account-kit sends) or `{xdr}` (a transaction envelope). */
export function decodeRelayBody(body: unknown): Decoded | Denied {
  const parsed = RelayBodySchema.safeParse(body);
  if (!parsed.success) return deny("INVALID_PARAMS", "expected {func, auth[]} or {xdr} as base64");
  try {
    if ("func" in parsed.data) {
      const all = [parsed.data.func, ...parsed.data.auth];
      if (!all.every(isB64)) return deny("INVALID_XDR", "not base64");
      return {
        func: xdr.HostFunction.fromXdr(parsed.data.func, "base64"),
        auth: parsed.data.auth.map((a) => xdr.SorobanAuthorizationEntry.fromXdr(a, "base64")),
      };
    }
    if (!isB64(parsed.data.xdr)) return deny("INVALID_XDR", "not base64");
    const env = xdr.TransactionEnvelope.fromXdr(parsed.data.xdr, "base64");
    let tx: xdr.Transaction;
    if (env.type === "envelopeTypeTx") tx = env.v1.tx;
    else if (env.type === "envelopeTypeTxFeeBump") tx = env.feeBump.tx.innerTx.v1.tx;
    else return deny("INVALID_XDR", "unsupported envelope type");
    const ops = tx.operations;
    if (ops.length !== 1) return deny("UNAUTHORIZED", "exactly one operation is allowed");
    const body0 = ops[0]!.body;
    if (body0.type !== "invokeHostFunction") return deny("UNAUTHORIZED", "only invokeHostFunction is allowed");
    const ihf = body0.invokeHostFunctionOp;
    return { func: ihf.hostFunction, auth: ihf.auth };
  } catch {
    return deny("INVALID_XDR", "could not decode XDR");
  }
}

export interface CheckContext {
  latestLedger: number;
  sponsor: string;
}

interface EntryInfo {
  entry: xdr.SorobanAuthorizationEntry;
  address: string;
  creds: xdr.SorobanAddressCredentials;
}

/** Generic auth rules: address credentials only, never the sponsor, bounded expiry. */
function checkAuthEntries(
  auth: xdr.SorobanAuthorizationEntry[],
  cfg: RelayConfig,
  ctx: CheckContext,
): EntryInfo[] | Denied {
  if (auth.length > MAX_AUTH_ENTRIES) return deny("UNAUTHORIZED", "too many auth entries");
  const out: EntryInfo[] = [];
  for (const entry of auth) {
    const creds = addressCredentials(entry.credentials);
    if (!creds) return deny("UNAUTHORIZED", "only address credentials are sponsored (no source-account auth)");
    const address = scAddressToString(creds.address);
    if (!address) return deny("UNAUTHORIZED", "unsupported auth address");
    if (address === ctx.sponsor) return deny("UNAUTHORIZED", "auth entry for the sponsor account");
    const exp = creds.signatureExpirationLedger;
    if (exp <= ctx.latestLedger) return deny("INVALID_AUTH", "auth entry signature has expired");
    if (exp > ctx.latestLedger + cfg.maxAuthLedgers) {
      return deny("INVALID_AUTH", `auth entry valid for more than ${cfg.maxAuthLedgers} ledgers`);
    }
    out.push({ entry, address, creds });
  }
  return out;
}

function rootContractFn(e: xdr.SorobanAuthorizationEntry): xdr.InvokeContractArgs | null {
  const f = e.rootInvocation.function;
  return f.type === "sorobanAuthorizedFunctionTypeContractFn" ? f.contractFn : null;
}

/** Entry authorizes exactly the top-level call. */
function rootIsCall(e: xdr.SorobanAuthorizationEntry, call: xdr.InvokeContractArgs): boolean {
  const fn = rootContractFn(e);
  return fn !== null && sameXdr(fn, call);
}

/** Entry is a signer's authorization of `account.__check_auth(...)` (Delegated signers). */
function rootIsCheckAuthOn(e: xdr.SorobanAuthorizationEntry, account: string): boolean {
  const fn = rootContractFn(e);
  return (
    fn !== null &&
    fn.functionName.toString() === "__check_auth" &&
    scAddressToString(fn.contractAddress) === account &&
    e.rootInvocation.subInvocations.length === 0
  );
}

/** Every entry must be either the call itself or a signer entry for `account.__check_auth`. */
function entriesMatchCall(
  entries: EntryInfo[],
  call: xdr.InvokeContractArgs,
  account: string,
): Denied | null {
  for (const { entry } of entries) {
    if (!rootIsCall(entry, call) && !rootIsCheckAuthOn(entry, account)) {
      return deny("UNAUTHORIZED", "auth entry does not authorize this call");
    }
  }
  return null;
}

function requireAccountEntry(entries: EntryInfo[], account: string, call: xdr.InvokeContractArgs): EntryInfo | Denied {
  const e = entries.find((x) => x.address === account && rootIsCall(x.entry, call));
  return e ?? deny("UNAUTHORIZED", "missing the smart account's auth entry");
}

const delegatedOf = (v: xdr.ScVal | undefined): string | null => {
  const t = asEnumTuple(v);
  if (!t || t[0] !== "Delegated" || t[1].length !== 1) return null;
  return asAddress(t[1][0]);
};

/** Install params `Hold{amount, merchant, token}` / `Guard{token}`. */
function installParams(v: xdr.ScVal | undefined): ["Hold" | "Guard", Map<string, xdr.ScVal>] | null {
  const t = asEnumTuple(v);
  if (!t || (t[0] !== "Hold" && t[0] !== "Guard") || t[1].length !== 1) return null;
  const m = asSymbolMap(t[1][0]);
  return m ? [t[0], m] : null;
}

/** Policies map must be exactly `{cfg.policyId: <variant>{...}}`. */
function onlyArrhaPolicy(v: xdr.ScVal | undefined, cfg: RelayConfig, want: "Hold" | "Guard") {
  const entries = asMapEntries(v);
  if (!entries) return deny("UNAUTHORIZED", "policies must be a map");
  if (entries.length !== 1) return deny("UNAUTHORIZED", "exactly one policy (the Arrha policy) is allowed");
  const [e] = entries;
  if (asAddress(e!.key) !== cfg.policyId) return deny("UNAUTHORIZED", "policy is not the Arrha policy");
  const p = installParams(e!.val);
  if (!p || p[0] !== want) return deny("UNAUTHORIZED", `policy params must be ${want}`);
  return p[1];
}

// ------------------------------------------------------------------ actions

function checkCreateWallet(
  func: xdr.HostFunctionCreateContractV2,
  entries: EntryInfo[],
  cfg: RelayConfig,
): Decision {
  const args = func.createContractV2;
  const preimage = args.contractIdPreimage;
  if (preimage.type !== "contractIdPreimageFromAddress") {
    return deny("UNAUTHORIZED", "wallet must be deployed from an address");
  }
  if (scAddressToString(preimage.fromAddress.address) !== cfg.deployer) return deny("UNAUTHORIZED", "unexpected deployer");
  const exe = args.executable;
  if (exe.type !== "contractExecutableWasm") return deny("UNAUTHORIZED", "not a wasm contract");
  if (hex(exe.wasmHash) !== cfg.accountWasmHash) return deny("UNAUTHORIZED", "wrong account wasm hash");

  const ctor = args.constructorArgs;
  if (ctor.length !== 2) return deny("UNAUTHORIZED", "unexpected constructor arguments");
  const signers = asVec(ctor[0]);
  if (!signers || signers.length !== 1) return deny("UNAUTHORIZED", "wallet must have exactly one passkey signer");
  const signer = asEnumTuple(signers[0]);
  if (
    !signer ||
    signer[0] !== "External" ||
    signer[1].length !== 2 ||
    asAddress(signer[1][0]) !== cfg.webauthnVerifier ||
    !asBytes(signer[1][1])
  ) {
    return deny("UNAUTHORIZED", "signer must be a passkey on the WebAuthn verifier");
  }
  const guard = onlyArrhaPolicy(ctor[1], cfg, "Guard");
  if (!(guard instanceof Map)) return guard;
  if (!hasExactKeys(guard, ["token"]) || asAddress(guard.get("token")) !== cfg.usdcSacId) {
    return deny("UNAUTHORIZED", "guard must protect the configured USDC");
  }

  if (entries.length !== 1 || entries[0]!.address !== cfg.deployer) {
    return deny("UNAUTHORIZED", "wallet creation needs exactly the deployer's auth entry");
  }
  const root = entries[0]!.entry.rootInvocation;
  const rf = root.function;
  if (
    rf.type !== "sorobanAuthorizedFunctionTypeCreateContractV2HostFn" ||
    !sameXdr(rf.createContractV2HostFn, args) ||
    root.subInvocations.length !== 0
  ) {
    return deny("UNAUTHORIZED", "deployer auth entry does not match the deployment");
  }
  return {
    ok: true,
    action: "createWallet",
    account: walletAddress(preimage, cfg.networkPassphrase),
    func,
    auth: entries.map((e) => e.entry),
    checks: [],
  };
}

/** The C-address a createContract will produce. */
export function walletAddress(preimage: xdr.ContractIdPreimage, passphrase: string): string {
  const id = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({ networkId: hash(Buffer.from(passphrase)), contractIdPreimage: preimage }),
  );
  return StrKey.encodeContract(hash(Buffer.from(id.toXdr())));
}

function checkAccountCall(
  call: xdr.InvokeContractArgs,
  account: string,
  fn: string,
  args: xdr.ScVal[],
  entries: EntryInfo[],
  cfg: RelayConfig,
  ctx: CheckContext,
): Decision {
  let action: Action;
  if (fn === "add_context_rule") {
    action = "addHold";
    if (args.length !== 5) return deny("UNAUTHORIZED", "add_context_rule: wrong arity");
    const [ctxType, name, validUntil, signers, policies] = args;
    const t = asEnumTuple(ctxType);
    if (!t || t[0] !== "CallContract" || t[1].length !== 1 || asAddress(t[1][0]) !== cfg.usdcSacId) {
      return deny("UNAUTHORIZED", "hold rule must be CallContract(USDC)");
    }
    const n = asString(name);
    if (n === null || n.length > 64) return deny("UNAUTHORIZED", "rule name must be a short string");
    const until = asU32(validUntil);
    if (until === null) return deny("UNAUTHORIZED", "hold rule must expire");
    if (until <= ctx.latestLedger || until > ctx.latestLedger + cfg.maxHoldLedgers) {
      return deny("UNAUTHORIZED", "hold expiry out of range");
    }
    const s = asVec(signers);
    const merchant = s && s.length === 1 ? delegatedOf(s[0]) : null;
    if (!merchant) return deny("UNAUTHORIZED", "hold rule must have exactly one Delegated merchant signer");
    if (merchant === account) return deny("UNAUTHORIZED", "merchant cannot be the wallet itself");
    const hold = onlyArrhaPolicy(policies, cfg, "Hold");
    if (!(hold instanceof Map)) return hold;
    if (!hasExactKeys(hold, ["amount", "merchant", "token"])) return deny("UNAUTHORIZED", "malformed Hold params");
    const amount = asI128(hold.get("amount"));
    if (amount === null || amount <= 0n) return deny("UNAUTHORIZED", "hold amount must be positive");
    if (asAddress(hold.get("merchant")) !== merchant) return deny("UNAUTHORIZED", "Hold merchant must be the rule signer");
    if (asAddress(hold.get("token")) !== cfg.usdcSacId) return deny("UNAUTHORIZED", "Hold token must be USDC");
  } else if (fn === "execute") {
    action = "execute";
    if (args.length !== 3) return deny("UNAUTHORIZED", "execute: wrong arity");
    if (asAddress(args[0]) !== cfg.usdcSacId) return deny("UNAUTHORIZED", "execute target must be USDC");
    if (asSymbol(args[1]) !== "transfer") return deny("UNAUTHORIZED", "execute function must be transfer");
    const inner = asVec(args[2]);
    if (!inner || inner.length !== 3) return deny("UNAUTHORIZED", "transfer: wrong arity");
    if (asAddress(inner[0]) !== account) return deny("UNAUTHORIZED", "transfer must be from the wallet");
    const to = asAddress(inner[1]);
    if (!to || to === account) return deny("UNAUTHORIZED", "invalid recipient");
    const amount = asI128(inner[2]);
    if (amount === null || amount <= 0n) return deny("UNAUTHORIZED", "amount must be positive");
  } else if (fn === "remove_context_rule") {
    action = "removeRule";
    if (args.length !== 1 || asU32(args[0]) === null) return deny("UNAUTHORIZED", "remove_context_rule(u32)");
  } else {
    return deny("UNAUTHORIZED", `function ${fn} is not sponsored`);
  }
  const acct = requireAccountEntry(entries, account, call);
  if ("ok" in acct) return acct;
  const bad = entriesMatchCall(entries, call, account);
  if (bad) return bad;
  return { ok: true, action, account, func: undefined as never, auth: [], checks: [{ kind: "arrhaWallet", account }] };
}

/** AuthPayload {context_rule_ids: [id], signers: {Delegated(m): bytes}} → [id, m]. */
function delegatedRuleSignature(sig: xdr.ScVal): [number, string] | null {
  const m = asSymbolMap(sig);
  if (!m || !hasExactKeys(m, ["context_rule_ids", "signers"])) return null;
  const ids = asVec(m.get("context_rule_ids"));
  if (!ids || ids.length !== 1) return null;
  const id = asU32(ids[0]);
  const signers = asMapEntries(m.get("signers"));
  if (id === null || !signers || signers.length !== 1) return null;
  const signer = delegatedOf(signers[0]!.key);
  return signer ? [id, signer] : null;
}

function checkCapture(
  call: xdr.InvokeContractArgs,
  args: xdr.ScVal[],
  entries: EntryInfo[],
): Decision {
  if (args.length !== 3) return deny("UNAUTHORIZED", "transfer: wrong arity");
  const account = asContract(args[0]);
  if (!account) return deny("UNAUTHORIZED", "capture must be from a smart account");
  const merchant = asAddress(args[1]);
  if (!merchant || merchant === account) return deny("UNAUTHORIZED", "invalid capture recipient");
  const amount = asI128(args[2]);
  if (amount === null || amount <= 0n) return deny("UNAUTHORIZED", "amount must be positive");
  const acct = requireAccountEntry(entries, account, call);
  if ("ok" in acct) return acct;
  const rs = delegatedRuleSignature(acct.creds.signature);
  if (!rs) return deny("UNAUTHORIZED", "capture must be signed by one Delegated signer on one hold rule");
  const [ruleId, signer] = rs;
  if (signer !== merchant) return deny("UNAUTHORIZED", "capture signer must be the recipient merchant");
  const bad = entriesMatchCall(entries, call, account);
  if (bad) return bad;
  return {
    ok: true,
    action: "capture",
    account,
    func: undefined as never,
    auth: [],
    checks: [{ kind: "hold", account, ruleId, merchants: [merchant] }],
  };
}

function checkRelease(
  call: xdr.InvokeContractArgs,
  args: xdr.ScVal[],
  entries: EntryInfo[],
): Decision {
  if (args.length !== 2) return deny("UNAUTHORIZED", "release: wrong arity");
  const account = asContract(args[0]);
  const ruleId = asU32(args[1]);
  if (!account || ruleId === null) return deny("UNAUTHORIZED", "release(account, rule_id)");
  const signers = entries.filter((e) => rootIsCall(e.entry, call)).map((e) => e.address);
  if (signers.length === 0) return deny("UNAUTHORIZED", "release needs the merchant's auth entry");
  for (const e of entries) {
    if (!rootIsCall(e.entry, call) && !signers.some((s) => rootIsCheckAuthOn(e.entry, s))) {
      return deny("UNAUTHORIZED", "auth entry does not authorize this call");
    }
  }
  return {
    ok: true,
    action: "release",
    account,
    func: undefined as never,
    auth: [],
    checks: [{ kind: "hold", account, ruleId, merchants: signers }],
  };
}

/** Decide whether the sponsor may pay for `func` with `auth`. */
export function checkRelayCall(
  func: xdr.HostFunction,
  auth: xdr.SorobanAuthorizationEntry[],
  cfg: RelayConfig,
  ctx: CheckContext,
): Decision {
  const entries = checkAuthEntries(auth, cfg, ctx);
  if (!Array.isArray(entries)) return entries;

  if (func.type === "hostFunctionTypeCreateContractV2") return checkCreateWallet(func, entries, cfg);
  if (func.type !== "hostFunctionTypeInvokeContract") return deny("UNAUTHORIZED", `${func.type} is not sponsored`);

  const call = func.invokeContract;
  const target = scAddressToString(call.contractAddress);
  const fn = call.functionName.toString();
  const args = call.args;
  if (!target || !StrKey.isValidContract(target)) return deny("UNAUTHORIZED", "unknown contract");

  let d: Decision;
  if (target === cfg.usdcSacId) {
    d = fn === "transfer" ? checkCapture(call, args, entries) : deny("UNAUTHORIZED", `USDC.${fn} is not sponsored`);
  } else if (target === cfg.policyId) {
    d = fn === "release" ? checkRelease(call, args, entries) : deny("UNAUTHORIZED", `policy.${fn} is not sponsored`);
  } else if (fn === "add_context_rule" || fn === "execute" || fn === "remove_context_rule") {
    // Target must be the wallet itself; the arrhaWallet chain check proves it is one.
    d = checkAccountCall(call, target, fn, args, entries, cfg, ctx);
  } else {
    d = deny("UNAUTHORIZED", "unknown contract or function");
  }
  return d.ok ? { ...d, func, auth } : d;
}

