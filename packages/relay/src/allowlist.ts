/**
 * Fail-closed allowlist for the fee sponsor. Pure: no network, no clock.
 *
 * Input is a `HostFunction` plus its auth entries. The sponsor pays only for these
 * Arrha calls; anything not matched below is denied:
 *
 * | Action         | Call                                                                                 |
 * |----------------|--------------------------------------------------------------------------------------|
 * | `createWallet` | `factory.deploy(salt, [one passkey])`, no auth entries (the factory pins wasm and guard) |
 * | `addHold`      | `account.add_context_rule(CallContract(usdc), name, until, [Delegated(m)], {ArrhaPolicy: Hold{…}})` |
 * | `capture`      | `usdc.transfer(account, m, amount)` signed by `Delegated(m)` on one rule             |
 * | `execute`      | `account.execute(usdc, "transfer", [account, to, amount])`                            |
 * | `release`      | `policy.release(account, rule_id)` signed by the merchant                             |
 * | `removeRule`   | `account.remove_context_rule(rule_id)` for a closed hold's rule (never rule 0)        |
 *
 * Checks that need chain state (did the Arrha factory deploy this wallet, does the hold
 * exist and belong to this merchant, is the hold whose rule is removed closed) are returned
 * as `checks` for the pipeline to run. Every call that names a wallet (including capture and
 * release, whose hold record alone could come from any self-authorizing contract) carries the
 * `arrhaWallet` check, and hold records are read only from the pinned `cfg.policyId`.
 * A call that needs the signature of a contract other than the wallet (a `C…` merchant) is refused
 * unless `cfg.contractSigners` is on.
 * Any other way to deploy a wallet (`createContractV2`, e.g. the kit's shared deployer) is
 * refused: only the factory installs the guard before any other rule can exist.
 */
import { Address, StrKey, hash, xdr } from "@stellar/stellar-sdk";
import { z } from "zod";
import { MIN_AUTH_MARGIN_LEDGERS, type RelayConfig } from "./config.ts";
import { deny, type Denied } from "./errors.ts";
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
  hasExactKeys,
  isB64,
  sameXdr,
  scAddressToString,
} from "./xdr.ts";

/** The calls the sponsor pays for. */
export type Action = "createWallet" | "addHold" | "capture" | "execute" | "release" | "removeRule";

/** A fact about chain state the pipeline must confirm before paying. */
export type ChainCheck =
  /** The configured factory runs the `arrha-factory` wasm. */
  | { readonly kind: "factory" }
  /** The account runs the kit wasm and the (genuine) factory's `is_arrha_account(account)` is true. */
  | { readonly kind: "arrhaWallet"; readonly account: string }
  /** `policy.get_hold(account, ruleId)` exists, is in USDC, and its merchant is one of `merchants`. */
  | {
      readonly kind: "hold";
      readonly account: string;
      readonly ruleId: number;
      readonly merchants: readonly string[];
    }
  /**
   * `policy.get_hold(account, ruleId)` exists, is in USDC, and is closed: released, captured in
   * full or past `valid_until`. Each of those is final, so it still holds when the call runs.
   */
  | { readonly kind: "closedHold"; readonly account: string; readonly ruleId: number };

/** A host function and its auth entries, decoded from base64. */
export interface DecodedCall {
  readonly ok: true;
  readonly func: xdr.HostFunction;
  readonly auth: readonly xdr.SorobanAuthorizationEntry[];
}

/** An allowlisted call, with the chain checks still to run. */
export interface Allowed {
  readonly ok: true;
  readonly action: Action;
  /** The smart account the call is about (rate-limit key). */
  readonly account: string;
  readonly func: xdr.HostFunction;
  readonly auth: readonly xdr.SorobanAuthorizationEntry[];
  readonly checks: readonly ChainCheck[];
}

/** Outcome of {@link checkRelayCall}. */
export type Decision = Allowed | Denied;

/** At most: the wallet's entry, a signer's `__check_auth` entry, and slack for a second signer. */
export const MAX_AUTH_ENTRIES = 4;
const MAX_B64_CHARS = 64 * 1024;
const MAX_RULE_NAME = 64;
const b64 = z.string().min(4).max(MAX_B64_CHARS);

/** Request body: smart-account-kit's `RelayerClient.send` (`{func, auth}`) or `sendXdr` (`{xdr}`). */
export const RelayBodySchema = z.union([
  z.strictObject({ func: b64, auth: z.array(b64).max(MAX_AUTH_ENTRIES) }),
  z.strictObject({ xdr: b64 }),
]);

/**
 * Decode a relay request body. `{func, auth}` is preferred (what smart-account-kit
 * sends); `{xdr}` is a transaction envelope whose single `invokeHostFunction` is used.
 *
 * @example
 * ```ts
 * const call = decodeRelayBody(await req.json());
 * if (!call.ok) return call.reason; // e.g. "BODY_INVALID", "XDR_INVALID"
 * call.func.type;                    // "hostFunctionTypeInvokeContract"
 * ```
 */
export function decodeRelayBody(body: unknown): DecodedCall | Denied {
  const parsed = RelayBodySchema.safeParse(body);
  if (!parsed.success) return deny("BODY_INVALID");
  const data = parsed.data;
  try {
    if ("func" in data) {
      if (![data.func, ...data.auth].every(isB64)) return deny("XDR_INVALID");
      return {
        ok: true,
        func: xdr.HostFunction.fromXdr(data.func, "base64"),
        auth: data.auth.map((a) => xdr.SorobanAuthorizationEntry.fromXdr(a, "base64")),
      };
    }
    if (!isB64(data.xdr)) return deny("XDR_INVALID");
    const env = xdr.TransactionEnvelope.fromXdr(data.xdr, "base64");
    let tx: xdr.Transaction;
    if (env.type === "envelopeTypeTx") tx = env.v1.tx;
    else if (env.type === "envelopeTypeTxFeeBump") tx = env.feeBump.tx.innerTx.v1.tx;
    else return deny("ENVELOPE_UNSUPPORTED");
    const [op, ...rest] = tx.operations;
    if (op === undefined || rest.length > 0) return deny("OPERATION_COUNT");
    if (op.body.type !== "invokeHostFunction") return deny("OPERATION_NOT_INVOKE");
    const ihf = op.body.invokeHostFunctionOp;
    return { ok: true, func: ihf.hostFunction, auth: ihf.auth };
  } catch {
    return deny("XDR_INVALID");
  }
}

/** Live facts the pure check needs. */
export interface CheckContext {
  readonly latestLedger: number;
  /** The sponsor's G-address; it may never appear in an auth entry. */
  readonly sponsor: string;
}

interface EntryInfo {
  readonly entry: xdr.SorobanAuthorizationEntry;
  readonly address: string;
  readonly creds: xdr.SorobanAddressCredentials;
}

interface Match {
  readonly ok: true;
  readonly action: Action;
  readonly account: string;
  readonly checks: readonly ChainCheck[];
}

const match = (action: Action, account: string, checks: readonly ChainCheck[]): Match => ({
  ok: true,
  action,
  account,
  checks,
});

/** Generic auth rules: address credentials only, never the sponsor, bounded expiry. */
function checkAuthEntries(
  auth: readonly xdr.SorobanAuthorizationEntry[],
  cfg: RelayConfig,
  ctx: CheckContext,
): EntryInfo[] | Denied {
  if (auth.length > MAX_AUTH_ENTRIES) return deny("AUTH_TOO_MANY");
  const out: EntryInfo[] = [];
  for (const entry of auth) {
    const creds = addressCredentials(entry.credentials);
    if (!creds) return deny("AUTH_SOURCE_ACCOUNT");
    // Only accounts (G…) and contracts (C…) can sign; muxed, pool or balance addresses never should.
    const address = scAddressToString(creds.address);
    if (
      address === null ||
      !(StrKey.isValidEd25519PublicKey(address) || StrKey.isValidContract(address))
    ) {
      return deny("AUTH_ADDRESS_UNSUPPORTED");
    }
    if (address === ctx.sponsor) return deny("AUTH_FOR_SPONSOR");
    const exp = creds.signatureExpirationLedger;
    if (exp <= ctx.latestLedger) return deny("AUTH_EXPIRED");
    if (exp <= ctx.latestLedger + MIN_AUTH_MARGIN_LEDGERS) return deny("AUTH_EXPIRES_TOO_SOON");
    if (exp > ctx.latestLedger + cfg.maxAuthLedgers) return deny("AUTH_TOO_LONG");
    out.push({ entry, address, creds });
  }
  return out;
}

function rootContractFn(e: xdr.SorobanAuthorizationEntry): xdr.InvokeContractArgs | null {
  const f = e.rootInvocation.function;
  return f.type === "sorobanAuthorizedFunctionTypeContractFn" ? f.contractFn : null;
}

/** The entry authorizes exactly the top-level call. */
function rootIsCall(e: xdr.SorobanAuthorizationEntry, call: xdr.InvokeContractArgs): boolean {
  const fn = rootContractFn(e);
  return fn !== null && sameXdr(fn, call);
}

/** The entry is a signer authorizing `account.__check_auth(…)` (Delegated signers) and nothing else. */
function rootIsCheckAuthOn(e: xdr.SorobanAuthorizationEntry, account: string): boolean {
  const fn = rootContractFn(e);
  return (
    fn?.functionName.toString() === "__check_auth" &&
    scAddressToString(fn.contractAddress) === account &&
    e.rootInvocation.subInvocations.length === 0
  );
}

/** Every entry is either the call itself or a signer entry for one of `checkAuthAccounts`. */
function entriesOnlyFor(
  entries: readonly EntryInfo[],
  call: xdr.InvokeContractArgs,
  checkAuthAccounts: readonly string[],
): Denied | null {
  const ok = entries.every(
    ({ entry }) =>
      rootIsCall(entry, call) || checkAuthAccounts.some((a) => rootIsCheckAuthOn(entry, a)),
  );
  return ok ? null : deny("AUTH_NOT_FOR_CALL");
}

function accountEntry(
  entries: readonly EntryInfo[],
  account: string,
  call: xdr.InvokeContractArgs,
): EntryInfo | null {
  return entries.find((x) => x.address === account && rootIsCall(x.entry, call)) ?? null;
}

function delegatedOf(v: xdr.ScVal | undefined): string | null {
  const t = asEnumTuple(v);
  if (t?.[0] !== "Delegated" || t[1].length !== 1) return null;
  return asAddress(t[1][0]);
}

/** Install params `Hold{amount, merchant, token}` as a symbol map. */
function holdParams(v: xdr.ScVal): Map<string, xdr.ScVal> | null {
  const t = asEnumTuple(v);
  if (t?.[0] !== "Hold" || t[1].length !== 1) return null;
  return asSymbolMap(t[1][0]);
}

/** The policies map must be exactly `{cfg.policyId: Hold{…}}`; returns the params. */
function onlyArrhaHold(
  v: xdr.ScVal | undefined,
  cfg: RelayConfig,
): Map<string, xdr.ScVal> | Denied {
  const entries = asMapEntries(v);
  if (!entries) return deny("ARGS_INVALID");
  const [only, ...rest] = entries;
  if (only === undefined || rest.length > 0) return deny("POLICY_COUNT");
  if (asAddress(only.key) !== cfg.policyId) return deny("POLICY_NOT_ARRHA");
  return holdParams(only.val) ?? deny("POLICY_PARAMS");
}

const positive = (n: bigint | null): boolean => n !== null && n > 0n;

// ------------------------------------------------------------------ actions

/** Uncompressed P-256 public key: `0x04 || x || y`. */
export const PASSKEY_PUBLIC_KEY_BYTES = 65;
/** WebAuthn caps credential ids at 1023 bytes. */
export const MAX_CREDENTIAL_ID_BYTES = 1023;

/** The kit's WebAuthn key data: a 65-byte uncompressed P-256 key, then the credential id. */
function isPasskeyKeyData(b: Uint8Array | null): boolean {
  return (
    b?.[0] === 0x04 &&
    b.length > PASSKEY_PUBLIC_KEY_BYTES &&
    b.length <= PASSKEY_PUBLIC_KEY_BYTES + MAX_CREDENTIAL_ID_BYTES
  );
}

function checkCreateWallet(
  call: xdr.InvokeContractArgs,
  entries: readonly EntryInfo[],
  cfg: RelayConfig,
): Match | Denied {
  if (call.functionName.toString() !== "deploy") return deny("FUNCTION_NOT_SPONSORED");
  const [saltArg, signersArg, ...extra] = call.args;
  if (saltArg === undefined || signersArg === undefined || extra.length > 0)
    return deny("ARGS_INVALID");
  if (asBytes(saltArg)?.length !== 32) return deny("WALLET_SALT");
  const [signer, ...moreSigners] = asVec(signersArg) ?? [];
  if (signer === undefined || moreSigners.length > 0) return deny("WALLET_SIGNER");
  const passkey = asEnumTuple(signer);
  const [verifier, keyData, ...more] = passkey?.[1] ?? [];
  if (
    passkey?.[0] !== "External" ||
    more.length > 0 ||
    asAddress(verifier) !== cfg.webauthnVerifier ||
    !isPasskeyKeyData(asBytes(keyData))
  ) {
    return deny("WALLET_SIGNER");
  }
  // The factory needs no authorization; any entry would be the sponsor paying for something else.
  if (entries.length > 0) return deny("WALLET_AUTH_UNEXPECTED");
  return match("createWallet", factoryWalletAddress(cfg, saltArg, signersArg), [
    { kind: "factory" },
  ]);
}

/**
 * The address `factory.deploy(salt, signers)` gives a wallet: the factory deploys from its own
 * address with salt `sha256(xdr(salt) || xdr(signers))` (`arrha-factory` `derived_salt`), the
 * same as its read-only `account_address(salt, signers)`.
 *
 * @example
 * ```ts
 * factoryWalletAddress(config, xdr.ScVal.scvBytes(salt), signersVec); // "C…"
 * ```
 */
export function factoryWalletAddress(
  cfg: Pick<RelayConfig, "factoryId" | "networkPassphrase">,
  salt: xdr.ScVal,
  signers: xdr.ScVal,
): string {
  const derived = hash(Buffer.concat([salt.toXdr(), signers.toXdr()]));
  const preimage = xdr.ContractIdPreimage.contractIdPreimageFromAddress(
    new xdr.ContractIdPreimageFromAddress({
      address: Address.fromString(cfg.factoryId).toScAddress(),
      salt: derived,
    }),
  );
  return walletAddress(preimage, cfg.networkPassphrase);
}

/**
 * The `C…` address a `createContract` from this preimage will produce on this network.
 *
 * @example
 * ```ts
 * walletAddress(func.createContractV2.contractIdPreimage, Networks.TESTNET); // "C…"
 * ```
 */
export function walletAddress(preimage: xdr.ContractIdPreimage, passphrase: string): string {
  const id = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(Buffer.from(passphrase)),
      contractIdPreimage: preimage,
    }),
  );
  return StrKey.encodeContract(hash(Buffer.from(id.toXdr())));
}

function checkAddHold(
  account: string,
  args: readonly xdr.ScVal[],
  cfg: RelayConfig,
  ctx: CheckContext,
): Denied | null {
  const [ctxType, name, validUntil, signers, policies, ...extra] = args;
  if (policies === undefined || extra.length > 0) return deny("ARGS_INVALID");
  const t = asEnumTuple(ctxType);
  if (t?.[0] !== "CallContract" || t[1].length !== 1 || asAddress(t[1][0]) !== cfg.usdcSacId) {
    return deny("RULE_CONTEXT");
  }
  const n = asString(name);
  if (n === null || n.length > MAX_RULE_NAME) return deny("RULE_NAME");
  const until = asU32(validUntil);
  if (until === null) return deny("RULE_EXPIRY_MISSING");
  if (until <= ctx.latestLedger || until > ctx.latestLedger + cfg.maxHoldLedgers)
    return deny("RULE_EXPIRY_RANGE");
  const [signer, ...moreSigners] = asVec(signers) ?? [];
  const merchant = moreSigners.length === 0 ? delegatedOf(signer) : null;
  if (merchant === null || merchant === account) return deny("RULE_SIGNER");
  const hold = onlyArrhaHold(policies, cfg);
  if (!(hold instanceof Map)) return hold;
  if (!hasExactKeys(hold, ["amount", "merchant", "token"])) return deny("POLICY_PARAMS");
  if (!positive(asI128(hold.get("amount")))) return deny("AMOUNT_NOT_POSITIVE");
  if (asAddress(hold.get("merchant")) !== merchant) return deny("HOLD_MERCHANT_MISMATCH");
  if (asAddress(hold.get("token")) !== cfg.usdcSacId) return deny("HOLD_TOKEN");
  return null;
}

function checkExecute(
  account: string,
  args: readonly xdr.ScVal[],
  cfg: RelayConfig,
): Denied | null {
  const [target, fn, inner, ...extra] = args;
  if (inner === undefined || extra.length > 0) return deny("ARGS_INVALID");
  if (asAddress(target) !== cfg.usdcSacId || asSymbol(fn) !== "transfer")
    return deny("EXECUTE_TARGET");
  const [from, to, amount, ...more] = asVec(inner) ?? [];
  if (amount === undefined || more.length > 0) return deny("ARGS_INVALID");
  if (asAddress(from) !== account) return deny("TRANSFER_FROM");
  const recipient = asAddress(to);
  if (recipient === null || recipient === account) return deny("TRANSFER_RECIPIENT");
  if (!positive(asI128(amount))) return deny("AMOUNT_NOT_POSITIVE");
  return null;
}

/**
 * The rule id the kit gives the wallet's first (default) rule, which carries the passkey
 * and the guard. Removing it would drop the guard; the policy refuses it too.
 */
const DEFAULT_RULE_ID = 0;

/** The rule id of `remove_context_rule(rule_id)`, or why it is refused. */
function removeRuleId(args: readonly xdr.ScVal[]): number | Denied {
  const id = args.length === 1 ? asU32(args[0]) : null;
  if (id === null) return deny("ARGS_INVALID");
  return id === DEFAULT_RULE_ID ? deny("RULE_PROTECTED") : id;
}

function checkAccountCall(
  call: xdr.InvokeContractArgs,
  account: string,
  entries: readonly EntryInfo[],
  cfg: RelayConfig,
  ctx: CheckContext,
): Match | Denied {
  const args = call.args;
  let action: Action;
  let bad: Denied | null = null;
  const checks: ChainCheck[] = [{ kind: "arrhaWallet", account }];
  switch (call.functionName.toString()) {
    case "add_context_rule":
      action = "addHold";
      bad = checkAddHold(account, args, cfg, ctx);
      break;
    case "execute":
      action = "execute";
      bad = checkExecute(account, args, cfg);
      break;
    case "remove_context_rule": {
      action = "removeRule";
      // Only a closed hold's rule: the guard refuses the rest on chain anyway, but the
      // sponsor should not pay to find that out.
      const id = removeRuleId(args);
      if (typeof id === "number") checks.push({ kind: "closedHold", account, ruleId: id });
      else bad = id;
      break;
    }
    default:
      return deny("CONTRACT_UNKNOWN");
  }
  if (bad) return bad;
  if (!accountEntry(entries, account, call)) return deny("AUTH_ACCOUNT_MISSING");
  return entriesOnlyFor(entries, call, [account]) ?? match(action, account, checks);
}

/** Smart-account `AuthPayload {context_rule_ids: [id], signers: {Delegated(m): sig}}` → `[id, m]`. */
function delegatedRuleSignature(sig: xdr.ScVal): readonly [number, string] | null {
  const m = asSymbolMap(sig);
  if (!m || !hasExactKeys(m, ["context_rule_ids", "signers"])) return null;
  const [id, ...moreIds] = asVec(m.get("context_rule_ids")) ?? [];
  const [signer, ...moreSigners] = asMapEntries(m.get("signers")) ?? [];
  const ruleId = asU32(id);
  if (ruleId === null || moreIds.length > 0 || signer === undefined || moreSigners.length > 0)
    return null;
  const merchant = delegatedOf(signer.key);
  return merchant === null ? null : [ruleId, merchant];
}

function checkCapture(call: xdr.InvokeContractArgs, entries: readonly EntryInfo[]): Match | Denied {
  const [fromArg, toArg, amountArg, ...extra] = call.args;
  if (amountArg === undefined || extra.length > 0) return deny("ARGS_INVALID");
  const account = asContract(fromArg);
  if (account === null) return deny("TRANSFER_FROM");
  const merchant = asAddress(toArg);
  if (merchant === null || merchant === account) return deny("TRANSFER_RECIPIENT");
  if (!positive(asI128(amountArg))) return deny("AMOUNT_NOT_POSITIVE");
  const acct = accountEntry(entries, account, call);
  if (!acct) return deny("AUTH_ACCOUNT_MISSING");
  const rs = delegatedRuleSignature(acct.creds.signature);
  if (!rs) return deny("CAPTURE_SIGNATURE");
  const [ruleId, signer] = rs;
  if (signer !== merchant) return deny("CAPTURE_SIGNER_NOT_RECIPIENT");
  return (
    entriesOnlyFor(entries, call, [account]) ??
    match("capture", account, [
      // The policy lets any self-authorizing contract record holds, so a hold record alone does
      // not prove an Arrha wallet: the factory must vouch for the account first.
      { kind: "arrhaWallet", account },
      { kind: "hold", account, ruleId, merchants: [merchant] },
    ])
  );
}

function checkRelease(call: xdr.InvokeContractArgs, entries: readonly EntryInfo[]): Match | Denied {
  const [accountArg, ruleArg, ...extra] = call.args;
  const account = asContract(accountArg);
  const ruleId = asU32(ruleArg);
  if (account === null || ruleId === null || extra.length > 0) return deny("ARGS_INVALID");
  const signers = entries.filter((e) => rootIsCall(e.entry, call)).map((e) => e.address);
  if (signers.length === 0) return deny("RELEASE_AUTH_MISSING");
  return (
    entriesOnlyFor(entries, call, signers) ??
    match("release", account, [
      { kind: "arrhaWallet", account },
      { kind: "hold", account, ruleId, merchants: signers },
    ])
  );
}

function checkInvoke(
  call: xdr.InvokeContractArgs,
  entries: readonly EntryInfo[],
  cfg: RelayConfig,
  ctx: CheckContext,
): Match | Denied {
  const target = scAddressToString(call.contractAddress);
  if (target === null || !StrKey.isValidContract(target)) return deny("CONTRACT_UNKNOWN");
  const fn = call.functionName.toString();
  if (target === cfg.usdcSacId)
    return fn === "transfer" ? checkCapture(call, entries) : deny("FUNCTION_NOT_SPONSORED");
  if (target === cfg.factoryId) return checkCreateWallet(call, entries, cfg);
  if (target === cfg.policyId)
    return fn === "release" ? checkRelease(call, entries) : deny("FUNCTION_NOT_SPONSORED");
  // Any other contract can only be the wallet itself; the arrhaWallet chain check proves it is one.
  return checkAccountCall(call, target, entries, cfg, ctx);
}

/**
 * The call needs the signature of a contract other than the wallet: a `C…` merchant's capture or
 * release, or a contract added as a signer. Its `__check_auth` is unknown code run at our cost.
 */
function hasContractSigner(m: Match, entries: readonly EntryInfo[]): boolean {
  const merchants = m.checks.flatMap((c) => (c.kind === "hold" ? c.merchants : []));
  return [...merchants, ...entries.map((e) => e.address)].some(
    (a) => a !== m.account && StrKey.isValidContract(a),
  );
}

/**
 * Decide whether the sponsor may pay for `call`. Pure and fail-closed: anything not
 * explicitly allowlisted is denied with a stable reason.
 *
 * @example
 * ```ts
 * const call = decodeRelayBody(body);
 * if (!call.ok) return call;
 * const d = checkRelayCall(call, config, { latestLedger, sponsor: sponsor.publicKey() });
 * if (!d.ok) console.log(d.reason); // e.g. "WALLET_SIGNER", "POLICY_COUNT", "AUTH_TOO_LONG"
 * else d.checks;                    // chain checks to run before paying
 * ```
 */
export function checkRelayCall(
  call: Pick<DecodedCall, "func" | "auth">,
  cfg: RelayConfig,
  ctx: CheckContext,
): Decision {
  const entries = checkAuthEntries(call.auth, cfg, ctx);
  if (!Array.isArray(entries)) return entries;
  const { func } = call;
  let m: Match | Denied;
  switch (func.type) {
    case "hostFunctionTypeCreateContractV2":
      // Kit shared-deployer (or any direct) deployments: such wallets could add the guard late.
      return deny("WALLET_NOT_FROM_FACTORY");
    case "hostFunctionTypeInvokeContract":
      m = checkInvoke(func.invokeContract, entries, cfg, ctx);
      break;
    case "hostFunctionTypeCreateContract":
    case "hostFunctionTypeUploadContractWasm":
      return deny("HOST_FUNCTION_NOT_SPONSORED");
  }
  if (!m.ok) return m;
  if (!cfg.contractSigners && hasContractSigner(m, entries))
    return deny("CONTRACT_SIGNER_NOT_SPONSORED");
  return { ...m, func, auth: call.auth };
}
