/**
 * Finding a passkey's Arrha wallet on a browser that has no record of it (a synced passkey on
 * another device), apart from the kit and the network so it can be tested.
 *
 * The factory's address binds the passkey's public key, not only its credential id
 * (`account_address(sha256(credential id), [External(verifier, public key ‖ credential id)])`),
 * and a WebAuthn assertion carries no public key. But an ES256 signature determines its key up
 * to a few candidates (ECDSA public key recovery). So: recover the candidates from one
 * assertion, ask the factory for each candidate's wallet, and keep the one it vouches for.
 * Because the address binds the key and the credential id together, only the passkey's own key
 * can match. The wallet is then trusted only if its rule 0 still has this exact passkey signer.
 */
import { p256 } from "@noble/curves/nist.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { msg } from "../i18n/translate.ts";

/** One WebAuthn assertion, as the browser returned it (base64url fields decoded). */
export interface Assertion {
  credentialId: string;
  authenticatorData: Uint8Array;
  clientDataJSON: Uint8Array;
  /** ASN.1 DER ECDSA signature. */
  signature: Uint8Array;
}

export class WalletLookupError extends Error {
  readonly code: "NOT_FOUND" | "NOT_ARRHA_WALLET" | "BAD_ASSERTION";
  constructor(code: WalletLookupError["code"], message: string) {
    super(message);
    this.name = "WalletLookupError";
    this.code = code;
  }
}

export const toHex = (b: Uint8Array): string =>
  Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

export function base64UrlBytes(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)), (c) =>
    c.charCodeAt(0),
  );
}

/** What the authenticator signed: sha256(authenticatorData ‖ sha256(clientDataJSON)). */
export function signedDigest(a: Assertion): Uint8Array {
  const clientHash = sha256(a.clientDataJSON);
  const signed = new Uint8Array(a.authenticatorData.length + clientHash.length);
  signed.set(a.authenticatorData);
  signed.set(clientHash, a.authenticatorData.length);
  return sha256(signed);
}

export function base64UrlEncode(b: Uint8Array): string {
  return btoa(String.fromCharCode(...b))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/**
 * Refuses an assertion that is not a sign-in for this request on this page: `type` must be
 * `webauthn.get`, `challenge` the one this page asked with, and `origin` this page's origin.
 */
export function checkClientData(a: Assertion, challenge: Uint8Array, origin: string): void {
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder().decode(a.clientDataJSON));
  } catch {
    data = null;
  }
  const d = (typeof data === "object" && data !== null ? data : {}) as Record<string, unknown>;
  if (
    d.type !== "webauthn.get" ||
    d.challenge !== base64UrlEncode(challenge) ||
    d.origin !== origin
  ) {
    throw new WalletLookupError(
      "BAD_ASSERTION",
      msg("The passkey's answer was not for this sign-in on this page. Try again."),
    );
  }
}

/**
 * The public keys (65-byte uncompressed P-256, hex) under which the assertion's signature
 * verifies: one of them is the passkey's. Usually two; never empty for a valid signature.
 */
export function candidateKeys(a: Assertion): string[] {
  const digest = signedDigest(a);
  let sig;
  try {
    sig = p256.Signature.fromBytes(a.signature, "der");
  } catch {
    return [];
  }
  const keys = new Set<string>();
  for (const bit of [0, 1, 2, 3]) {
    try {
      const point = sig.addRecoveryBit(bit).recoverPublicKey(digest);
      const key = point.toBytes(false);
      // Recovery gives keys that verify by construction; checked anyway, high S allowed
      // (WebAuthn authenticators need not normalize it).
      if (p256.verify(a.signature, digest, key, { prehash: false, lowS: false, format: "der" })) {
        keys.add(toHex(key));
      }
    } catch {
      // No point for this recovery id.
    }
  }
  return [...keys];
}

export interface FindDeps {
  /** The factory's wallet for this credential and key, and whether the factory vouches for it. */
  walletFor(
    credentialId: string,
    publicKeyHex: string,
  ): Promise<{ address: string; deployed: boolean }>;
  /** Key data (hex) of the passkey signers for the configured WebAuthn verifier on rule 0. */
  passkeySignersOnRule0(address: string): Promise<string[]>;
}

/** The kit's passkey key data: public key ‖ credential id, hex. */
export function passkeyKeyData(credentialId: string, publicKeyHex: string): string {
  return publicKeyHex + toHex(base64UrlBytes(credentialId));
}

/**
 * The Arrha wallet of the passkey that made `a`, checked on chain. Fails closed: no candidate
 * the factory vouches for is `NOT_FOUND`; more than one, or a rule 0 without this passkey, is
 * `NOT_ARRHA_WALLET`. Read errors are thrown as they are.
 */
export async function findPasskeyWallet(
  a: Assertion,
  deps: FindDeps,
): Promise<{ contractId: string; publicKey: string }> {
  const keys = candidateKeys(a);
  const found: { contractId: string; publicKey: string }[] = [];
  for (const publicKey of keys) {
    const w = await deps.walletFor(a.credentialId, publicKey);
    if (w.deployed) found.push({ contractId: w.address, publicKey });
  }
  const [wallet, ...more] = found;
  if (!wallet) {
    throw new WalletLookupError(
      "NOT_FOUND",
      msg(
        "No Arrha wallet was made with this passkey. Create a wallet first, or pick the passkey you made it with.",
      ),
    );
  }
  if (more.length > 0) {
    throw new WalletLookupError(
      "NOT_ARRHA_WALLET",
      msg("This passkey matches more than one wallet, so none is opened."),
    );
  }
  const signers = await deps.passkeySignersOnRule0(wallet.contractId);
  if (!signers.includes(passkeyKeyData(a.credentialId, wallet.publicKey))) {
    throw new WalletLookupError(
      "NOT_ARRHA_WALLET",
      msg("This passkey is no longer a signer of its Arrha wallet, so the wallet is not opened."),
    );
  }
  return wallet;
}
