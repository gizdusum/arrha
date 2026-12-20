/**
 * "The hold, in your hand": one hotel hold's life as a function of time, for the landing's
 * slider. Pure, so the story's numbers are tested without a browser. An illustration: the ids
 * are made up and say so; the real records are in the ledger section.
 */
import { parseUsdc } from "../../lib/arrha/amount.ts";
import type { Amount } from "../../lib/arrha/types.ts";

/** Hours from the request (Friday 15:00) to the end of the hold (Monday 12:00). */
export const LIFE_HOURS = 69;

const START_BALANCE = parseUsdc("500");
const HELD = parseUsdc("200");
const CAPTURED = parseUsdc("140");
const RELEASED = HELD - CAPTURED;

export type EventKind = "request" | "approve" | "refused" | "capture" | "release" | "end";

export interface StoryEvent {
  at: number;
  kind: EventKind;
  /** Short line for the log, plain words. */
  text: string;
  /** A short made-up id in the shape of a transaction hash; none for the request. */
  id?: string;
}

export const EVENTS: readonly StoryEvent[] = [
  { at: 0, kind: "request", text: "Hotel Galata asks to hold 200 USDC until Mon 12:00" },
  { at: 1, kind: "approve", text: "Guest approves with a passkey: 200 held", id: "a3f1…07c2" },
  { at: 43, kind: "capture", text: "Front desk captures 140", id: "9be0…41d8" },
  { at: 44, kind: "refused", text: "61 more refused by the network: 201 of 200" },
  { at: 45, kind: "release", text: "Front desk releases the other 60", id: "5c72…e019" },
  { at: LIFE_HOURS, kind: "end", text: "The hold's time is over: nothing more can be taken" },
];

/** Stops for the step buttons, and where the arrow keys of the slider land in big jumps. */
export const STOPS = [
  { at: 0, label: "Request" },
  { at: 1, label: "Approve" },
  { at: 43, label: "Capture 140" },
  { at: 44, label: "201 of 200 refused" },
  { at: 45, label: "Release 60" },
  { at: LIFE_HOURS, label: "Hold ends" },
] as const;

export interface HoldMoment {
  /** The guest wallet: money the guest can spend, and money set aside for the hotel. */
  free: Amount;
  held: Amount;
  /** What the hotel has received. */
  merchant: Amount;
  events: StoryEvent[];
  /** One sentence for the slider's aria-valuetext and the caption. */
  summary: string;
  /** The clock at this moment, for the label. */
  clock: string;
}

const DAYS = ["Fri", "Sat", "Sun", "Mon"];

/** The clock `hours` after Friday 15:00, as "Sat 09:00". */
export function clockAt(hours: number): string {
  const total = 15 + Math.floor(hours);
  const day = DAYS[Math.min(Math.floor(total / 24), DAYS.length - 1)] ?? "Mon";
  const h = String(total % 24).padStart(2, "0");
  return `${day} ${h}:00`;
}

export function momentAt(hours: number): HoldMoment {
  const t = Math.min(Math.max(hours, 0), LIFE_HOURS);
  const events = EVENTS.filter((e) => e.at <= t);
  const has = (k: EventKind) => events.some((e) => e.kind === k);
  const clock = clockAt(t);

  if (!has("approve")) {
    return {
      free: START_BALANCE,
      held: 0n,
      merchant: 0n,
      events,
      clock,
      summary: `${clock}: the hotel asked for a hold. Nothing is reserved until the guest approves.`,
    };
  }
  if (!has("capture")) {
    return {
      free: START_BALANCE - HELD,
      held: HELD,
      merchant: 0n,
      events,
      clock,
      summary: `${clock}: 200 is held in the guest's own wallet for Hotel Galata.`,
    };
  }
  if (!has("release")) {
    return {
      free: START_BALANCE - HELD,
      held: RELEASED,
      merchant: CAPTURED,
      events,
      clock,
      summary: has("refused")
        ? `${clock}: the hotel captured 140. 61 more, 201 of the 200, was refused by the network. The other 60 is still held.`
        : `${clock}: the hotel captured 140. The other 60 is still held.`,
    };
  }
  return {
    free: START_BALANCE - CAPTURED,
    held: 0n,
    merchant: CAPTURED,
    events,
    clock,
    summary: has("end")
      ? `${clock}: the hold is over. The guest paid 140 and kept the rest.`
      : `${clock}: 60 is free again. The guest paid 140, exactly what the stay cost.`,
  };
}
