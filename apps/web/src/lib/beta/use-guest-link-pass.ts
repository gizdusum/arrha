"use client";

import { useEffect, useState } from "react";

/**
 * The `&p=` guest pass for one request link (beta gate): the guest's phone opens the link
 * without a code. `undefined` while it is asked for, null when this build has no gate (or the
 * server would not give one: the link still works for anyone already unlocked).
 */
export function useGuestLinkPass(requestId: string, expiresAt: string): string | null | undefined {
  const [pass, setPass] = useState<{ key: string; value: string | null } | null>(null);
  const key = `${requestId}|${expiresAt}`;
  useEffect(() => {
    let live = true;
    fetch("/api/beta/guest-pass", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestId, expiresAt }),
    })
      .then((r) => (r.ok ? (r.json() as Promise<{ pass?: unknown }>) : { pass: null }))
      .then(
        (b) => {
          if (live) setPass({ key, value: typeof b.pass === "string" ? b.pass : null });
        },
        () => {
          if (live) setPass({ key, value: null });
        },
      );
    return () => {
      live = false;
    };
  }, [key, requestId, expiresAt]);
  return pass?.key === key ? pass.value : undefined;
}

/** The link with its guest pass, when there is one. */
export function withGuestPass(link: string, pass: string | null): string {
  return pass ? `${link}&p=${encodeURIComponent(pass)}` : link;
}
