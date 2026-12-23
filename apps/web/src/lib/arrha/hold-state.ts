import type { Amount, HoldStatus } from "./types.ts";

/**
 * The hold has ended and something was charged. The chain closes "charged, then the rest
 * released" as released, and a charged hold can also run out; for people both are a charge.
 */
export function chargedAndClosed(h: { status: HoldStatus; captured: Amount }): boolean {
  return (
    h.captured > 0n &&
    (h.status === "captured" || h.status === "released" || h.status === "expired")
  );
}
