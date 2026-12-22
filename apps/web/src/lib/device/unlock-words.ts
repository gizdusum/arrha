/**
 * How a passkey is unlocked, in the words of the device in hand (beta UX phase 1: iPhone and
 * Android alike). Pure, so the node test runner can check it; `useUnlockWords` reads the browser.
 *
 * - iPhone and iPad: Face ID, saved in iCloud Keychain.
 * - Mac: Touch ID, saved in iCloud Keychain.
 * - Android: fingerprint or screen lock, saved in Google Password Manager.
 * - Anything else, and the server render: neutral words that name both.
 */
import { en, msg, type T } from "../i18n/translate.ts";

export type DevicePlatform = "ios" | "mac" | "android" | "other";

export interface UnlockWords {
  platform: DevicePlatform;
  /** For short labels: "Approve with Face ID", "Waiting for fingerprint…". */
  short: string;
  /** For sentences and buttons: msg("fingerprint or screen lock"). */
  long: string;
  /** Where the passkey is kept, one sentence. */
  savedIn: string;
  /**
   * The button's glyph: a face on iPhone, a fingerprint on Android and Mac (Touch ID), a neutral
   * lock where we cannot tell (Android QA, 22 Dec: "Approve with fingerprint" showed Face ID).
   */
  glyph: UnlockGlyph;
}

export type UnlockGlyph = "face" | "fingerprint" | "lock";

/** The platform from a user agent; `touchPoints` tells an iPad (which says "Macintosh") apart. */
export function platformOf(userAgent: string, touchPoints = 0): DevicePlatform {
  if (/Android/i.test(userAgent)) return "android";
  if (/iPhone|iPad|iPod/i.test(userAgent)) return "ios";
  if (/Macintosh/i.test(userAgent)) return touchPoints > 1 ? "ios" : "mac";
  return "other";
}

const WORDS: Record<DevicePlatform, UnlockWords> = {
  ios: {
    platform: "ios",
    short: "Face ID",
    long: "Face ID",
    savedIn: msg("Saved in your iCloud Keychain."),
    glyph: "face",
  },
  mac: {
    platform: "mac",
    short: "Touch ID",
    long: "Touch ID",
    savedIn: msg("Saved in your iCloud Keychain."),
    glyph: "fingerprint",
  },
  android: {
    platform: "android",
    short: msg("fingerprint"),
    long: msg("fingerprint or screen lock"),
    savedIn: msg("Saved in your Google Password Manager."),
    glyph: "fingerprint",
  },
  other: {
    platform: "other",
    short: msg("Face ID or fingerprint"),
    long: msg("Face ID or fingerprint"),
    savedIn: msg("Saved in your iCloud Keychain or Google Password Manager."),
    glyph: "lock",
  },
};

export function unlockWords(platform: DevicePlatform, t: T = en): UnlockWords {
  const w = WORDS[platform];
  if (t.locale === "en") return w;
  return { ...w, short: t(w.short), long: t(w.long), savedIn: t(w.savedIn) };
}

/** The neutral words: the server render, and any device we cannot tell. */
export const NEUTRAL_UNLOCK: UnlockWords = WORDS.other;
