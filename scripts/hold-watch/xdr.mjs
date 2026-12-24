/**
 * The little XDR this watch needs, by hand, so that it runs without an install step: contract
 * values (ScVal), addresses, and the ledger keys and entries of contract data. A value is a node
 * `{ type, value }`, which `encode` turns back into the same bytes; `native` gives plain data.
 * An unknown shape throws: better no answer than a wrong one.
 */
import { Buffer } from "node:buffer";

const TYPES = [
  ...["bool", "void", "error", "u32", "i32", "u64", "i64", "timepoint", "duration", "u128"],
  ...["i128", "u256", "i256", "bytes", "string", "symbol", "vec", "map", "address", "instance"],
  ...["instanceKey", "nonceKey"],
];
/** Integers of more than 32 bits: [bytes, signed]. */
const WIDE = {
  u64: [8, false],
  i64: [8, true],
  timepoint: [8, false],
  duration: [8, false],
  u128: [16, false],
  i128: [16, true],
  u256: [32, false],
  i256: [32, true],
  nonceKey: [8, true],
};

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const VERSION = { G: 6 << 3, C: 2 << 3 };

function crc16(bytes) {
  let crc = 0;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : crc << 1;
  }
  return crc & 0xffff;
}

/** 32 bytes to a G... or C... address. */
export function toStrkey(kind, bytes) {
  const body = Buffer.concat([Buffer.from([VERSION[kind]]), bytes]);
  const sum = Buffer.alloc(2);
  sum.writeUInt16LE(crc16(body));
  let bits = "";
  for (const b of Buffer.concat([body, sum])) bits += b.toString(2).padStart(8, "0");
  return bits.replace(/.{5}/g, (x) => B32[parseInt(x, 2)]);
}

/** A G... or C... address to its 32 bytes; throws when it is not one. */
export function fromStrkey(address) {
  let bits = "";
  for (const c of address) bits += Math.max(0, B32.indexOf(c)).toString(2).padStart(5, "0");
  const raw = Buffer.from((bits.match(/.{8}/g) ?? []).map((x) => parseInt(x, 2)));
  const key = raw.subarray(1, 33);
  const kind = address[0];
  if (!(kind in VERSION) || address.length !== 56 || toStrkey(kind, key) !== address)
    throw new Error("not a G... or C... address");
  return key;
}

class Reader {
  constructor(bytes) {
    this.bytes = bytes;
    this.at = 0;
  }
  take(n) {
    if (this.at + n > this.bytes.length) throw new Error("XDR ends too early");
    this.at += n;
    return this.bytes.subarray(this.at - n, this.at);
  }
  u32() {
    return this.take(4).readUInt32BE(0);
  }
  /** Variable-length bytes with their padding. */
  opaque() {
    const n = this.u32();
    const out = this.take(n);
    this.take((4 - (n % 4)) % 4);
    return out;
  }
  list(item) {
    const n = this.u32();
    if (n > this.bytes.length) throw new Error("XDR list is too long");
    return Array.from({ length: n }, item);
  }
  end() {
    if (this.at !== this.bytes.length) throw new Error("XDR has bytes left over");
  }
}

const u32 = (n) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};
const opaque = (b) => Buffer.concat([u32(b.length), b, Buffer.alloc((4 - (b.length % 4)) % 4)]);

function readAddress(r) {
  const type = r.u32();
  if (type === 0) {
    if (r.u32() !== 0) throw new Error("unknown account key type");
    return toStrkey("G", r.take(32));
  }
  if (type === 1) return toStrkey("C", r.take(32));
  // Muxed account, claimable balance, liquidity pool: never a wallet, a merchant or a token here.
  if (type === 2) return `muxed:${r.take(40).toString("hex")}`;
  if (type === 3) return `claimable:${r.take(36).toString("hex")}`;
  if (type === 4) return `pool:${r.take(32).toString("hex")}`;
  throw new Error(`unknown address type ${type}`);
}

function writeAddress(a) {
  if (a[0] === "G") return Buffer.concat([u32(0), u32(0), fromStrkey(a)]);
  if (a[0] === "C") return Buffer.concat([u32(1), fromStrkey(a)]);
  throw new Error("cannot write this address");
}

const readPairs = (r) => r.list(() => [readVal(r), readVal(r)]);

function readVal(r) {
  const n = r.u32();
  const type = TYPES[n];
  if (type in WIDE) {
    const [size, signed] = WIDE[type];
    const v = BigInt(`0x${r.take(size).toString("hex")}`);
    return { type, value: signed ? BigInt.asIntN(size * 8, v) : v };
  }
  switch (type) {
    case "void":
    case "instanceKey":
      return { type, value: null };
    case "bool":
      return { type, value: r.u32() === 1 };
    case "u32":
      return { type, value: r.u32() };
    case "i32":
      return { type, value: r.u32() | 0 };
    case "bytes":
      return { type, value: Buffer.from(r.opaque()) };
    case "string":
    case "symbol":
      return { type, value: r.opaque().toString("utf8") };
    case "vec":
      return { type, value: r.u32() ? r.list(() => readVal(r)) : null };
    case "map":
      return { type, value: r.u32() ? readPairs(r) : null };
    case "address":
      return { type, value: readAddress(r) };
    case "instance": {
      // The executable: a wasm hash, or the built-in token contract.
      const wasm = r.u32() === 0 ? r.take(32).toString("hex") : null;
      return { type, value: { wasm, storage: r.u32() ? readPairs(r) : null } };
    }
    default:
      throw new Error(`cannot read a contract value of type ${n}`);
  }
}

const writePairs = (pairs) =>
  Buffer.concat([u32(pairs.length), ...pairs.flat().map((v) => writeVal(v))]);
const optional = (value, write) => (value === null ? u32(0) : Buffer.concat([u32(1), write()]));

function writeVal({ type, value }) {
  const body = () => {
    if (type in WIDE) {
      const [size] = WIDE[type];
      const hex = BigInt.asUintN(size * 8, value).toString(16);
      return Buffer.from(hex.padStart(size * 2, "0"), "hex");
    }
    switch (type) {
      case "void":
      case "instanceKey":
        return Buffer.alloc(0);
      case "bool":
        return u32(value ? 1 : 0);
      case "u32":
      case "i32":
        return u32(value >>> 0);
      case "bytes":
        return opaque(value);
      case "string":
      case "symbol":
        return opaque(Buffer.from(value, "utf8"));
      case "vec":
        return optional(value, () =>
          Buffer.concat([u32(value.length), ...value.map((v) => writeVal(v))]),
        );
      case "map":
        return optional(value, () => writePairs(value));
      case "address":
        return writeAddress(value);
      case "instance":
        return Buffer.concat([
          value.wasm === null ? u32(1) : Buffer.concat([u32(0), Buffer.from(value.wasm, "hex")]),
          optional(value.storage, () => writePairs(value.storage)),
        ]);
      default:
        throw new Error(`cannot write a contract value of type ${type}`);
    }
  };
  return Buffer.concat([u32(TYPES.indexOf(type)), body()]);
}

export function decode(base64) {
  const r = new Reader(Buffer.from(base64, "base64"));
  const v = readVal(r);
  r.end();
  return v;
}
export const encode = (node) => writeVal(node).toString("base64");

export const sym = (value) => ({ type: "symbol", value });
export const num = (value) => ({ type: "u32", value });
export const addr = (value) => ({ type: "address", value });
export const vec = (...value) => ({ type: "vec", value });

/** `Key::Hold(a, 1)` is `["Hold", a, 1]`, `Key::NextId` is `["NextId"]`: one readable name each. */
const name = (key) => {
  const v = native(key);
  return Array.isArray(v) ? v.join(":") : String(v);
};
const table = (pairs) => Object.fromEntries((pairs ?? []).map(([k, v]) => [name(k), native(v)]));

/** Plain data: maps and structs become objects, big integers stay BigInt. */
export function native({ type, value }) {
  if (type === "vec") return (value ?? []).map(native);
  if (type === "map") return table(value);
  if (type === "instance") return { wasm: value.wasm, storage: table(value.storage) };
  return value;
}

const PERSISTENT = 1;

/** Ledger key of persistent contract data. */
export const dataKey = (contract, key) =>
  Buffer.concat([u32(6), writeAddress(contract), writeVal(key), u32(PERSISTENT)]).toString(
    "base64",
  );
export const instanceKey = (contract) => dataKey(contract, { type: "instanceKey", value: null });

/** The value in a contract data entry, as a node. */
export function entryValue(base64) {
  const r = new Reader(Buffer.from(base64, "base64"));
  if (r.u32() !== 6 || r.u32() !== 0) throw new Error("not a contract data entry");
  readAddress(r);
  readVal(r);
  r.u32();
  const v = readVal(r);
  r.end();
  return v;
}

/** The same entry with another value (the tests plant faults with it). */
export function withEntryValue(base64, node) {
  const bytes = Buffer.from(base64, "base64");
  const old = writeVal(entryValue(base64));
  return Buffer.concat([bytes.subarray(0, bytes.length - old.length), writeVal(node)]).toString(
    "base64",
  );
}
