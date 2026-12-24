/**
 * One current state on the wallet's main screen (Android QA, 22 Dec): exactly one of the
 * receipt of what the guest just did, the open request, a closed link's card, or the result of
 * the hold that closed last. Past results live in History and Closed holds; a new request
 * replaces them, and a dismissed result stays dismissed (per wallet, saved in this browser).
 * Pure, so the node test runner checks it.
 */

export type CurrentKind = "receipt" | "request" | "closed-link" | "result" | "none";

export interface ClosedResult {
  readonly id: string;
  /** ISO time it closed. */
  readonly closedAt: string;
}

/** A closed hold is shown as a result card for this long after it closed. */
export const RESULT_WINDOW_MS = 12 * 60 * 60 * 1000;

/**
 * What the main screen shows, and for a result, which hold. The receipt of the guest's own
 * answer comes first (it was just tapped), then an open request, then a closed link, then the
 * latest result not dismissed and not older than {@link RESULT_WINDOW_MS}. `request` says
 * whether the open request is on screen: also under a receipt, since the next request is
 * something to answer, not a past state. A past result never shows with either.
 */
export function pickCurrent(s: {
  receipt: boolean;
  request: boolean;
  closedLink: boolean;
  /**
   * The page's link is still opening: its request is on the way, so no past result may stand in
   * as the current state meanwhile (live, 22 Dec: "$30 charged" stayed for 15 s).
   */
  opening?: boolean;
  results: readonly ClosedResult[];
  dismissed: ReadonlySet<string>;
  now: number;
}): { kind: CurrentKind; result: string | null; request: boolean } {
  if (s.receipt) return { kind: "receipt", result: null, request: s.request };
  if (s.request) return { kind: "request", result: null, request: true };
  if (s.closedLink) return { kind: "closed-link", result: null, request: false };
  if (s.opening === true) return { kind: "none", result: null, request: false };
  const latest = s.results
    .filter(
      (h) => !s.dismissed.has(h.id) && s.now - new Date(h.closedAt).getTime() < RESULT_WINDOW_MS,
    )
    .sort((a, b) => b.closedAt.localeCompare(a.closedAt))[0];
  return latest
    ? { kind: "result", result: latest.id, request: false }
    : { kind: "none", result: null, request: false };
}

/**
 * A request nobody answered, past its end. The saved request still says "requested" then: on
 * testnet nothing closes it, so the page checks the time itself (iPhone test, 24 Dec).
 */
export function requestOver(h: { status: string; expiresAt: string }, now: number): boolean {
  return h.status === "requested" && Date.parse(h.expiresAt) <= now;
}

/** Saved dismissals per wallet: at most this many ids, newest kept. */
export const DISMISSED_MAX = 64;
export const dismissedKey = (address: string) => `arrha.wallet.dismissed.${address}`;

/** The saved ids, or none if the value is missing or not a list of strings. */
export function parseDismissed(raw: string | null): string[] {
  if (raw === null) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** `prev` with `ids` added, the oldest dropped past {@link DISMISSED_MAX}. */
export function addDismissed(prev: readonly string[], ids: readonly string[]): string[] {
  const out = [...prev.filter((x) => !ids.includes(x)), ...ids];
  return out.slice(-DISMISSED_MAX);
}
