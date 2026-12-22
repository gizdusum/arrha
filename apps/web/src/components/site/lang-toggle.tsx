"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { useT } from "@/lib/i18n/client.tsx";
import { localeCookie, type Locale } from "@/lib/i18n/locale.ts";
import { motionAllowed } from "@/lib/motion/pause";

const NAMES: Record<Locale, string> = { en: "Switch to English", tr: "Türkçeye geç" };

/**
 * English and Turkish, beside the theme button: two letters-only cells with a lit one, and a
 * thin yellow scan line that runs down the page while it changes. The page is rendered again on
 * the server in the other language; nothing typed or open on it is lost. The button's name is
 * in the language it leads to, so the person who needs it can read it.
 */
export function LangToggle({ className = "" }: { className?: string }) {
  const router = useRouter();
  const { locale } = useT();
  const [pending, start] = useTransition();
  const scan = useRef<HTMLElement | null>(null);
  const next: Locale = locale === "tr" ? "en" : "tr";

  useEffect(() => {
    if (pending) return;
    const line = scan.current;
    scan.current = null;
    if (!line) return;
    // The new words are in: the line leaves and the page is still again.
    line.dataset.done = "";
    const gone = window.setTimeout(() => line.remove(), 420);
    return () => {
      window.clearTimeout(gone);
      line.remove();
    };
  }, [pending]);

  return (
    <button
      type="button"
      className={`lang-toggle ${className}`.trim()}
      data-testid="lang-toggle"
      data-lang-now={locale}
      lang={next}
      aria-label={NAMES[next]}
      title={NAMES[next]}
      aria-busy={pending}
      onClick={() => {
        if (pending) return;
        document.cookie = localeCookie(next, window.location.protocol === "https:");
        if (motionAllowed()) {
          const line = document.createElement("div");
          line.className = "lang-scan";
          line.setAttribute("aria-hidden", "true");
          document.body.append(line);
          scan.current = line;
        }
        start(() => {
          // A `?lang=` in the address would win over the cookie on the next reload.
          const url = new URL(window.location.href);
          if (url.searchParams.has("lang")) {
            url.searchParams.delete("lang");
            window.history.replaceState(null, "", url);
          }
          router.refresh();
        });
      }}
    >
      <span className="lang-cell" data-on={locale === "en" ? "" : undefined} aria-hidden="true">
        EN
      </span>
      <span className="lang-cell" data-on={locale === "tr" ? "" : undefined} aria-hidden="true">
        TR
      </span>
    </button>
  );
}
