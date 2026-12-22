"use client";

import { useCallback, useState } from "react";
import { runAction } from "@/lib/arrha/action";
import type { HoldBackend } from "@/lib/arrha";
import { msg } from "@/lib/i18n/translate";

/**
 * State for one user action (approve, capture, release, send…). `run` is safe to call straight
 * from an event handler: it never returns a promise and never lets a failure go unseen; the
 * failure lands in `error`, which the component must render (see `ActionError`).
 */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(<T>(fn: () => Promise<T>, onSuccess?: (value: T) => void): void => {
    setBusy(true);
    setError(null);
    void runAction(async () => {
      const value = await fn();
      onSuccess?.(value);
    }).then((out) => {
      setBusy(false);
      if (!out.ok) setError(out.error);
    });
  }, []);

  return { busy, error, run };
}

/** Throws a readable error while the backend is still loading, instead of doing nothing. */
export function requireBackend(backend: HoldBackend | null): HoldBackend {
  if (!backend) throw new Error(msg("The hold service is still loading. Try again in a moment."));
  return backend;
}
