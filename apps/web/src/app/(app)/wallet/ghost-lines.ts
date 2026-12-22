/**
 * What Arri says while a wallet is made or found (wallet-ghost.tsx): one short line per 4 s, the
 * last one held, then after 25 s a calm note that the network is slow and nothing is charged.
 */
export type GhostKind = "create" | "connect";

export const GHOST_LINES: Record<GhostKind, readonly string[]> = {
  create: ["Arri is setting up your wallet…", "Building your wallet. Hang tight!", "Almost there…"],
  connect: ["Arri is finding your wallet…", "Checking that it is yours…", "Almost there…"],
};

export const GHOST_SLOW = "Still working. The network is slow right now. Nothing is charged.";
export const GHOST_STEP_MS = 4_000;
export const GHOST_SLOW_MS = 25_000;

/**
 * How long Arri has been waiting on the network: from the moment the passkey prompt resolved,
 * never from the tap. Time in the OS passkey sheet does not count (Android QA, 22 Dec: right
 * after the PIN the slow note already showed). Null while the prompt is still open.
 */
export function ghostElapsed(since: number | null, now: number): number {
  return since === null ? 0 : Math.max(0, now - since);
}

/** The line for this much waiting: one line per 4 s, the last one held, then the slow note. */
export function ghostLine(kind: GhostKind, elapsedMs: number): string {
  if (elapsedMs >= GHOST_SLOW_MS) return GHOST_SLOW;
  const lines = GHOST_LINES[kind];
  const i = Math.min(Math.floor(elapsedMs / GHOST_STEP_MS), lines.length - 1);
  return lines[i] ?? lines[0] ?? "";
}
