"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { RequestTerms } from "@/app/(app)/wallet/approval-sheet";
import { HoldBar, Receipt, StatusPill, useMounted } from "@/components/ui";
import { parseUsdc, type HoldRecord, type HoldStatus } from "@/lib/arrha";
import { useT } from "@/lib/i18n/client";
import { msg, type T } from "@/lib/i18n/translate";
import { getMotion, getServerMotion, setMotion, subscribeMotion } from "../landing-motion";
import { MotionToggle } from "../motion-toggle";

/**
 * The hero: one hotel stay played on the product's own screens. The front desk (laptop) and the
 * guest's approval sheet (phone) are built from the real components (RequestTerms, StatusPill,
 * HoldBar, Receipt), not drawings (audit A2-14, L-01).
 *
 * Four steps of 3 s (request, approve, capture, release), three times, then it rests on the end
 * (`MotionToggle`, WCAG 2.2.2). Every step is also a button, so a reader can walk it by hand.
 * With reduced motion nothing advances by itself and it opens on the end.
 *
 * The screens are pictures of the product: inert and hidden from assistive tech. The step list
 * says the same story in words. The devices have fixed sizes, so nothing shifts while they fill
 * in after hydration (the sheet's date needs the reader's clock and zone).
 */

const u = parseUsdc;
const STEP_MS = 3000;

const STEPS = [
  {
    name: msg("Request"),
    figure: msg("200 asked"),
    text: msg("At check-in the desk asks for a 200 USDC hold. The guest gets a link or a QR code."),
  },
  {
    name: msg("Approve"),
    figure: msg("200 held"),
    text: msg(
      "The guest approves with a passkey. The 200 is reserved inside the guest's own wallet.",
    ),
  },
  {
    name: msg("Capture"),
    figure: msg("140 captured"),
    text: msg(
      "At checkout the desk captures what the stay cost, never more than the 200 approved.",
    ),
  },
  {
    name: msg("Release"),
    figure: msg("60 released"),
    text: msg("The desk releases the other 60. It never left the guest's wallet."),
  },
] as const;

type Step = 0 | 1 | 2 | 3;

const DESK: Record<Step, { status: HoldStatus; amount: string; unit: string }> = {
  0: { status: "requested", amount: "200.00", unit: msg("USDC asked") },
  1: { status: "active", amount: "200.00", unit: msg("USDC held") },
  2: { status: "active", amount: "200.00", unit: msg("USDC held") },
  3: { status: "captured", amount: "140.00", unit: msg("USDC captured") },
};

function sampleHold(now: Date, t: T): HoldRecord {
  const end = new Date(now);
  end.setDate(end.getDate() + 3);
  end.setHours(11, 0, 0, 0);
  const at = now.toISOString();
  return {
    id: "landing-stage",
    merchant: "",
    merchantName: t("Hotel Galata, front desk"),
    reference: t("Room 204, three nights"),
    token: "USDC",
    payer: null,
    ruleId: null,
    authorized: u("200"),
    captured: 0n,
    expiresAt: end.toISOString(),
    validUntilLedger: null,
    createdAt: at,
    updatedAt: at,
    status: "requested",
    verification: { state: "unchecked" },
    events: [],
  };
}

function DeskScreen({ step }: { step: Step }) {
  const t = useT();
  const d = DESK[step];
  return (
    <div className="stage-desk" data-step={step}>
      <div className="stage-desk-bar">
        <span className="stage-desk-title">{t("Front desk")}</span>
        <span className="stage-desk-live">
          <span className="stage-dot" />
          Hotel Galata
        </span>
      </div>
      <div className="stage-row">
        <div className="stage-row-head">
          <span className="stage-room">{t("Room 204")}</span>
          <StatusPill status={d.status} />
          <span className="stage-amount">
            <span className="stage-amount-value">{t.number(d.amount)}</span> {t(d.unit)}
          </span>
        </div>
        {step === 0 ? (
          <p className="stage-wait">
            {t("Waiting for the guest to approve. Nothing is held yet.")}
          </p>
        ) : step === 3 ? (
          <HoldBar captured={u("140")} released={u("60")} legend={["captured", "released"]} />
        ) : (
          <HoldBar held={u("200")} legend={["held"]} />
        )}
        <div className="stage-row-detail">
          {step === 1 && <p className="stage-verified">{t("Verified on chain, 2 d 23 h left")}</p>}
          {step === 2 && (
            <div className="stage-capture">
              <span className="stage-input">
                <span className="stage-input-label">{t("Capture amount (USDC)")}</span>
                <span className="stage-input-value">{t.number("140.00")}</span>
              </span>
              <span className="stage-check">
                <span className="stage-box" /> {t("Release the rest")}
              </span>
              <span className="btn btn-primary stage-press">{t("Capture")}</span>
            </div>
          )}
          {step === 3 && (
            <Receipt
              kind="capture"
              perspective="merchant"
              amount={u("140")}
              released={u("60")}
              announce={false}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function PhoneScreen({ step, hold }: { step: Step; hold: HoldRecord }) {
  const t = useT();
  if (step === 0)
    return (
      <RequestTerms hold={hold} onChain={false} after={{ free: u("300"), held: u("200") }}>
        <div className="sheet-actions">
          <span className="btn btn-primary btn-block">{t("Approve hold")}</span>
          <span className="btn btn-ghost btn-block">{t("Decline")}</span>
        </div>
      </RequestTerms>
    );
  const done = step === 3;
  return (
    <div className="stage-wallet">
      <p className="stage-wallet-label">{t("Your USDC")}</p>
      <p className="stage-wallet-total">
        {t.number(done ? "360.00" : "500.00")} <span>USDC</span>
      </p>
      {done ? (
        <HoldBar free={u("360")} legend={["free"]} />
      ) : (
        <HoldBar free={u("300")} held={u("200")} legend={["free", "held"]} />
      )}
      {done ? (
        <Receipt
          kind="capture"
          perspective="guest"
          amount={u("140")}
          released={u("60")}
          counterparty="Hotel Galata"
          announce={false}
        />
      ) : (
        <Receipt
          kind="approve"
          perspective="guest"
          amount={u("200")}
          counterparty="Hotel Galata"
          announce={false}
        />
      )}
      {step === 2 && (
        <p className="stage-wallet-note">
          {t("Hotel Galata can take up to {amount}. The held part cannot be spent meanwhile.", {
            amount: t.number("200.00"),
          })}
        </p>
      )}
    </div>
  );
}

const reduceQuery = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function subscribeReduce(cb: () => void) {
  const m = window.matchMedia("(prefers-reduced-motion: reduce)");
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
}

export function HoldStage() {
  const t = useT();
  const mounted = useMounted();
  const [now] = useState(() => new Date());
  const motion = useSyncExternalStore(subscribeMotion, getMotion, getServerMotion);
  const reduce = useSyncExternalStore(subscribeReduce, reduceQuery, () => false);
  const [picked, setPicked] = useState<Step | null>(null);
  const [tick, setTick] = useState(0);
  const timer = useRef<number | null>(null);

  // Play after a picked step resumes the loop from that step.
  const pickedRef = useRef<Step | null>(null);
  useEffect(
    () =>
      subscribeMotion(() => {
        if (getMotion() !== "running" || pickedRef.current === null) return;
        setTick(pickedRef.current);
        pickedRef.current = null;
        setPicked(null);
      }),
    [],
  );

  // Advance only while the loop runs; a picked step or reduced motion holds still.
  useEffect(() => {
    if (motion !== "running" || reduce || picked !== null) return;
    timer.current = window.setInterval(() => setTick((n) => n + 1), STEP_MS);
    return () => {
      if (timer.current !== null) window.clearInterval(timer.current);
    };
  }, [motion, reduce, picked]);

  const step: Step =
    picked ?? (reduce || motion === "stopped" ? 3 : ((tick % STEPS.length) as Step));
  const hold = mounted ? sampleHold(now, t) : null;

  const pick = (i: Step) => {
    pickedRef.current = i;
    setPicked(i);
    if (getMotion() === "running") setMotion("paused");
  };

  return (
    <div className="stage" data-testid="hold-stage" data-step={step}>
      <div className="stage-devices" aria-hidden="true" inert>
        <div className="stage-laptop">
          <DeskScreen key={`d${String(step)}`} step={step} />
        </div>
        <div className="stage-phone">
          <div className="stage-phone-screen">
            {hold && <PhoneScreen key={`p${String(step)}`} step={step} hold={hold} />}
          </div>
        </div>
      </div>
      <div className="stage-controls">
        <ol className="stage-steps" aria-label={t("One hotel stay, step by step")}>
          {STEPS.map((s, i) => (
            <li key={s.name}>
              <button
                type="button"
                className="stage-step"
                aria-current={i === step ? "step" : undefined}
                onClick={() => pick(i as Step)}
              >
                <span className="stage-step-name">{t(s.name)}</span>
                <span className="stage-step-figure">{t(s.figure)}</span>
              </button>
            </li>
          ))}
        </ol>
        <MotionToggle />
      </div>
      <p className="stage-caption" aria-live="off">
        <span className="sr-only">{t("Step {step} of 4", { step: step + 1 })}: </span>
        {t(STEPS[step].text)}
      </p>
    </div>
  );
}
