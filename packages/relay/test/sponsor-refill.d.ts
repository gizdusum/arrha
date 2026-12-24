/** Types of the dependency-free server script `deploy/app/sponsor-refill.mjs`. */
declare module "*/sponsor-refill.mjs" {
  import type { KeyObject } from "node:crypto";
  export function toAddress(key: Uint8Array): string;
  export function refill(sponsor: string): Promise<number>;
  export function mergeEnvelope(
    publicKey: Uint8Array,
    privateKey: KeyObject,
    sequence: bigint,
    destination: string,
    maxTime: number,
  ): string;
}
