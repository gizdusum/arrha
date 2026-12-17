/**
 * Minimal, boundary-safe parsing of Soroban authorization entries.
 *
 * Input and output are plain data: base64 strings in, JSON-friendly values
 * out. No stellar-sdk object leaves this module, because the SDK can be
 * bundled twice in Next.js and `instanceof` checks then fail.
 *
 * Handles every credential variant, including V2 address credentials
 * (`sorobanCredentialsAddressV2`) that Protocol 30 simulation can return.
 */
import { Address, xdr } from "@stellar/stellar-sdk";

export type AuthCredentialKind = "sourceAccount" | "address" | "addressV2" | "addressWithDelegates";

export interface ParsedAuthEntry {
  kind: AuthCredentialKind;
  /** Signing address (G... or C...). null for source-account credentials. */
  address: string | null;
  /** Nonce as a decimal string (u64/i64 do not fit in a JS number). */
  nonce: string | null;
  signatureExpirationLedger: number | null;
  /** Contract invoked by the root invocation, if it is a contract call. */
  contract: string | null;
  /** Function name of the root invocation, if it is a contract call. */
  functionName: string | null;
}

export function parseAuthEntry(authEntryB64: string): ParsedAuthEntry {
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(authEntryB64, "base64");
  const creds = entry.credentials;

  let kind: AuthCredentialKind;
  let addr: xdr.SorobanAddressCredentials | null;
  switch (creds.type) {
    case "sorobanCredentialsSourceAccount":
      kind = "sourceAccount";
      addr = null;
      break;
    case "sorobanCredentialsAddress":
      kind = "address";
      addr = creds.address;
      break;
    case "sorobanCredentialsAddressV2":
      kind = "addressV2";
      addr = creds.addressV2;
      break;
    case "sorobanCredentialsAddressWithDelegates":
      kind = "addressWithDelegates";
      addr = creds.addressWithDelegates.addressCredentials;
      break;
    default: {
      const unknownType: never = creds;
      throw new Error(`Unsupported Soroban credential type: ${String(unknownType)}`);
    }
  }

  let contract: string | null = null;
  let functionName: string | null = null;
  const fn = entry.rootInvocation.function;
  if (fn.type === "sorobanAuthorizedFunctionTypeContractFn") {
    const args = fn.contractFn;
    contract = Address.fromScAddress(args.contractAddress).toString();
    functionName = args.functionName.toString();
  }

  return {
    kind,
    address: addr ? Address.fromScAddress(addr.address).toString() : null,
    nonce: addr ? addr.nonce.toString() : null,
    signatureExpirationLedger: addr ? addr.signatureExpirationLedger : null,
    contract,
    functionName,
  };
}
