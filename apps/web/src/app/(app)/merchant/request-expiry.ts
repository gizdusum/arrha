/**
 * How long a new request asks the guest to hold, as the desk's buttons offer it.
 *
 * Bug fixed here (20 Dec 2026): on iPhone Safari the desk picked "1 hour (demo)" in a
 * controlled `<select>`, but the request went out with "1 night" (on-chain `valid_until` 13805
 * ledgers ahead, 24 h at 6.25 s a ledger). The iOS picker wheel passes the middle option on its
 * way from the default to the top one, and React re-applying the controlled value while the
 * wheel is open can leave the last pick uncommitted. The form now uses radio buttons (one tap,
 * no picker) and reads the choice from the form itself at submit, never from a copy in state.
 * An unknown choice is refused, never replaced by a default.
 */
import { msg } from "../../../lib/i18n/translate.ts";

const HOUR = 3_600_000;
const NIGHT = 24 * HOUR;

export const EXPIRY_OPTIONS = [
  { id: "1h", label: msg("1 hour (demo)"), ms: HOUR },
  { id: "1n", label: msg("1 night"), ms: NIGHT },
  { id: "3n", label: msg("3 nights"), ms: 3 * NIGHT },
  { id: "7n", label: msg("7 nights"), ms: 7 * NIGHT },
] as const;

export type ExpiryId = (typeof EXPIRY_OPTIONS)[number]["id"];

/** A beta run is a demo: the short hold frees the guest's test USDC the same hour. */
export const DEFAULT_EXPIRY: ExpiryId = "1h";

/** The request's end for the chosen option; throws on anything the buttons do not offer. */
export function expiresAtFor(choice: FormDataEntryValue | null, now: Date): Date {
  const option = EXPIRY_OPTIONS.find((o) => o.id === choice);
  if (!option) throw new Error(msg("Choose how long to hold the money"));
  return new Date(now.getTime() + option.ms);
}
