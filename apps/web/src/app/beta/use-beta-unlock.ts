"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useT } from "@/lib/i18n/client";
import { msg } from "@/lib/i18n/translate";
import { safeNext } from "@/lib/beta/gate.ts";

/** Where the form is. `gate-off`: this build has no beta gate; `unconfigured`: on but not set up. */
export type BetaPhase =
  | "loading"
  | "locked"
  | "busy"
  /** The code was accepted: the door opens, then the page goes to `next`. */
  | "opening"
  | "unlocked"
  | "gate-off"
  | "unconfigured";

/**
 * The beta code page's logic, apart from its look (TASARIM restyles beta-form.tsx). Reads the
 * gate's status, submits a code to `/api/beta/unlock`, and on success goes to `next` (a path
 * on this site only, else `fallback`) with a full page load, so the server sees the new cookie.
 * `openMs`: how long the door's opening plays before that (0 for the plain form).
 */
export function useBetaUnlock(fallback = "/", openMs = 0) {
  const t = useT();
  const params = useSearchParams();
  const next = safeNext(params.get("next") ?? fallback);
  const [phase, setPhase] = useState<BetaPhase>("loading");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/beta/status", { cache: "no-store" })
      .then(async (r) => {
        // A refusal (nginx answering 403, a proxy error page) is an error, not "locked".
        if (!r.ok) throw new Error(`status ${String(r.status)}`);
        return (await r.json()) as { gate?: unknown; unlocked?: unknown; configured?: unknown };
      })
      .then(
        (s) => {
          if (!live) return;
          if (s.gate !== true) setPhase("gate-off");
          else if (s.configured === false) setPhase("unconfigured");
          else setPhase(s.unlocked === true ? "unlocked" : "locked");
        },
        () => {
          if (!live) return;
          // The code can still be entered; say why this browser may look locked.
          setPhase("locked");
          setError(
            msg(
              "Could not check whether this browser already has beta access. Enter your code, or reload to try again.",
            ),
          );
        },
      );
    return () => {
      live = false;
    };
  }, []);

  const submit = useCallback(
    async (code: string) => {
      if (code.trim() === "") {
        setError(msg("Enter your beta code."));
        return;
      }
      setPhase("busy");
      setError(null);
      try {
        const res = await fetch("/api/beta/unlock", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ code }),
        });
        if (res.ok) {
          // The door's opening plays only after the server said yes; reduced motion goes at once.
          const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          const wait = reduced || document.hidden ? 0 : openMs;
          setPhase(wait > 0 ? "opening" : "unlocked");
          window.setTimeout(() => window.location.assign(next), wait);
          return;
        }
        const body = (await res.json().catch(() => ({}))) as { error?: unknown };
        setError(
          typeof body.error === "string"
            ? body.error
            : msg("That did not work. Try again in a moment."),
        );
      } catch {
        setError(msg("The server did not answer. Check your connection and try again."));
      }
      setPhase("locked");
    },
    [next, openMs],
  );

  // Kept in English (the server answers in English) and translated here, once.
  return { phase, error: error === null ? null : t.message(error), next, submit };
}
