"use client";

import Link from "next/link";
import { Suspense, useEffect, useId, useRef } from "react";
import { useMounted } from "@/components/ui";
import { BetaForm, BetaFormFallback } from "@/app/beta/beta-form";
import { PhoneQr } from "./phone-qr";
import { useBetaGate } from "./beta-gate";

/**
 * The beta entry, on the landing (`#beta`) and on `/beta`: ask for access with the arrha.app
 * waitlist form, or enter a code (BetaForm, logic in use-beta-unlock.ts) and open the desk.
 *
 * The waitlist form posts to the existing `/api/waitlist` service, which answers with a redirect
 * to `/?joined=1#joined` or `/?error=<code>#error-<code>`; this panel shows that answer. Same
 * privacy notice and the same honeypot as the arrha.app holding page.
 */

const PRIVACY = "https://arrha.app/privacy/";

const WAITLIST_NOTES: Record<string, { text: string; ok: boolean }> = {
  joined: { text: "You are on the list. We will write once, when a beta place opens.", ok: true },
  email: { text: "That email address does not look right. Check it and try again.", ok: false },
  consent: { text: "Tick the box to agree to the privacy notice.", ok: false },
  rate: { text: "Too many tries. Wait a few minutes and try again.", ok: false },
  invalid: { text: "That did not come through. Try again.", ok: false },
  server: { text: "Something went wrong on our side. Try again later.", ok: false },
};

/** The answer the waitlist service sent back in the URL, if any. */
function waitlistAnswer(search: string): string | null {
  const q = new URLSearchParams(search);
  if (q.get("joined") === "1") return "joined";
  const e = q.get("error");
  return e && e in WAITLIST_NOTES ? e : null;
}

function RequestAccess({ primary }: { primary: boolean }) {
  const id = useId();
  const mounted = useMounted();
  const answer = mounted ? waitlistAnswer(window.location.search) : null;
  const note = answer ? WAITLIST_NOTES[answer] : undefined;
  const noteRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (answer) noteRef.current?.focus();
  }, [answer]);

  return (
    <div className="beta-card" data-testid="beta-request">
      <h3 id={`${id}-t`}>Request access</h3>
      <p className="beta-copy">
        Leave an email and we will send a beta code when a place opens. One message, no newsletter.
      </p>
      {note && (
        <p
          ref={noteRef}
          id={answer === "joined" ? "joined" : `error-${answer ?? ""}`}
          className={note.ok ? "beta-note beta-note-ok" : "beta-note beta-note-err"}
          role={note.ok ? "status" : "alert"}
          tabIndex={-1}
        >
          {note.text}
        </p>
      )}
      {answer !== "joined" && (
        <form
          method="post"
          action="/api/waitlist"
          className="beta-form"
          aria-labelledby={`${id}-t`}
        >
          <label className="beta-field">
            <span>Email</span>
            <input
              name="email"
              type="email"
              required
              maxLength={254}
              autoComplete="email"
              autoCapitalize="off"
              spellCheck={false}
            />
          </label>
          <label className="beta-consent">
            <input type="checkbox" name="consent" value="yes" required />
            <span>
              I agree to the{" "}
              <a href={PRIVACY} target="_blank" rel="noopener noreferrer">
                privacy notice
              </a>
              .
            </span>
          </label>
          <div className="beta-hp" aria-hidden="true">
            <label>
              Leave this field empty <input name="website" tabIndex={-1} autoComplete="off" />
            </label>
          </div>
          <button type="submit" className={primary ? "btn btn-primary" : "btn"}>
            Request a beta code
          </button>
        </form>
      )}
    </div>
  );
}

function OpenBuild({ unlocked }: { unlocked: boolean }) {
  return (
    <div className="beta-card beta-card-open" data-testid="beta-open">
      <h3>{unlocked ? "This browser has beta access." : "This build is open."}</h3>
      <p className="beta-copy">
        {unlocked
          ? "Open the desk on a laptop and the wallet on your phone."
          : "No code needed here. Open the desk on a laptop and the wallet on your phone."}
      </p>
      <div className="land-cta">
        <Link href="/merchant" className="btn btn-primary land-cta-btn">
          Open the merchant console
        </Link>
        <Link href="/wallet" className="btn land-cta-btn">
          Open the guest wallet
        </Link>
      </div>
      {unlocked ? <PhoneQr /> : null}
    </div>
  );
}

/**
 * `codeFirst` on `/beta`, where the gate sends people who already have a code: the code entry
 * comes first and Unlock is the primary button. On the landing, asking for access comes first.
 */
export function BetaPanel({ codeFirst = false }: { codeFirst?: boolean }) {
  const gate = useBetaGate();
  const code = (
    <Suspense key="code" fallback={<BetaFormFallback primary={codeFirst} />}>
      <BetaForm primary={codeFirst} />
    </Suspense>
  );
  const request = <RequestAccess key="request" primary={!codeFirst} />;
  return (
    <div
      className="beta-panel"
      data-testid="beta-panel"
      data-gate={gate}
      data-order={codeFirst ? "code-first" : "request-first"}
    >
      {gate === "locked" ? (
        codeFirst ? (
          [code, request]
        ) : (
          [request, code]
        )
      ) : (
        <OpenBuild unlocked={gate === "unlocked"} />
      )}
    </div>
  );
}
