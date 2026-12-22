import { en, msg, type T } from "./i18n/translate.ts";

/**
 * Arrha's slogan and its supporting line, in one place: the landing's hero (the line under the
 * wordmark, its transcript and still, and the page's h1), the footer tag and the site's meta
 * description all read them, so a new slogan is an edit in this file and its Turkish in
 * lib/i18n/tr/landing.ts.
 */
export const SLOGAN = msg("Pay the real amount.");

/** The line under the slogan. */
export const SLOGAN_SUPPORT = msg("Approve a limit once. Pay only for what you use.");

/** The site's meta description: the slogan, its line, then the plain facts. */
export const SITE_DESCRIPTION = msg(
  "Pay the real amount. Approve a limit once. Pay only for what you use. Card-style holds in USDC. Built on Stellar. Testnet only.",
);

/**
 * The slogan word by word, for the hero's staggered entrance, with its highlighted key: "real
 * amount." In English that is the end of the sentence. Turkish ends on the verb, so there the
 * key is everything before it ("Gerçek tutarı").
 */
export function sloganWords(t: T = en): { word: string; key: boolean }[] {
  const words = t(SLOGAN).split(/\s+/).filter(Boolean);
  const last = words.length - 1;
  return words.map((word, i) => ({ word, key: t.locale === "tr" ? i < last : i >= last - 1 }));
}

/** Arrha on X. */
export const X_URL = "https://x.com/arrhaapp";

/** Where to write to Arrha. */
export const CONTACT_EMAIL = "hello@arrha.app";

/** Arrha's source on GitHub. */
export const GITHUB_URL = "https://github.com/gizdusum/arrha";
