/** Where the public site lives. Link previews and the sitemap need full addresses. */
export const SITE_URL = "https://arrha.app";

/** The public pages, for the sitemap. The beta door and the app behind it are not for search. */
export const PUBLIC_PAGES = [
  "/",
  "/how-it-works",
  "/use-cases",
  "/safety",
  "/developers",
  "/ledger",
  "/roadmap",
  "/faq",
  "/brand",
  "/privacy",
  "/terms",
] as const;
