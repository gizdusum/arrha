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

export interface TimeOptions {
  /** Append the short zone name, for deadlines. */
  zone?: boolean;
  /** "Now", for the year check. Tests pin it; the UI leaves it out. */
  now?: Date;
  /** IANA zone. Tests pin it; the UI leaves it out and uses the reader's zone. */
  timeZone?: string;
}

const LOCALE = "en-GB";

function yearIn(date: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat(LOCALE, { year: "numeric", timeZone }).format(date);
}

function toDate(at: string | number | Date): Date {
  return at instanceof Date ? at : new Date(at);
}

/** "21 Dec, 10:00", "3 Jan 2027, 10:00", or with `zone` "21 Dec, 10:00 GMT+3". */
export function formatDateTime(at: string | number | Date, opts: TimeOptions = {}): string {
  const date = toDate(at);
  if (Number.isNaN(date.getTime())) return "";
  const { zone = false, now = new Date(), timeZone } = opts;
  const otherYear = yearIn(date, timeZone) !== yearIn(now, timeZone);
  return new Intl.DateTimeFormat(LOCALE, {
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
export function formatTime(at: string | number | Date, opts: Pick<TimeOptions, "timeZone"> = {}) {
  const date = toDate(at);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(LOCALE, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: opts.timeZone,
  }).format(date);
}
