/**
 * Arrha's slogan and its supporting line, in one place: the landing's hero (the line under the
 * wordmark, its transcript and still, and the page's h1), the footer tag and the site's meta
 * description all read them, so a new slogan is one edit here.
 */
export const SLOGAN = "Pay the real amount.";

/** The line under the slogan. */
export const SLOGAN_SUPPORT = "Approve a limit once. Pay only for what you use.";

/** The site's meta description: the slogan, its line, then the plain facts. */
export const SITE_DESCRIPTION = `${SLOGAN} ${SLOGAN_SUPPORT} Card-style holds in USDC. Built on Stellar. Testnet only.`;

/**
 * The slogan word by word, for the hero's staggered entrance. The last two words (the last
 * one, for a slogan of two words or fewer) are the highlighted key.
 */
export function sloganWords(slogan: string = SLOGAN): { word: string; key: boolean }[] {
  const words = slogan.split(/\s+/).filter(Boolean);
  const keyFrom = words.length >= 3 ? words.length - 2 : words.length - 1;
  return words.map((word, i) => ({ word, key: i >= keyFrom }));
}

/** Arrha on X. */
export const X_URL = "https://x.com/arrhaapp";

/** Where to write to Arrha. */
export const CONTACT_EMAIL = "hello@arrha.app";

/** Arrha's source on GitHub. */
export const GITHUB_URL = "https://github.com/gizdusum/arrha";
