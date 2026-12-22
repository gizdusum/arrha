"use client";

import Link from "next/link";
import { PhoneQr } from "@/components/beta/phone-qr";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { codeProblem, completeCode, tidyCode } from "@/components/beta/code-input";
import { ActionError, useMounted } from "@/components/ui";
import { useT } from "@/lib/i18n/client";
import { CODE_FORMAT } from "@/lib/beta/gate.ts";
import { useBetaUnlock, type BetaPhase } from "./use-beta-unlock";

/**
 * The beta code card, in the landing's beta section and on `/beta`. The logic is in
 * use-beta-unlock.ts; this file is the look. Without a `?next=` the code opens the beta home (/app).
 */
export function BetaForm({ primary = false }: { primary?: boolean }) {
  const { phase, error, next, submit } = useBetaUnlock("/app");
  return <BetaFormView phase={phase} error={error} next={next} submit={submit} primary={primary} />;
}

/** The same card before the search params are read (the static render): nothing shifts. */
export function BetaFormFallback({ primary = false }: { primary?: boolean }) {
  return <BetaFormView phase="loading" error={null} next="/app" primary={primary} />;
}

function BetaFormView({
  phase,
  error,
  next,
  submit,
  primary,
}: {
  phase: BetaPhase;
  error: string | null;
  next: string;
  submit?: (code: string) => Promise<void>;
  primary: boolean;
}) {
  const t = useT();
  const id = useId();
  // Until React has hydrated, the form has no submit handler, and a native submit would put
  // the code in the address bar (history, logs). So the button stays disabled until then,
  // which also blocks Enter in the field, and the field has no name to be sent under.
  const mounted = useMounted();
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  // A code of the wrong shape is said here, without asking the server.
  const [shape, setShape] = useState<string | null>(null);
  // Only an answer to a submit marks the field and takes focus. An error on load (the status
  // check refused) is said under the field but never pulls focus or scrolls the page to it.
  const [submitted, setSubmitted] = useState(false);
  const message = shape ?? error;
  const invalid = shape !== null || (submitted && error !== null);
  // A refused code: back to the field, which was disabled while it was checked.
  useEffect(() => {
    if (invalid) input.current?.focus();
  }, [invalid, message]);

  // A code typed before React took over (slow connection) is kept, not wiped by the empty state.
  useLayoutEffect(() => {
    if (input.current?.value) setValue(tidyCode(input.current.value));
  }, []);

  if (phase === "gate-off" || phase === "unlocked") {
    return (
      <div className="beta-card" data-testid="beta-code">
        <h3>{phase === "gate-off" ? t("No code needed here") : t("You are in")}</h3>
        <p className="beta-copy">
          {phase === "gate-off"
            ? t("This build is not gated: the demo is open.")
            : t("This browser already has beta access.")}
        </p>
        <Link className="btn btn-primary land-cta-btn" href={next}>
          {t("Continue")}
        </Link>
        {phase === "unlocked" ? <PhoneQr /> : null}
      </div>
    );
  }
  if (phase === "unconfigured") {
    return (
      <div className="beta-card" data-testid="beta-code">
        <h3>{t("Beta access is not available")}</h3>
        <p className="beta-copy">
          {t("Beta access is not set up on this server yet. Please try again later.")}
        </p>
      </div>
    );
  }

  return (
    <div className="beta-card" data-testid="beta-code">
      <h3 id={`${id}-t`}>{t("Enter your beta code")}</h3>
      <p className="beta-copy">
        {t(
          "Use the code from your invitation. It unlocks this browser for 30 days and opens the beta home.",
        )}
      </p>
      <form
        className="beta-form"
        aria-labelledby={`${id}-t`}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const problem = codeProblem(value, t);
          setShape(problem);
          setSubmitted(true);
          if (problem) return;
          const code = completeCode(value);
          setValue(code);
          if (submit) void submit(code);
        }}
      >
        <div className="beta-field">
          <label htmlFor={`${id}-code`}>{t("Beta code")}</label>
          <input
            id={`${id}-code`}
            ref={input}
            className="beta-code-input"
            value={value}
            onChange={(e) => {
              setValue(tidyCode(e.target.value));
              setShape(null);
            }}
            placeholder={CODE_FORMAT}
            inputMode="text"
            enterKeyHint="go"
            autoCorrect="off"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            required
            aria-invalid={invalid}
            aria-describedby={message ? `${id}-hint ${id}-error` : `${id}-hint`}
            disabled={phase === "busy"}
          />
          <p id={`${id}-hint`} className="beta-hint">
            {t("ARRHA- and 6 letters or digits. Pasting the whole line from the invitation works.")}
          </p>
        </div>
        <div id={`${id}-error`}>
          <ActionError message={message} />
        </div>
        <button
          className={primary ? "btn btn-primary" : "btn"}
          type="submit"
          disabled={!mounted || (phase !== "locked" && phase !== "loading")}
        >
          {phase === "busy" ? t("Checking…") : t("Unlock")}
        </button>
      </form>
    </div>
  );
}
