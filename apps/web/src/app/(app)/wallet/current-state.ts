/**
 * One current state on the wallet's main screen (Android QA, 22 Dec): exactly one of the
 * receipt of what the guest just did, the open request, a closed link's card, or the result of
 * the hold that closed last. Past results live in History and Closed holds; a new request
 * replaces them, and a dismissed result stays dismissed (per wallet, saved in this browser).
 * Pure, so the node test runner checks it.
 */
import { settledBy } from "../../../lib/arrha/sent.ts";

export type CurrentKind = "receipt" | "request" | "closed-link" | "result" | "none";

export interface ClosedResult {
  readonly id: string;
  /** ISO time it closed, or null when nobody knows it. */
  readonly closedAt: string | null;
  /** When this browser first saw it closed (ms), or null before that is saved. */
  readonly seenAt: number | null;
}

/**
 * A closed hold is shown as a result card for this long after this browser first saw it closed,
 * so a guest who opens the phone the morning after still reads what was charged (Android test,
 * 24 Dec: the window ran from the approval, so a hold of a night or more never showed it).
 */
export const RESULT_WINDOW_MS = 12 * 60 * 60 * 1000;
/** On a browser that never saw it before, a hold closed longer ago than this is history. */
export const RESULT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function stillNews(h: ClosedResult, now: number): boolean {
  if (h.seenAt !== null && now - h.seenAt >= RESULT_WINDOW_MS) return false;
  return h.closedAt === null || now - Date.parse(h.closedAt) < RESULT_MAX_AGE_MS;
}

/**
 * What the main screen shows, and for a result, which hold. The receipt of the guest's own
 * answer comes first (it was just tapped), then an open request, then a closed link, then the
 * latest result not dismissed that is still news ({@link RESULT_WINDOW_MS}). `request` says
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
    .filter((h) => !s.dismissed.has(h.id) && stillNews(h, s.now))
    // A hold whose close nobody dated never stands before one that has a time.
    .sort((a, b) => (b.closedAt ?? "").localeCompare(a.closedAt ?? ""))[0];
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

/** The request being approved; `lostAt` (ms) once its answer was lost on the way. */
export interface Approving {
  readonly id: string;
  readonly lostAt: number | null;
}

/**
 * What stays of an approval that ended without one: nothing after a refusal or a cancelled
 * prompt, and the wait for the chain when it may have been sent. Read late enough, the chain
 * settles that too.
 */
export function approvingAfter(
  id: string,
  lostAt: number | null,
  readAt: number | null,
): Approving | null {
  return lostAt === null || settledBy(lostAt, readAt) ? null : { id, lostAt };
}

/** A request that ran out leaves the screen, but never from under an approval under way. */
export function requestLeaves(
  h: { id: string; status: string; expiresAt: string },
  now: number,
  approving: Approving | null,
): boolean {
  return requestOver(h, now) && h.id !== approving?.id;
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

/** When this browser first saw each closed hold closed (ms), per wallet. */
export const closedSeenKey = (address: string) => `arrha.wallet.closed-seen.${address}`;

/** The saved times, or none if the value is missing or not a map of numbers. */
export function parseClosedSeen(raw: string | null): Readonly<Record<string, number>> {
  if (raw === null) return {};
  try {
    const v: unknown = JSON.parse(raw);
    if (typeof v !== "object" || v === null || Array.isArray(v)) return {};
    return Object.fromEntries(
      Object.entries(v).filter((e): e is [string, number] => Number.isFinite(e[1])),
    );
  } catch {
    return {};
  }
}

/** `prev` with `ids` first seen closed `at`; the same object when nothing is new. */
export function addClosedSeen(
  prev: Readonly<Record<string, number>>,
  ids: readonly string[],
  at: number,
): Readonly<Record<string, number>> {
  const fresh = ids.filter((id) => prev[id] === undefined);
  return fresh.length === 0
    ? prev
    : { ...prev, ...Object.fromEntries(fresh.map((id) => [id, at])) };
}
