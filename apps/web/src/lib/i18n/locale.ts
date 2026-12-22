/**
 * The two languages of the site and the app. English is the default for everyone; Turkish is a
 * choice (the TR/EN switch, or a link with `?lang=tr`, or `/tr`), kept in one cookie. The proxy
 * (src/proxy.ts) reads the choice once per request and hands it to the renderer in a header, so
 * a page is in the right language from its first byte.
 */
export type Locale = "en" | "tr";

export const LOCALE_COOKIE = "arrha-lang";
/** Set by the proxy on every rendered request; what a client sends under this name is dropped. */
export const LOCALE_HEADER = "x-arrha-lang";
export const LOCALE_PARAM = "lang";
export const LOCALE_TTL_S = 365 * 24 * 60 * 60;

export function parseLocale(value: string | null | undefined): Locale | null {
  return value === "en" || value === "tr" ? value : null;
}

/** The cookie that keeps the choice. Readable by scripts: it holds no secret. */
export function localeCookie(locale: Locale, secure: boolean): string {
  return `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=${String(LOCALE_TTL_S)}; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/** The tag `Intl` formats dates and numbers with. */
export const intlTag = (locale: Locale): string => (locale === "tr" ? "tr-TR" : "en-GB");
