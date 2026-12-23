/**
 * Authorization for a smart account through one context rule with a `Delegated`
 * (G-address) signer: the shape the kit account's `__check_auth` expects. Passkey
 * (`External`) signing is done by smart-account-kit in the wallet, not here.
 */
import {
  Address,
  authorizeEntry,
  authorizeInvocation,
  buildAuthorizationEntryPreimage,
  hash,
  xdr,
  type Keypair,
  type SigningCallback,
} from "@stellar/stellar-sdk";
import { z } from "zod";
import type { Invocation } from "./builders.ts";
import { ArrhaSdkError } from "./errors.ts";
import { refuseMainnet } from "./network.ts";
import { addr, delegated, map, sym, u32 } from "./scval.ts";
import { ContractSchema, U32Schema } from "./schemas.ts";

/**
 * Address credentials of an auth entry, for V1 (`ADDRESS`) and Protocol 30 V2
 * (`ADDRESS_V2`) credentials; `null` for source-account or any other kind.
 *
 * @example
 * ```ts
 * const creds = addressCredentials(entry.credentials);
 * if (creds) creds.nonce;
 * ```
 */
export function addressCredentials(
  c: xdr.SorobanCredentials,
): xdr.SorobanAddressCredentials | null {
  switch (c.type) {
    case "sorobanCredentialsAddress":
      return c.address;
    case "sorobanCredentialsAddressV2":
      return c.addressV2;
    case "sorobanCredentialsSourceAccount":
    case "sorobanCredentialsAddressWithDelegates":
      return null;
  }
}

/** Default signature lifetime of {@link authorizeForRule}, in ledgers: about 5 minutes. */
export const DEFAULT_AUTH_LEDGERS = 60;
/** Largest signature lifetime {@link authorizeForRule} accepts: about one hour. */
export const MAX_AUTH_LEDGERS = 720;

/** What a {@link MerchantSigner} is asked to sign. */
export interface SignRequest {
  /**
   * Base64 `HashIdPreimage`: the network, nonce, expiry ledger and the exact call. A signer
   * that enforces its own rules (an HSM policy, an approval step) can decode and check it.
   */
  readonly preimage: string;
  /** The 32 bytes to sign: SHA-256 of the preimage. */
  readonly payload: Uint8Array;
}

/**
 * A merchant key the SDK never sees: an HSM, a KMS or your own signing service.
 *
 * @example
 * ```ts
 * const signer: MerchantSigner = {
 *   address: "G...",
 *   sign: ({ payload }) => kms.signEd25519("merchant-key", payload),
 * };
 * ```
 */
export interface MerchantSigner {
  /** The `G...` address the hold names as merchant. */
  readonly address: string;
  /** Ed25519 signature (64 bytes) of `payload`. */
  sign(request: SignRequest): Promise<Uint8Array>;
}

/** The address and stellar-sdk signer behind a `Keypair` or a {@link MerchantSigner}. */
function signingParts(s: Keypair | MerchantSigner): {
  address: string;
  signer: Keypair | SigningCallback;
} {
  if (!("address" in s)) return { address: s.publicKey(), signer: s };
  return {
    address: s.address,
    // Only a raw signature gets through, which stellar-sdk then verifies against `address`.
    signer: async (preimage, payload) => {
      const signature: unknown = await s.sign({ preimage: preimage.toXdr("base64"), payload });
      if (!(signature instanceof Uint8Array) || signature.length !== 64)
        throw new ArrhaSdkError("UNEXPECTED_AUTH", "the signer must return a 64-byte signature");
      return signature;
    },
  };
}

/** Parameters of {@link authorizeForRule}. */
export interface AuthorizeForRuleParams {
  /** Auth entries from simulation (recording mode), base64. */
  readonly entries: readonly string[];
  /**
   * The call the signer means to authorize, from a builder. The account's entry must
   * have exactly this as its root invocation and no sub-invocations.
   */
  readonly expected: Invocation;
  /** The smart account to authorize for. */
  readonly account: string;
  /** Context rule the signer acts through (0 = payer, hold rule = merchant). */
  readonly ruleId: number;
  /** The rule's `Delegated` signer, or null to send no signer (only useful in tests). */
  readonly signer: Keypair | MerchantSigner | null;
  /** The latest ledger, from a reader you trust. */
  readonly latestLedger: number;
  /** Signatures expire this many ledgers after `latestLedger`. Default 60, max 720. */
  readonly ledgersValid?: number;
  /** Network passphrase. */
  readonly networkPassphrase: string;
}

const ParamsSchema = z.object({
  entries: z.array(z.string()),
  account: ContractSchema,
  ruleId: U32Schema,
  latestLedger: U32Schema,
  ledgersValid: z.number().int().min(1).max(MAX_AUTH_LEDGERS).default(DEFAULT_AUTH_LEDGERS),
  networkPassphrase: z.string().min(1),
});

/** Throws unless `root` is exactly `expected` with no sub-invocations. */
function assertExpectedRoot(root: xdr.SorobanAuthorizedInvocation, expected: Invocation): void {
  const fn = root.function;
  const same =
    fn.type === "sorobanAuthorizedFunctionTypeContractFn" &&
    Address.fromScAddress(fn.contractFn.contractAddress).toString() === expected.contractId &&
    fn.contractFn.functionName.toString() === expected.functionName &&
    fn.contractFn.args.length === expected.args.length &&
    fn.contractFn.args.every((a, i) => a.toXdr("base64") === expected.args[i]);
  if (!same)
    throw new ArrhaSdkError("UNEXPECTED_AUTH", "the account's auth entry is not the expected call");
  if (root.subInvocations.length !== 0)
    throw new ArrhaSdkError("UNEXPECTED_AUTH", "the account's auth entry has sub-invocations");
}

function parseEntry(b64: string): xdr.SorobanAuthorizationEntry {
  try {
    return xdr.SorobanAuthorizationEntry.fromXdr(b64, "base64");
  } catch {
    throw new ArrhaSdkError("INVALID_XDR", "Not a base64 SorobanAuthorizationEntry.");
  }
}

/**
 * Fill in the account's auth entry for `ruleId` and add the signer's own entry for
 * `account.__check_auth`. The account entry gets
 * `AuthPayload { signers: { Delegated(signer): "" }, context_rule_ids: [ruleId] }` and
 * keeps its credential kind (V1 or V2); other entries pass through unchanged.
 * Returns base64 entries for `Operation.invokeHostFunction({ func, auth })`.
 *
 * Signs only what the caller meant: the account's entry must be exactly `expected` (the
 * builder's invocation) with no sub-invocations, there must be exactly one such entry,
 * and signatures expire at most {@link MAX_AUTH_LEDGERS} ledgers after `latestLedger`.
 * Anything else throws {@link ArrhaSdkError} `UNEXPECTED_AUTH`.
 *
 * @example
 * ```ts
 * const call = buildCapture({ account, token, to: merchant, amount, ruleId });
 * const auth = await authorizeForRule({ entries: sim.result.auth.map((a) => a.toXdr("base64")),
 *   expected: call, account, ruleId, signer: merchantKeypair,
 *   latestLedger: await reader.latestLedger(), networkPassphrase: Networks.TESTNET });
 * ```
 */
export async function authorizeForRule(p: AuthorizeForRuleParams): Promise<string[]> {
  const parsed = ParamsSchema.safeParse(p);
  if (!parsed.success)
    throw new ArrhaSdkError("INVALID_PARAMS", parsed.error.issues.map((i) => i.message).join("; "));
  const { account, ruleId, networkPassphrase } = parsed.data;
  refuseMainnet(networkPassphrase);
  const by = p.signer === null ? null : signingParts(p.signer);
  const validUntilLedger = parsed.data.latestLedger + parsed.data.ledgersValid;
  const ruleIds = xdr.ScVal.scvVec([u32(ruleId)]);
  const out: xdr.SorobanAuthorizationEntry[] = [];
  let found = false;
  for (const entry of parsed.data.entries.map(parseEntry)) {
    const creds = addressCredentials(entry.credentials);
    if (creds === null || Address.fromScAddress(creds.address).toString() !== account) {
      out.push(entry);
      continue;
    }
    if (found)
      throw new ArrhaSdkError("UNEXPECTED_AUTH", "more than one auth entry for the account");
    found = true;
    assertExpectedRoot(entry.rootInvocation, p.expected);
    const payloadHash = hash(
      buildAuthorizationEntryPreimage(entry, validUntilLedger, networkPassphrase).toXdr(),
    );
    const signers: [xdr.ScVal, xdr.ScVal][] = by
      ? [[delegated(by.address), xdr.ScVal.scvBytes(new Uint8Array())]]
      : [];
    const signed = new xdr.SorobanAddressCredentials({
      address: creds.address,
      nonce: creds.nonce,
      signatureExpirationLedger: validUntilLedger,
      signature: map([
        [sym("context_rule_ids"), ruleIds],
        [sym("signers"), map(signers)],
      ]),
    });
    out.push(
      new xdr.SorobanAuthorizationEntry({
        credentials:
          entry.credentials.type === "sorobanCredentialsAddressV2"
            ? xdr.SorobanCredentials.sorobanCredentialsAddressV2(signed)
            : xdr.SorobanCredentials.sorobanCredentialsAddress(signed),
        rootInvocation: entry.rootInvocation,
      }),
    );
    if (by === null) continue;
    const digest = map([
      [sym("account"), addr(account)],
      [sym("context_rule_ids"), ruleIds],
      [sym("signature_payload"), xdr.ScVal.scvBytes(payloadHash)],
    ]);
    out.push(
      await authorizeInvocation({
        signer: by.signer,
        publicKey: by.address,
        validUntilLedgerSeq: validUntilLedger,
        invocation: new xdr.SorobanAuthorizedInvocation({
          function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
            new xdr.InvokeContractArgs({
              contractAddress: Address.fromString(account).toScAddress(),
              functionName: "__check_auth",
              args: [digest],
            }),
          ),
          subInvocations: [],
        }),
        networkPassphrase,
      }),
    );
  }
  if (!found) throw new ArrhaSdkError("INVALID_PARAMS", "no auth entry for the account");
  return out.map((e) => e.toXdr("base64"));
}

/** Parameters of {@link authorizeAsMerchant}. */
export type AuthorizeAsMerchantParams = Pick<
  AuthorizeForRuleParams,
  "entries" | "expected" | "latestLedger" | "ledgersValid" | "networkPassphrase"
> & { readonly signer: Keypair | MerchantSigner };

/**
 * Signs a call that needs only the merchant's own authorization, such as a release. There
 * must be exactly one entry, for the signer's address, and it must be exactly `expected` with
 * no sub-invocations; anything else throws {@link ArrhaSdkError} `UNEXPECTED_AUTH`.
 *
 * @example
 * ```ts
 * const call = buildRelease({ policy, account, ruleId });
 * const auth = await authorizeAsMerchant({ entries, expected: call, signer,
 *   latestLedger: await reader.latestLedger(), networkPassphrase: Networks.TESTNET });
 * ```
 */
export async function authorizeAsMerchant(p: AuthorizeAsMerchantParams): Promise<string[]> {
  const parsed = ParamsSchema.omit({ account: true, ruleId: true }).safeParse(p);
  if (!parsed.success)
    throw new ArrhaSdkError("INVALID_PARAMS", parsed.error.issues.map((i) => i.message).join("; "));
  const { entries, latestLedger, ledgersValid, networkPassphrase } = parsed.data;
  refuseMainnet(networkPassphrase);
  const by = signingParts(p.signer);
  const [first] = entries;
  if (first === undefined || entries.length !== 1)
    throw new ArrhaSdkError("UNEXPECTED_AUTH", "expected exactly one auth entry");
  const entry = parseEntry(first);
  const creds = addressCredentials(entry.credentials);
  if (creds === null || Address.fromScAddress(creds.address).toString() !== by.address)
    throw new ArrhaSdkError("UNEXPECTED_AUTH", "the auth entry is not for the signer");
  assertExpectedRoot(entry.rootInvocation, p.expected);
  const signed = await authorizeEntry(
    entry,
    by.signer,
    latestLedger + ledgersValid,
    networkPassphrase,
  );
  return [signed.toXdr("base64")];
}
