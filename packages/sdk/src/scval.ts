/**
 * The exact `ScVal` encodings the Arrha policy and the kit account expect, plus base64
 * helpers. XDR leaves this package only as base64 (stellar-sdk can load twice in a
 * Next.js bundle, which breaks `instanceof` on XDR objects).
 */
import { Address, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { ArrhaSdkError } from "./errors.ts";

/** `Symbol`. */
export const sym = (s: string): xdr.ScVal => xdr.ScVal.scvSymbol(s);

/** `Address` from a `G…` or `C…` string. */
export const addr = (a: string): xdr.ScVal => Address.fromString(a).toScVal();

/** `u32`. */
export const u32 = (n: number): xdr.ScVal => xdr.ScVal.scvU32(n);

/** `i128`. */
export const i128 = (n: bigint): xdr.ScVal => nativeToScVal(n, { type: "i128" });

/**
 * `Map` with keys in the order the host requires (`ScVal` ordering). Soroban rejects an
 * unsorted map, so every map the SDK builds goes through here. Keys must all be symbols
 * or all be addresses, the only key types Arrha and the kit account use.
 */
export function map(entries: readonly (readonly [xdr.ScVal, xdr.ScVal])[]): xdr.ScVal {
  const sorted = [...entries].sort(([a], [b]) => compareKeys(a, b));
  return xdr.ScVal.scvMap(sorted.map(([key, val]) => new xdr.ScMapEntry({ key, val })));
}

const utf8 = new TextEncoder();

function compareKeys(a: xdr.ScVal, b: xdr.ScVal): number {
  if (a.type === "scvSymbol" && b.type === "scvSymbol")
    return compareBytes(utf8.encode(a.sym.toString()), utf8.encode(b.sym.toString()));
  // ScAddress orders by variant, then by its fixed-size payload: the same as its XDR bytes.
  if (a.type === "scvAddress" && b.type === "scvAddress")
    return compareBytes(a.address.toXdr(), b.address.toXdr());
  throw new ArrhaSdkError("INVALID_PARAMS", "map keys must be all symbols or all addresses");
}

function compareBytes(a: Uint8Array, b: Uint8Array): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return a.length - b.length;
}

/** Struct (`#[contracttype] struct`): a map keyed by field-name symbols. */
export const struct = (fields: Record<string, xdr.ScVal>): xdr.ScVal =>
  map(Object.entries(fields).map(([k, v]) => [sym(k), v] as const));

/** Enum variant (`#[contracttype] enum`): `[Symbol(variant), ...values]`. */
export const variant = (name: string, ...values: xdr.ScVal[]): xdr.ScVal =>
  xdr.ScVal.scvVec([sym(name), ...values]);

/** OZ `Signer::Delegated(address)`. */
export const delegated = (a: string): xdr.ScVal => variant("Delegated", addr(a));

/** Base64 of an `ScVal`. */
export const toB64 = (v: xdr.ScVal): string => v.toXdr("base64");

/**
 * `ScVal` from base64; throws {@link ArrhaSdkError} `INVALID_XDR` if it does not parse.
 *
 * @example
 * ```ts
 * fromB64(toB64(u32(7))).u32(); // 7
 * ```
 */
export function fromB64(b64: string): xdr.ScVal {
  try {
    return xdr.ScVal.fromXdr(b64, "base64");
  } catch {
    throw new ArrhaSdkError("INVALID_XDR", "Not a base64 ScVal.");
  }
}

/** Lowercase hex of raw bytes or an XDR opaque value. */
export function hex(b: Uint8Array | { toBytes(): Uint8Array }): string {
  const bytes = b instanceof Uint8Array ? b : b.toBytes();
  let s = "";
  for (const byte of bytes) s += byte.toString(16).padStart(2, "0");
  return s;
}
