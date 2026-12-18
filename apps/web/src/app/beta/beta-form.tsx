"use client";

import Link from "next/link";
import { useEffect, useId, useRef } from "react";
import { ActionError } from "@/components/ui";
import { CODE_FORMAT } from "@/lib/beta/gate.ts";
import { useBetaUnlock, type BetaPhase } from "./use-beta-unlock";

/**
 * The beta code card, in the landing's beta section and on `/beta`. The logic is in
 * use-beta-unlock.ts; this file is the look. Without a `?next=` the code opens the merchant desk.
 */
export function BetaForm() {
  const { phase, error, next, submit } = useBetaUnlock("/merchant");
  return <BetaFormView phase={phase} error={error} next={next} submit={submit} />;
}

/** The same card before the search params are read (the static render): nothing shifts. */
export function BetaFormFallback() {
  return <BetaFormView phase="loading" error={null} next="/merchant" />;
}

function BetaFormView({
  phase,
  error,
  next,
  submit,
}: {
  phase: BetaPhase;
  error: string | null;
  next: string;
  submit?: (code: string) => Promise<void>;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  // A refused code: back to the field, which was disabled while it was checked.
  useEffect(() => {
    if (error) input.current?.focus();
  }, [error]);

  if (phase === "gate-off" || phase === "unlocked") {
    return (
      <div className="beta-card" data-testid="beta-code">
        <h3>{phase === "gate-off" ? "No code needed here" : "You are in"}</h3>
        <p className="beta-copy">
          {phase === "gate-off"
            ? "This build is not gated: the demo is open."
            : "This browser already has beta access."}
        </p>
        <Link className="btn btn-primary land-cta-btn" href={next}>
          Continue
        </Link>
      </div>
    );
  }
  if (phase === "unconfigured") {
    return (
      <div className="beta-card" data-testid="beta-code">
        <h3>Beta access is not available</h3>
        <p className="beta-copy">
          Beta access is not set up on this server yet. Please try again later.
        </p>
      </div>
    );
  }

  return (
    <div className="beta-card" data-testid="beta-code">
      <h3 id={`${id}-t`}>Enter your beta code</h3>
      <p className="beta-copy">
        Use the code from your invitation. It unlocks this browser for 30 days and opens the
        merchant desk.
      </p>
      <form
        className="beta-form"
        aria-labelledby={`${id}-t`}
        onSubmit={(e) => {
          e.preventDefault();
          if (submit) void submit(input.current?.value ?? "");
        }}
      >
        <div className="beta-field">
          <label htmlFor={`${id}-code`}>Beta code</label>
          <input
            id={`${id}-code`}
            ref={input}
            name="code"
            placeholder={CODE_FORMAT}
            autoCorrect="off"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            required
            aria-invalid={error !== null}
            aria-describedby={error ? `${id}-error` : undefined}
            disabled={phase === "busy"}
          />
        </div>
        <div id={`${id}-error`}>
          <ActionError message={error} />
        </div>
        <button className="btn" type="submit" disabled={phase !== "locked"}>
          {phase === "busy" ? "Checking…" : "Unlock"}
        </button>
      </form>
    </div>
  );
}
