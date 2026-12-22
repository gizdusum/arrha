import type { KeyObject } from "node:crypto";
export function toAddress(key: Uint8Array): string;
export function fromAddress(address: string): Buffer;
export function mergeEnvelope(
  publicKey: Uint8Array,
  privateKey: KeyObject,
  sequence: bigint,
  destination: string,
  maxTime: number,
): string;
