"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { safeNext } from "@/lib/beta/gate.ts";

/** Where the form is. `gate-off`: this build has no beta gate; `unconfigured`: on but not set up. */
export type BetaPhase = "loading" | "locked" | "busy" | "unlocked" | "gate-off" | "unconfigured";

/**
 * The beta code page's logic, apart from its look (TASARIM restyles beta-form.tsx). Reads the
 * gate's status, submits a code to `/api/beta/unlock`, and on success goes to `next` (a path
 * on this site only) with a full page load, so the server sees the new cookie.
 */
export function useBetaUnlock() {
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [phase, setPhase] = useState<BetaPhase>("loading");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/beta/status", { cache: "no-store" })
      .then(
        (r) => r.json() as Promise<{ gate?: boolean; unlocked?: boolean; configured?: boolean }>,
      )
      .then(
        (s) => {
          if (!live) return;
          if (s.gate !== true) setPhase("gate-off");
          else if (s.configured === false) setPhase("unconfigured");
          else setPhase(s.unlocked === true ? "unlocked" : "locked");
        },
        () => {
          if (live) setPhase("locked");
        },
      );
    return () => {
      live = false;
    };
  }, []);

  const submit = useCallback(
    async (code: string) => {
      if (code.trim() === "") {
        setError("Enter your beta code.");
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
          setPhase("unlocked");
          window.location.assign(next);
          return;
        }
        const body = (await res.json().catch(() => ({}))) as { error?: unknown };
        setError(
          typeof body.error === "string" ? body.error : "That did not work. Try again in a moment.",
        );
      } catch {
        setError("The server did not answer. Check your connection and try again.");
      }
      setPhase("locked");
    },
    [next],
  );

  return { phase, error, next, submit };
}
