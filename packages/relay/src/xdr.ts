import { Address, StrKey, xdr } from "@stellar/stellar-sdk";

/**
 * XDR crosses module boundaries as base64 strings (stellar-sdk may load twice
 * in a Next.js bundle, which breaks `instanceof`). Everything is re-parsed here
 * with this package's own stellar-sdk (17.5, property-style XDR classes).
 */

const B64 = /^[A-Za-z0-9+/]*={0,2}$/;

export function isB64(s: string): boolean {
  return s.length % 4 === 0 && B64.test(s);
}

export const hex = (b: Uint8Array | { toBytes(): Uint8Array }) =>
  Buffer.from(b instanceof Uint8Array ? b : b.toBytes()).toString("hex");

/** Address credentials for V1 (ADDRESS) and Protocol 30 V2 (ADDRESS_V2) entries; null for others. */
export function addressCredentials(c: xdr.SorobanCredentials): xdr.SorobanAddressCredentials | null {
  if (c.type === "sorobanCredentialsAddress") return c.address;
  if (c.type === "sorobanCredentialsAddressV2") return c.addressV2;
  return null;
}

export function scAddressToString(a: xdr.ScAddress): string | null {
  try {
    return Address.fromScAddress(a).toString();
  } catch {
    return null;
  }
}

// ---------- ScVal readers: return null instead of throwing on a type mismatch

export function asAddress(v: xdr.ScVal | undefined): string | null {
  return v?.type === "scvAddress" ? scAddressToString(v.address) : null;
}

export function asContract(v: xdr.ScVal | undefined): string | null {
  const a = asAddress(v);
  return a && StrKey.isValidContract(a) ? a : null;
}

export function asSymbol(v: xdr.ScVal | undefined): string | null {
  return v?.type === "scvSymbol" ? v.sym.toString() : null;
}

export function asU32(v: xdr.ScVal | undefined): number | null {
  return v?.type === "scvU32" ? v.u32 : null;
}

export function asI128(v: xdr.ScVal | undefined): bigint | null {
  if (v?.type !== "scvI128") return null;
  return (BigInt.asIntN(64, v.i128.hi) << 64n) | BigInt.asUintN(64, v.i128.lo);
}

export function asVec(v: xdr.ScVal | undefined): xdr.ScVal[] | null {
  return v?.type === "scvVec" ? (v.vec ?? []) : null;
}

export function asString(v: xdr.ScVal | undefined): string | null {
  return v?.type === "scvString" ? v.str.toString() : null;
}

export function asBytes(v: xdr.ScVal | undefined): Uint8Array | null {
  return v?.type === "scvBytes" ? v.bytes.toBytes() : null;
}

/** Raw map entries (keys of any type). */
export function asMapEntries(v: xdr.ScVal | undefined): xdr.ScMapEntry[] | null {
  return v?.type === "scvMap" ? (v.map ?? []) : null;
}

/** Map with symbol keys only; null if any key is not a symbol or repeats. */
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

/** `Enum::Variant(x, …)` encoded as Vec[Symbol(Variant), x, …]. Returns [variant, payload]. */
export function asEnumTuple(v: xdr.ScVal | undefined): [string, xdr.ScVal[]] | null {
  const vec = asVec(v);
  if (!vec || vec.length < 1) return null;
  const tag = asSymbol(vec[0]);
  return tag === null ? null : [tag, vec.slice(1)];
}

export function hasExactKeys(m: Map<string, unknown>, keys: string[]): boolean {
  return m.size === keys.length && keys.every((k) => m.has(k));
}

export function sameXdr(a: { toXdr(f: "base64"): string }, b: { toXdr(f: "base64"): string }): boolean {
  return a.toXdr("base64") === b.toXdr("base64");
}
