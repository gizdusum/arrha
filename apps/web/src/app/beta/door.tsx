"use client";

import Link from "next/link";
import { PhoneQr } from "@/components/beta/phone-qr";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Arri } from "@/components/arri/arri";
import { Mark } from "@/components/brand/mark";
import { codeProblem, completeCode, tidyCode } from "@/components/beta/code-input";
import { ActionError, useMounted } from "@/components/ui";
import { useT } from "@/lib/i18n/client";
import { CODE_FORMAT, CODE_LENGTH, CODE_PREFIX } from "@/lib/beta/gate.ts";
import { useBetaUnlock } from "./use-beta-unlock";

/** How long the opening plays before the beta home loads (design/v4/door-beta: 780 ms). */
const OPEN_MS = 780;

/** The six characters after the prefix, as the slots show them. */
function suffixOf(value: string): string {
  const v = value.startsWith(CODE_PREFIX) ? value.slice(CODE_PREFIX.length) : value;
  return /^ARRHA$/.test(v) ? "" : v.replace(/[^A-Z0-9]/g, "").slice(0, CODE_LENGTH);
}

/**
 * The door (design/v4/door-beta). Arri waits under a stone arch over the night water; the
 * code goes into one ordinary text field, shown in six slots. The server decides
 * (`/api/beta/unlock`, use-beta-unlock.ts); only after its yes does the seal press, the leaves
 * part and the light grow, and the beta home loads. A wrong code gets a written answer and a
 * small shake. The code is never in the URL: the field has no name, the form never submits
 * natively, and the button stays disabled until React has hydrated.
 */
export function Door() {
  const t = useT();
  const { phase, error, next, submit } = useBetaUnlock("/app", OPEN_MS);
  const mounted = useMounted();
  const input = useRef<HTMLInputElement>(null);
  const arch = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const [value, setValue] = useState("");
  const [shape, setShape] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  // Arri greets once when the arch is on screen; a refusal shakes it.
  const [greet, setGreet] = useState(false);
  const [visible, setVisible] = useState(false);
  const message = shape ?? error;
  const invalid = shape !== null || (submitted && error !== null);
  const opening = phase === "opening";

  useEffect(() => {
    const el = arch.current;
    if (!el) return;
    let greeted = false;
    const io = new IntersectionObserver(([e]) => {
      const on = (e?.isIntersecting ?? false) && !document.hidden;
      setVisible(on);
      if (on && !greeted) {
        greeted = true;
        setGreet(true);
      }
    });
    io.observe(el);
    const onVisibility = () => {
      if (document.hidden) setVisible(false);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  // A code typed before React took over (slow connection) is kept, not wiped by the empty state.
  useLayoutEffect(() => {
    if (input.current?.value) setValue(tidyCode(input.current.value));
  }, []);

  useEffect(() => {
    if (invalid) input.current?.focus();
  }, [invalid, message]);

  // Once the server says yes, focus moves to the answer while the door opens (never the page).
  useEffect(() => {
    if (opening) status.current?.focus();
  }, [opening]);

  const suffix = opening ? "••••••" : suffixOf(value);
  const slots = Array.from({ length: CODE_LENGTH }, (_, i) => suffix[i] ?? null);
  const entering = phase === "locked" || phase === "loading" || phase === "busy" || opening;

  return (
    <div
      className={`door${visible ? " is-visible" : ""}`}
      data-testid="door"
      data-phase={phase}
      data-unlocked={opening ? "" : undefined}
    >
      <div
        className="door-arch"
        ref={arch}
        aria-hidden="true"
        data-arri={invalid ? "refusing" : greet ? "greeting" : undefined}
        data-unlocked={opening ? "" : undefined}
      >
        <picture className="door-stone">
          <source media="(max-width: 700px)" srcSet="/door/arch-mobile.webp" />
          <img src="/door/arch.webp" width={1000} height={1250} alt="" fetchPriority="high" />
        </picture>
        <div className="door-opening">
          <span className="door-leaf" />
          <span className="door-leaf" />
        </div>
        <span className="door-threshold" />
        <div className="door-seal">
          <Mark size={24} />
        </div>
        <div className="door-arri" onAnimationEnd={() => setGreet(false)}>
          {invalid ? (
            <Arri state="refusing" size={168} look="pointer" />
          ) : (
            <Arri mode="greeting" size={168} look="pointer" />
          )}
        </div>
      </div>

      <section className="door-side" aria-labelledby="door-title">
        <div className="door-intro">
          <p className="door-kicker">{t("Closed beta · Stellar testnet")}</p>
          <h1 id="door-title">{t("Enter the beta.")}</h1>
          <p>{t("Try an Arrha hold from the front desk and the guest wallet, with test USDC.")}</p>
          {/* Turkish page only (owner's rule): what this is not, said before the code field. */}
          {t.locale === "tr" ? (
            <p className="door-notice">
              {t(
                "A technology demo on a test network, with test money. Not a payment service offered in Türkiye.",
              )}
            </p>
          ) : null}
        </div>

        {entering ? (
          <form
            className="door-form"
            aria-labelledby="door-title"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (phase !== "locked" && phase !== "loading") return;
              const problem = codeProblem(value, t);
              setShape(problem);
              setSubmitted(true);
              if (problem) return;
              const code = completeCode(value);
              setValue(code);
              void submit(code);
            }}
          >
            <label htmlFor="door-code">{t("Beta code")}</label>
            <div className="door-keyway" data-invalid={invalid ? "" : undefined}>
              <span className="door-lock" aria-hidden="true">
                <Mark size={18} />
              </span>
              <span className="door-prefix" aria-hidden="true">
                {CODE_PREFIX}
              </span>
              <span className="door-slots" aria-hidden="true">
                {slots.map((c, i) => (
                  <span key={i} data-empty={c === null ? "" : undefined}>
                    {c ?? "·"}
                  </span>
                ))}
              </span>
              <input
                id="door-code"
                ref={input}
                value={opening ? "" : value}
                onChange={(e) => {
                  setValue(tidyCode(e.target.value));
                  setShape(null);
                  setGreet(false);
                }}
                placeholder={CODE_FORMAT}
                inputMode="text"
                enterKeyHint="go"
                autoCorrect="off"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={40}
                required
                aria-invalid={invalid}
                aria-describedby={message ? "door-hint door-error" : "door-hint"}
                // Read-only, not disabled, while the server checks and the door opens, so focus
                // never drops to the page.
                readOnly={phase === "busy" || opening}
                aria-busy={phase === "busy"}
              />
            </div>
            <p id="door-hint" className="door-hint">
              {t("Enter or paste the code from your invitation. Pasting the whole line works.")}
            </p>
            <div id="door-error" className="door-feedback">
              {opening ? (
                <p className="door-ok" role="status" tabIndex={-1} ref={status}>
                  {t("Access unlocked. Opening the beta.")}
                </p>
              ) : (
                <ActionError message={message} />
              )}
            </div>
            <button
              className="btn btn-primary door-submit"
              type="submit"
              // Disabled until hydrated; while checking or opening it stays focusable and only
              // says it is busy (the submit handler ignores it), so focus is never lost.
              disabled={!mounted}
              aria-disabled={phase !== "locked" && phase !== "loading"}
            >
              {phase === "busy" ? t("Checking…") : opening ? t("Opening…") : t("Unlock")}
            </button>
          </form>
        ) : (
          <div className="door-form" data-testid="beta-code">
            <p className="door-state">
              {phase === "gate-off"
                ? t("This is a local copy: codes are checked on arrha.app only.")
                : phase === "unlocked"
                  ? t("This browser already has beta access.")
                  : t("Beta access is not set up on this server yet. Please try again later.")}
            </p>
            {phase !== "unconfigured" ? (
              <Link className="btn btn-primary door-submit" href={next}>
                {t("Continue")}
              </Link>
            ) : null}
            {phase === "unlocked" ? <PhoneQr /> : null}
          </div>
        )}

        <details className="door-nocode">
          <summary>{t("No code yet?")}</summary>
          <p>
            {t(
              "Join the waitlist with your email and we will send a code when a place opens. One message, no newsletter.",
            )}
          </p>
          <Link href="/#beta" data-testid="door-waitlist">
            {t("Go to the waitlist")}
          </Link>
        </details>
        <noscript>
          <p className="door-hint">{t("Turn on JavaScript to enter the beta.")}</p>
        </noscript>
      </section>
    </div>
  );
}
