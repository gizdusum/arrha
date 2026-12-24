/**
 * The guided demo (beta UX phase 2): one story, Hotel Galata, Room 204, hold $200, charge $140,
 * $60 back. One person plays the front desk and the guest. Pure TypeScript so the node test
 * runner checks it; the pages read and write it through `story-store.ts`.
 *
 * Nothing here moves money or fakes chain state: the story only remembers which real hold it
 * follows, and reads where that hold stands to say whose turn it is.
 */
import type { HoldRecord, HoldStatus } from "../arrha/types.ts";
import { msg } from "../i18n/translate.ts";

/** How the story ends: the desk charges $140, or a real short hold runs out with no charge. */
export type StoryEnding = "charge" | "expiry";

export interface StoryState {
  v: 1;
  /** The real hold the story follows; null until the desk asks for it. */
  holdId: string | null;
  /** The wallet link's query (without "?"), for the switch to the guest. */
  query: string | null;
  ending: StoryEnding;
  /** The guest pressed "Finish the story". */
  finished: boolean;
}

export const STORY_AMOUNT = 200;
export const STORY_CHARGE = 140;
export const STORY_OVERCHARGE = 201;
/** The expiry ending: a real hold this short, so it ends while you watch. */
export const EXPIRY_ENDING_MS = 3 * 60_000;

export type Role = "desk" | "guest";

/** One screen of the story: its step (0 start, 1 to 4, 5 complete), whose turn, and what shows. */
export interface StoryView {
  step: 0 | 1 | 2 | 3 | 4 | 5;
  role: Role | null;
  screen:
    | "intro"
    | "ask"
    | "loading"
    | "waiting"
    | "charge"
    | "charged"
    | "expiring"
    | "expired"
    | "declined"
    | "unanswered"
    | "approve"
    | "approved"
    | "result"
    | "done";
}

const CLOSED: ReadonlySet<HoldStatus> = new Set(["captured", "released", "expired"]);

/** What the desk's screen needs of the live hold. */
export type StoryHold = Pick<HoldRecord, "status" | "ruleId" | "expiresAt" | "pending">;

/**
 * Whether the request ran out with no answer: nothing was held. Not while an approval from this
 * browser may still land. On testnet nothing closes such a request, so the clock does (Android
 * retest, 24 Dec: the desk waited for ever).
 */
function unansweredRequest(hold: StoryHold, now: number): boolean {
  if (hold.status === "expired") return hold.ruleId === null;
  return hold.status === "requested" && !hold.pending && Date.parse(hold.expiresAt) <= now;
}

/**
 * The front desk's screen, from the story and the live hold (null: not loaded). `unread`: the
 * page was opened on a story whose hold it has not read yet, so it says nothing about it.
 */
export function deskView(
  story: StoryState | null,
  hold: StoryHold | null,
  now: number,
  unread = false,
): StoryView {
  const status = hold?.status ?? null;
  if (!story) return { step: 0, role: null, screen: "intro" };
  if (story.finished) return { step: 5, role: null, screen: "done" };
  if (!story.holdId) return { step: 1, role: "desk", screen: "ask" };
  if (!hold && unread) return { step: 0, role: null, screen: "loading" };
  if (status === "declined" || status === "cancelled") {
    return { step: 2, role: null, screen: "declined" };
  }
  if (hold && unansweredRequest(hold, now)) return { step: 2, role: null, screen: "unanswered" };
  if (status === "active") {
    return story.ending === "expiry"
      ? { step: 3, role: "desk", screen: "expiring" }
      : { step: 3, role: "desk", screen: "charge" };
  }
  if (status !== null && CLOSED.has(status)) {
    return status === "expired"
      ? { step: 3, role: "desk", screen: "expired" }
      : { step: 3, role: "desk", screen: "charged" };
  }
  return { step: 1, role: "desk", screen: "waiting" };
}

/** The guest's screen on the wallet, for the story's own hold only. */
export function guestView(status: HoldStatus): StoryView {
  if (status === "requested") return { step: 2, role: "guest", screen: "approve" };
  if (status === "active") return { step: 2, role: "guest", screen: "approved" };
  if (CLOSED.has(status)) return { step: 4, role: "guest", screen: "result" };
  return { step: 2, role: "guest", screen: "declined" };
}

/** English; shown through `t()`. */
export const STEP_TEXT: Record<1 | 2 | 3 | 4, string> = {
  1: msg("Ask for a hold"),
  2: msg("Approve it"),
  3: msg("Charge the stay"),
  4: msg("See what came back"),
};

/** Reads a stored story; anything else (old shape, garbage) is no story. */
export function parseStory(raw: string | null): StoryState | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as Partial<StoryState>;
    if (s.v !== 1) return null;
    if (s.ending !== "charge" && s.ending !== "expiry") return null;
    return {
      v: 1,
      holdId: typeof s.holdId === "string" ? s.holdId : null,
      query: typeof s.query === "string" ? s.query : null,
      ending: s.ending,
      finished: s.finished === true,
    };
  } catch {
    return null;
  }
}

export function newStory(ending: StoryEnding = "charge"): StoryState {
  return { v: 1, holdId: null, query: null, ending, finished: false };
}
