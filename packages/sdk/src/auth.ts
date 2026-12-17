/**
 * Authorization for a smart account through one context rule with a `Delegated`
 * (G-address) signer: the shape the kit account's `__check_auth` expects. Passkey
 * (`External`) signing is done by smart-account-kit in the wallet, not here.
 */
import {
  Address,
  authorizeInvocation,
  buildAuthorizationEntryPreimage,
  hash,
  xdr,
  type Keypair,
} from "@stellar/stellar-sdk";
import { z } from "zod";
import { ArrhaSdkError } from "./errors.ts";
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

/** Parameters of {@link authorizeForRule}. */
export interface AuthorizeForRuleParams {
  /** Auth entries from simulation (recording mode), base64. */
  readonly entries: readonly string[];
  /** The smart account to authorize for. */
  readonly account: string;
  /** Context rule the signer acts through (0 = payer, hold rule = merchant). */
  readonly ruleId: number;
  /** The rule's `Delegated` signer, or null to send no signer (only useful in tests). */
  readonly signer: Keypair | null;
  /** Last ledger at which the signatures are valid. */
  readonly validUntilLedger: number;
  /** Network passphrase. */
  readonly networkPassphrase: string;
}

const ParamsSchema = z.object({
  entries: z.array(z.string()),
  account: ContractSchema,
  ruleId: U32Schema,
  validUntilLedger: U32Schema,
  networkPassphrase: z.string().min(1),
});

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
 * One rule id per entry: use it for calls with a single authorized context (a capture,
 * an `execute`, an `add_context_rule`).
 *
 * @example
 * ```ts
 * const auth = await authorizeForRule({ entries: sim.result.auth.map((a) => a.toXdr("base64")),
 *   account, ruleId, signer: merchantKeypair, validUntilLedger: latest + 60,
 *   networkPassphrase: Networks.TESTNET });
 * ```
 */
export async function authorizeForRule(p: AuthorizeForRuleParams): Promise<string[]> {
  const parsed = ParamsSchema.safeParse(p);
  if (!parsed.success)
    throw new ArrhaSdkError("INVALID_PARAMS", parsed.error.issues.map((i) => i.message).join("; "));
  const { account, ruleId, validUntilLedger, networkPassphrase } = parsed.data;
  const ruleIds = xdr.ScVal.scvVec([u32(ruleId)]);
  const out: xdr.SorobanAuthorizationEntry[] = [];
  let found = false;
  for (const entry of parsed.data.entries.map(parseEntry)) {
    const creds = addressCredentials(entry.credentials);
    if (creds === null || Address.fromScAddress(creds.address).toString() !== account) {
      out.push(entry);
      continue;
    }
    found = true;
    const payloadHash = hash(
      buildAuthorizationEntryPreimage(entry, validUntilLedger, networkPassphrase).toXdr(),
    );
    const signers: [xdr.ScVal, xdr.ScVal][] = p.signer
      ? [[delegated(p.signer.publicKey()), xdr.ScVal.scvBytes(new Uint8Array())]]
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
    if (p.signer === null) continue;
    const digest = map([
      [sym("account"), addr(account)],
      [sym("context_rule_ids"), ruleIds],
      [sym("signature_payload"), xdr.ScVal.scvBytes(payloadHash)],
    ]);
    out.push(
      await authorizeInvocation({
        signer: p.signer,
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
