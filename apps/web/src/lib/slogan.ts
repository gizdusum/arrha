/**
 * Arrha's slogan, in one place: the landing's hero line (under the wordmark, and its transcript
 * and still), the footer tag and the site's meta description all read it, so a new slogan is
 * one edit here.
 */
export const SLOGAN = "Authorize now, capture later, in USDC.";

/** The site's meta description: the slogan, then the plain facts. */
export const SITE_DESCRIPTION = `${SLOGAN} Card-style holds. Built on Stellar. Testnet only.`;

/**
 * The slogan in at most three phrases, broken after a comma or a full stop, for the hero's
 * staggered entrance: the last phrase is the highlighted one.
 */
export function sloganParts(slogan: string = SLOGAN): string[] {
  const parts = slogan.split(/(?<=[,.])\s+/).filter(Boolean);
  return parts.length <= 3 ? parts : [...parts.slice(0, 2), parts.slice(2).join(" ")];
}

/** Arrha on X. */
export const X_URL = "https://x.com/arrhaapp";
