"use client";

import Link from "next/link";
import { useEffect, useId, useRef } from "react";
import { ActionError, Card } from "@/components/ui";
import { CODE_FORMAT } from "@/lib/beta/gate.ts";
import { useBetaUnlock } from "./use-beta-unlock";

/** The beta code form: plain kit components; the logic is in use-beta-unlock.ts. */
export function BetaForm() {
  const { phase, error, next, submit } = useBetaUnlock();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  // A refused code: back to the field, which was disabled while it was checked.
  useEffect(() => {
    if (error) input.current?.focus();
  }, [error]);

  if (phase === "gate-off" || phase === "unlocked") {
    return (
      <Card title={phase === "gate-off" ? "No code needed here" : "You are in"}>
        <p className="muted">
          {phase === "gate-off"
            ? "This build is not gated: the demo is open."
            : "This browser already has beta access."}
        </p>
        <Link className="btn btn-primary" href={next}>
          Continue
        </Link>
      </Card>
    );
  }
  if (phase === "unconfigured") {
    return (
      <Card title="Beta access is not available">
        <p className="muted">
          Beta access is not set up on this server yet. Please try again later.
        </p>
      </Card>
    );
  }

  return (
    <Card title="Enter your beta code">
      <p className="muted">
        Arrha is in a closed beta on Stellar testnet. Use the code from your invitation; it unlocks
        this browser for 30 days.
      </p>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(input.current?.value ?? "");
        }}
      >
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
        <button className="btn btn-primary" type="submit" disabled={phase !== "locked"}>
          {phase === "busy" ? "Checking…" : "Unlock"}
        </button>
      </form>
      <div id={`${id}-error`}>
        <ActionError message={error} />
      </div>
    </Card>
  );
}
