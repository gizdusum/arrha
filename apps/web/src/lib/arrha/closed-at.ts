import type { HoldRecord } from "./types.ts";

/**
 * When a closed hold closed: the time of the step that closed it. Null while it is open, and
 * when nobody knows it.
 */
export function closedAt(h: Pick<HoldRecord, "status" | "events">): string | null {
  if (h.status === "active" || h.status === "requested") return null;
  return h.events.at(-1)?.at ?? null;
}
