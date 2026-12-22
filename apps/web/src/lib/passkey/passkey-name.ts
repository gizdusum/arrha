/**
 * The name a new passkey carries, as Android's and iOS's passkey sheets show it (Android QA,
 * 22 Dec): "Arrha test wallet, 22 Dec 02:14", in the device's local time. smart-account-kit
 * 0.11.1 names a passkey with our name, an em dash and `new Date().toLocaleString()` (owner rule:
 * never) and a long date. {@link plainRegistration} puts our own name back. Pure, so the node
 * test runner checks it.
 */

import { en, type T } from "../i18n/translate.ts";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const AYLAR = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const pad = (n: number) => String(n).padStart(2, "0");

/** "Arrha test wallet, 22 Dec 02:14" for `at` in local time. */
export function passkeyName(at: Date, t: T = en): string {
  const day = `${String(at.getDate())} ${(t.locale === "tr" ? AYLAR : MONTHS)[at.getMonth()] ?? ""}`;
  return t("Arrha test wallet, {day} {time}", {
    day,
    time: `${pad(at.getHours())}:${pad(at.getMinutes())}`,
  });
}

/** The kit's suffix: a dash with spaces, then its own date. */
// Built from char codes: prettier writes a dash escape back as the character (sealed-fixes.md).
const DASHES = `${String.fromCharCode(0x2013)}${String.fromCharCode(0x2014)}-`;
const KIT_SUFFIX = new RegExp(`\\s+[${DASHES}]\\s+.*$`, "u");

interface RegistrationArgs {
  optionsJSON: { user: { id: string; name: string; displayName: string } };
}

/** WebAuthn's limit on the user handle, in bytes. */
export const USER_ID_MAX_BYTES = 64;

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

/**
 * The kit's registration options with the user's name and display name set to the name we
 * gave (the kit's dash and date removed), and a fresh random user handle. The kit's handle is
 * base64url of `name:time:random`, which our readable name pushes over WebAuthn's 64 bytes
 * (testnet, 22 Dec: "User ID was not between 1 and 64 characters"). Nothing reads the handle
 * back, and the kit's was random per passkey too. Everything else is passed on unchanged.
 */
export function plainRegistration<T extends RegistrationArgs>(
  args: T,
  handle: Uint8Array = crypto.getRandomValues(new Uint8Array(16)),
): T {
  const user = args.optionsJSON.user;
  const name = user.name.replace(KIT_SUFFIX, "");
  return {
    ...args,
    optionsJSON: {
      ...args.optionsJSON,
      user: { ...user, id: base64url(handle), name, displayName: name },
    },
  };
}
