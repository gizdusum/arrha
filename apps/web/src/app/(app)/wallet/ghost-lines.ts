/**
 * The status line over the wallet's placeholder while a wallet is made or found
 * (wallet-ghost.tsx): what is happening, then after 25 s a calm note that the network is slow.
 * Arri's own lines, in front of it, are in components/arri/arri-lines.ts.
 */
import { ARRI_SLOW_MS } from "../../../components/arri/arri-lines.ts";
import { msg } from "../../../lib/i18n/translate.ts";

export type GhostKind = "create" | "connect";

export const GHOST_LINES: Record<GhostKind, string> = {
  create: msg("Setting up your wallet…"),
  connect: msg("Finding your wallet…"),
};

export const GHOST_SLOW = msg("Still working. The network is slow right now. Nothing is charged.");
export const GHOST_SLOW_MS = ARRI_SLOW_MS;

/**
 * How long the wait on the network has lasted: from the moment the passkey prompt resolved,
 * never from the tap. Time in the OS passkey sheet does not count (Android QA, 22 Dec: right
 * after the PIN the slow note already showed). Null while the prompt is still open.
 */
export function ghostElapsed(since: number | null, now: number): number {
  return since === null ? 0 : Math.max(0, now - since);
}

/** The line for this much waiting: one sentence, changed at most once, so it is read out once. */
export function ghostLine(kind: GhostKind, elapsedMs: number): string {
  return elapsedMs >= GHOST_SLOW_MS ? GHOST_SLOW : GHOST_LINES[kind];
}
