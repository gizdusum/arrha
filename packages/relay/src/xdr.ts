/**
 * Explicit, total XDR readers. XDR crosses module boundaries as base64 strings
 * (stellar-sdk can load twice in a Next.js bundle, which breaks `instanceof`), so
 * everything is re-parsed here with this package's own stellar-sdk 17.5. Every
 * reader returns `null` on a type mismatch instead of throwing.
 */
import { Address, StrKey, type xdr } from "@stellar/stellar-sdk";

const B64 = /^[A-Za-z0-9+/]*={0,2}$/;

/**
 * Whether a string is canonical-length base64.
 *
 * @example
 * ```ts
 * isB64("AAAA"); // true
 * isB64("!!");   // false
 * ```
 */
export function isB64(s: string): boolean {
  return s.length % 4 === 0 && B64.test(s);
}

/**
 * Lowercase hex of raw bytes or an XDR opaque value.
 *
 * @example
 * ```ts
 * hex(new Uint8Array([0xab, 0x01])); // "ab01"
 * ```
 */
export function hex(b: Uint8Array | { toBytes(): Uint8Array }): string {
  return Buffer.from(b instanceof Uint8Array ? b : b.toBytes()).toString("hex");
}

/**
 * Address credentials of an auth entry, for V1 (`ADDRESS`) and Protocol 30 V2
 * (`ADDRESS_V2`) credentials; `null` for source-account or any other kind.
 *
 * @example
 * ```ts
 * const creds = addressCredentials(entry.credentials);
 * if (creds) creds.signatureExpirationLedger;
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

/**
 * `G…`/`C…`/`M…` string for an `ScAddress`, or `null` if it has no strkey form.
 *
 * @example
 * ```ts
 * scAddressToString(Address.fromString("GA…").toScAddress()); // "GA…"
 * ```
 */
export function scAddressToString(a: xdr.ScAddress): string | null {
  try {
    return Address.fromScAddress(a).toString();
  } catch {
    return null;
  }
}

/**
 * Address in an `ScVal`, or `null`.
 *
 * @example
 * ```ts
 * asAddress(Address.fromString("CA…").toScVal()); // "CA…"
 * ```
 */
export function asAddress(v: xdr.ScVal | undefined): string | null {
  return v?.type === "scvAddress" ? scAddressToString(v.address) : null;
}

/**
 * Contract (`C…`) address in an `ScVal`, or `null` (including for `G…` addresses).
 *
 * @example
 * ```ts
 * asContract(Address.fromString("GA…").toScVal()); // null
 * ```
 */
export function asContract(v: xdr.ScVal | undefined): string | null {
  const a = asAddress(v);
  return a !== null && StrKey.isValidContract(a) ? a : null;
}

/**
 * Symbol in an `ScVal`, or `null`.
 *
 * @example
 * ```ts
 * asSymbol(xdr.ScVal.scvSymbol("transfer")); // "transfer"
 * ```
 */
export function asSymbol(v: xdr.ScVal | undefined): string | null {
  return v?.type === "scvSymbol" ? v.sym.toString() : null;
}

/**
 * `u32` in an `ScVal`, or `null`.
 *
 * @example
 * ```ts
 * asU32(xdr.ScVal.scvU32(7)); // 7
 * ```
 */
export function asU32(v: xdr.ScVal | undefined): number | null {
  return v?.type === "scvU32" ? v.u32 : null;
}

/**
 * `i128` in an `ScVal` as a bigint, or `null`.
 *
 * @example
 * ```ts
 * asI128(nativeToScVal(-5n, { type: "i128" })); // -5n
 * ```
 */
export function asI128(v: xdr.ScVal | undefined): bigint | null {
  if (v?.type !== "scvI128") return null;
  return (BigInt.asIntN(64, v.i128.hi) << 64n) | BigInt.asUintN(64, v.i128.lo);
}

/**
 * Elements of a vector `ScVal`, or `null`.
 *
 * @example
 * ```ts
 * asVec(xdr.ScVal.scvVec([xdr.ScVal.scvU32(1)]))?.length; // 1
 * ```
 */
export function asVec(v: xdr.ScVal | undefined): xdr.ScVal[] | null {
  return v?.type === "scvVec" ? (v.vec ?? []) : null;
}

/**
 * String in an `ScVal`, or `null`.
 *
 * @example
 * ```ts
 * asString(xdr.ScVal.scvString("hotel hold")); // "hotel hold"
 * ```
 */
export function asString(v: xdr.ScVal | undefined): string | null {
  return v?.type === "scvString" ? v.str.toString() : null;
}

/**
 * Bytes in an `ScVal`, or `null`.
 *
 * @example
 * ```ts
 * asBytes(xdr.ScVal.scvBytes(new Uint8Array([1])))?.length; // 1
 * ```
 */
export function asBytes(v: xdr.ScVal | undefined): Uint8Array | null {
  return v?.type === "scvBytes" ? v.bytes.toBytes() : null;
}

/**
 * Raw entries of a map `ScVal` (keys of any type), or `null`.
 *
 * @example
 * ```ts
 * asMapEntries(xdr.ScVal.scvMap([]))?.length; // 0
 * ```
 */
export function asMapEntries(v: xdr.ScVal | undefined): xdr.ScMapEntry[] | null {
  return v?.type === "scvMap" ? (v.map ?? []) : null;
}

/**
 * A map `ScVal` whose keys are all distinct symbols (a Soroban `contracttype` struct), or `null`.
 *
 * @example
 * ```ts
 * asSymbolMap(nativeToScVal({ token: "x" }))?.has("token"); // true
 * ```
 */
export function asSymbolMap(v: xdr.ScVal | undefined): Map<string, xdr.ScVal> | null {
  const entries = asMapEntries(v);
  if (!entries) return null;
  const out = new Map<string, xdr.ScVal>();
  for (const e of entries) {
    const k = asSymbol(e.key);
    if (k === null || out.has(k)) return null;
    out.set(k, e.val);
  }
  return out;
}

/**
 * A Soroban enum variant `Variant(x, …)`, encoded as `Vec[Symbol(Variant), x, …]`.
 *
 * @example
 * ```ts
 * asEnumTuple(xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Guard"), params])); // ["Guard", [params]]
 * ```
 */
export function asEnumTuple(v: xdr.ScVal | undefined): [string, xdr.ScVal[]] | null {
  const vec = asVec(v);
  const tag = asSymbol(vec?.[0]);
  return vec && tag !== null ? [tag, vec.slice(1)] : null;
}

/**
 * Whether a map has exactly these keys.
 *
 * @example
 * ```ts
 * hasExactKeys(new Map([["token", 1]]), ["token"]); // true
 * ```
 */
export function hasExactKeys(m: ReadonlyMap<string, unknown>, keys: readonly string[]): boolean {
  return m.size === keys.length && keys.every((k) => m.has(k));
}

/**
 * Byte-for-byte XDR equality.
 *
 * @example
 * ```ts
 * sameXdr(xdr.ScVal.scvU32(1), xdr.ScVal.scvU32(1)); // true
 * ```
 */
export function sameXdr(
  a: { toXdr(f: "base64"): string },
  b: { toXdr(f: "base64"): string },
): boolean {
  return a.toXdr("base64") === b.toXdr("base64");
}
