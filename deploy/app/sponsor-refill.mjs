#!/usr/bin/env node
/**
 * Keeps the testnet fee sponsor funded. When its balance is under LOW_XLM, fresh throwaway
 * accounts are funded by Friendbot (10,000 test XLM each) and merged into it, one at a time, a
 * few per run. When the account does not exist at all (a testnet reset deleted it), Friendbot funds
 * it directly first. It knows only the sponsor's public address, never its secret, and refuses any
 * network but testnet. No dependencies: the server runs it with plain Node from a systemd timer
 * (arrha-refill.timer).
 *
 * Usage: ARRHA_SPONSOR_ADDRESS=G... node sponsor-refill.mjs
 * Exit code 1 when the sponsor ends the run under ALARM_XLM.
 */
import { Buffer } from "node:buffer";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import process from "node:process";
import { pathToFileURL } from "node:url";

const HORIZON = "https://horizon-testnet.stellar.org";
const FRIENDBOT = "https://friendbot.stellar.org";
const PASSPHRASE = "Test SDF Network ; September 2015";
const LOW_XLM = 200_000;
const ALARM_XLM = 20_000;
const PER_RUN = 6;

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function crc16(bytes) {
  let crc = 0;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : crc << 1;
  }
  return crc & 0xffff;
}

/** 32-byte public key to its G... address. */
export function toAddress(key) {
  const body = Buffer.concat([Buffer.from([6 << 3]), key]);
  const sum = Buffer.alloc(2);
  sum.writeUInt16LE(crc16(body));
  let bits = "";
  for (const b of Buffer.concat([body, sum])) bits += b.toString(2).padStart(8, "0");
  return bits.replace(/.{5}/g, (x) => B32[parseInt(x, 2)]);
}

/** G... address to its 32-byte public key; throws when it is not one. */
export function fromAddress(address) {
  let bits = "";
  for (const c of address) bits += Math.max(0, B32.indexOf(c)).toString(2).padStart(5, "0");
  const raw = Buffer.from((bits.match(/.{8}/g) ?? []).map((x) => parseInt(x, 2)));
  const key = raw.subarray(1, 33);
  if (address.length !== 56 || toAddress(key) !== address) throw new Error("not a G... address");
  return key;
}

const u32 = (n) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};
const u64 = (n) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(n));
  return b;
};

/** A signed envelope (base64 XDR) that merges `key` into `destination`: one operation, no memo. */
export function mergeEnvelope(publicKey, privateKey, sequence, destination, maxTime) {
  const tx = Buffer.concat([
    ...[u32(0), publicKey, u32(1000), u64(sequence)],
    ...[u32(1), u64(0), u64(maxTime)], // time bounds
    ...[u32(0), u32(1), u32(0)], // no memo, one operation, its source is the transaction's
    ...[u32(8), u32(0), fromAddress(destination), u32(0)], // account merge
  ]);
  const network = createHash("sha256").update(PASSPHRASE).digest();
  const hash = createHash("sha256")
    .update(Buffer.concat([network, u32(2), tx]))
    .digest();
  const signature = sign(null, hash, privateKey);
  const signatures = [u32(1), publicKey.subarray(28), u32(64), signature];
  return Buffer.concat([u32(2), tx, ...signatures]).toString("base64");
}

async function getJson(url, init) {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
  return r.json();
}

/** Test XLM of an account, or null when testnet has no such account. */
async function balanceOf(address) {
  const url = `${HORIZON}/accounts/${address}`;
  const r = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
  const a = await r.json();
  return Number(a.balances.find((b) => b.asset_type === "native")?.balance ?? 0);
}

async function refillOnce(sponsor) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const key = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  await getJson(`${FRIENDBOT}?addr=${toAddress(key)}`);
  const { sequence } = await getJson(`${HORIZON}/accounts/${toAddress(key)}`);
  const maxTime = Math.floor(Date.now() / 1000) + 60;
  const tx = mergeEnvelope(key, privateKey, BigInt(sequence) + 1n, sponsor, maxTime);
  await getJson(`${HORIZON}/transactions`, { method: "POST", body: new URLSearchParams({ tx }) });
}

/** One run; the exit code. */
export async function refill(sponsor) {
  fromAddress(sponsor);
  const root = await getJson(HORIZON);
  if (root.network_passphrase !== PASSPHRASE) throw new Error("not testnet: nothing sent");
  let balance = await balanceOf(sponsor);
  if (balance === null) {
    console.log("sponsor is not on testnet (was testnet reset?): asking Friendbot to fund it");
    await getJson(`${FRIENDBOT}?addr=${sponsor}`);
    balance = (await balanceOf(sponsor)) ?? 0;
  }
  let refills = 0;
  while (balance < LOW_XLM && refills < PER_RUN) {
    try {
      await refillOnce(sponsor);
    } catch (e) {
      console.log(`refill stopped: ${e.message}`);
      break;
    }
    refills++;
    balance = (await balanceOf(sponsor)) ?? 0;
  }
  console.log(`sponsor ${Math.floor(balance)} XLM, ${refills} refills`);
  if (balance < ALARM_XLM) {
    console.error(`ALARM: sponsor under ${ALARM_XLM} XLM`);
    return 1;
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = await refill(process.env.ARRHA_SPONSOR_ADDRESS ?? "");
