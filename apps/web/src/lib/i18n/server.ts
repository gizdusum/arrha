import { cookies, headers } from "next/headers";
import { cache } from "react";
import { LOCALE_COOKIE, LOCALE_HEADER, parseLocale, type Locale } from "./locale.ts";
import { TR } from "./tr/index.ts";
import { en, makeT, type T } from "./translate.ts";

/** This request's language: the proxy's header, else the cookie, else English. */
export const getLocale = cache(async (): Promise<Locale> => {
  const sent = parseLocale((await headers()).get(LOCALE_HEADER));
  return sent ?? parseLocale((await cookies()).get(LOCALE_COOKIE)?.value) ?? "en";
});

const tr = makeT("tr", TR);

/** The translator, in server components: `const t = await getT();`. */
export async function getT(): Promise<T> {
  return (await getLocale()) === "tr" ? tr : en;
}
