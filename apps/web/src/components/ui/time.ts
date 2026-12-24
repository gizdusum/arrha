/**
 * The app's one date and time format (audit A2-06, G-07), without React so the node test runner
 * can check it (models.test.ts). Every date in the UI comes from here: receipts, desk rows, the
 * share card, chain details and the guest wallet.
 *
 * - 24-hour, en-GB, in the reader's own time zone: "21 Dec, 10:00".
 * - The year only when it is not the current year: "3 Jan 2027, 10:00".
 * - The zone only where an absolute deadline is the main information (approval terms, chain
 *   details): "21 Dec, 10:00 GMT+3". A judge in another zone can then tell when a hold ends.
 */

import { intlTag } from "../../lib/i18n/locale.ts";
import { en, type T } from "../../lib/i18n/translate.ts";

export interface TimeOptions {
  /** The reader's translator: `t` from `useT()` or `getT()`. English without it. */
  t?: T;
  /** Append the short zone name, for deadlines. */
  zone?: boolean;
  /** "Now", for the year check. Tests pin it; the UI leaves it out. */
  now?: Date;
  /** IANA zone. Tests pin it; the UI leaves it out and uses the reader's zone. */
  timeZone?: string;
}

function yearIn(date: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-GB", { year: "numeric", timeZone }).format(date);
}

function toDate(at: string | number | Date): Date {
  return at instanceof Date ? at : new Date(at);
}

/** "21 Dec, 10:00", "3 Jan 2027, 10:00", or with `zone` "21 Dec, 10:00 GMT+3". */
export function formatDateTime(at: string | number | Date, opts: TimeOptions = {}): string {
  const date = toDate(at);
  if (Number.isNaN(date.getTime())) return "";
  const { zone = false, now = new Date(), timeZone, t = en } = opts;
  const otherYear = yearIn(date, timeZone) !== yearIn(now, timeZone);
  return new Intl.DateTimeFormat(intlTag(t.locale), {
    day: "numeric",
    month: "short",
    year: otherYear ? "numeric" : undefined,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
    timeZoneName: zone ? "shortOffset" : undefined,
  }).format(date);
}

/** A deadline: always with the zone. "21 Dec, 10:00 GMT+3". */
export function formatDeadline(at: string | number | Date, opts: Omit<TimeOptions, "zone"> = {}) {
  return formatDateTime(at, { ...opts, zone: true });
}

/** The time of day alone, for receipts and "Updated at": "22:24". */
export function formatTime(
  at: string | number | Date,
  opts: Pick<TimeOptions, "timeZone" | "t"> = {},
) {
  const date = toDate(at);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(intlTag((opts.t ?? en).locale), {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: opts.timeZone,
  }).format(date);
}

/** The calendar day of `date` in `timeZone`, as "2026-12-20", for "today"/"tomorrow". */
function dayKey(date: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone,
  }).format(date);
}

/**
 * When a hold ends, in words a guest reads at a glance: "Ends today at 17:20", "Ends tomorrow
 * at 09:00", "Ends Tue 23 Dec at 14:00" (year added when it is another year). Once past, "Ended at
 * 16:00", with the day too when that was not today.
 */
export function formatEnds(
  at: string | number | Date,
  opts: Pick<TimeOptions, "now" | "timeZone" | "t"> = {},
): string {
  const date = toDate(at);
  if (Number.isNaN(date.getTime())) return "";
  const { now = new Date(), timeZone, t = en } = opts;
  const time = formatTime(date, { t, ...(timeZone ? { timeZone } : {}) });
  const past = date.getTime() <= now.getTime();
  const day = dayKey(date, timeZone);
  if (day === dayKey(now, timeZone)) {
    return t(past ? "Ended at {time}" : "Ends today at {time}", { time });
  }
  if (!past && day === dayKey(new Date(now.getTime() + 86_400_000), timeZone)) {
    return t("Ends tomorrow at {time}", { time });
  }
  const otherYear = yearIn(date, timeZone) !== yearIn(now, timeZone);
  const label = new Intl.DateTimeFormat(intlTag(t.locale), {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: otherYear ? "numeric" : undefined,
    timeZone,
  }).format(date);
  return t(past ? "Ended {day} at {time}" : "Ends {day} at {time}", {
    day: label.replace(/,/g, ""),
    time,
  });
}
