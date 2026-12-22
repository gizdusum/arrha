"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { Locale } from "./locale.ts";
import { en, makeT, type Dictionary, type T } from "./translate.ts";

const Context = createContext<T>(en);

/**
 * Mounted once by the root layout. The Turkish dictionary comes from the server with a Turkish
 * page only, so an English page never downloads it.
 */
export function I18nProvider({
  locale,
  dictionary,
  children,
}: {
  locale: Locale;
  dictionary: Dictionary | null;
  children: ReactNode;
}) {
  const t = useMemo(() => makeT(locale, dictionary ?? {}), [locale, dictionary]);
  return <Context value={t}>{children}</Context>;
}

/** The translator, in client components: `const t = useT(); t("Charge {amount}", { amount })`. */
export const useT = (): T => useContext(Context);
