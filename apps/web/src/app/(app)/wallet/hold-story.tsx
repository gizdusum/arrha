"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { Arri } from "@/components/arri/arri";
import { HoldBar, ProofLink, TestUsdcNote } from "@/components/ui";
import { formatMoney, type Balances, type HoldRecord } from "@/lib/arrha";
import { useT } from "@/lib/i18n/client";
import {
  countdownText,
  expiryLine,
  holdResult,
  holdTimeline,
  shortAddress,
  walletLegend,
  type TimelineStep,
} from "./wallet-copy";

/**
 * The guest's hold story (beta UX phase 2): the wallet balance with who holds what, an active
 * hold with its 3-step timeline and the time left, and the plain result once it closed. Every
 * figure comes from the wallet's live snapshot; nothing here is staged.
 */

/** The clock, once a minute, paused while the tab is hidden (A2-45). */
function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let timer: number | undefined;
    const start = () => {
      setNow(Date.now());
      timer ??= window.setInterval(() => setNow(Date.now()), 15_000);
    };
    const stop = () => {
      if (timer !== undefined) window.clearInterval(timer);
      timer = undefined;
    };
    const onVisibility = () => (document.hidden ? stop() : start());
    if (!document.hidden) start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
  return now;
}

function Check() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path
        d="M3.5 8.5l3 3 6-7"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ShieldIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path
        d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M8.5 12l2.5 2.5 4.5-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function BoltIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path
        d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M12 7.5V12l3 2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** The plain-words reassurance line: an icon and one sentence. */
export function Reassure({
  icon = "shield",
  children,
  testId,
}: {
  icon?: "shield" | "bolt" | "clock";
  children: ReactNode;
  testId?: string;
}) {
  return (
    <p className="gw-promise" data-testid={testId}>
      {icon === "shield" ? <ShieldIcon /> : icon === "bolt" ? <BoltIcon /> : <ClockIcon />}
      <span>{children}</span>
    </p>
  );
}

/** Approved, Charged, Released, as an ordered list a screen reader reads in order. */
export function Timeline({ steps, label }: { steps: TimelineStep[]; label: string }) {
  const t = useT();
  return (
    <ol className="gw-timeline" aria-label={label} data-testid="hold-timeline">
      {steps.map((s) => (
        <li key={s.key} className={`gw-step gw-step-${s.state}`} data-state={s.state}>
          <span className="gw-dot" aria-hidden="true">
            {s.state === "done" && <Check />}
          </span>
          <b>{s.title}</b>
          <span className="gw-step-note">
            <span className="sr-only">
              {t(
                s.state === "done"
                  ? "Done:"
                  : s.state === "now"
                    ? "Next:"
                    : s.state === "skip"
                      ? "Skipped:"
                      : "Later:",
              )}{" "}
            </span>
            {s.note}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** "Hold ends by itself in 2d 23h 59m", from the hold's real end. */
function Countdown({ hold }: { hold: HoldRecord }) {
  const t = useT();
  const now = useMinuteClock();
  const left = countdownText(new Date(hold.expiresAt).getTime() - now, t);
  return (
    <div className="gw-countdown" data-testid="hold-countdown">
      <p className="gw-countdown-row">
        <span>{t(left ? "Hold ends by itself in" : "The hold is ending now")}</span>
        {left && (
          <>
            {" "}
            <strong>{left}</strong>
          </>
        )}
      </p>{" "}
      <p className="gw-countdown-note">{expiryLine(hold, undefined, t)}</p>
    </div>
  );
}

/** One active hold: who holds how much, the reassurance, the timeline and the time left. */
export function ActiveHold({
  hold,
  namesake = false,
}: {
  hold: HoldRecord;
  /** Another merchant of the same name holds money too: the address tells them apart. */
  namesake?: boolean;
}) {
  const t = useT();
  const id = useId();
  const left = hold.authorized - hold.captured;
  return (
    <article className="gw-hold" aria-labelledby={`${id}-t`} data-testid="active-hold">
      <p className="gw-hold-for" id={`${id}-t`}>
        {t("On hold for {merchant}", { merchant: hold.merchantName })}
        {hold.reference && <span className="gw-hold-ref"> · {hold.reference}</span>}
        {namesake && (
          <span className="gw-hold-ref" data-testid="hold-address">
            {" "}
            · {shortAddress(hold.merchant)}
          </span>
        )}
      </p>
      <p className="gw-amount gw-amount-lg">
        {t.money(formatMoney(left))} <TestUsdcNote className="gw-unit" />
      </p>
      <Reassure testId="still-yours">
        {t("Still your money. It never left your wallet, it is only set aside.")}
      </Reassure>
      <div className="gw-panel">
        <Timeline
          steps={holdTimeline(hold, t)}
          label={t("Hold for {merchant}", { merchant: hold.merchantName })}
        />
        <Countdown hold={hold} />
      </div>
    </article>
  );
}

/** A hold that just closed: the plain result first, then the timeline, then the proof. */
export function HoldResult({
  hold,
  mock,
  onDismiss,
}: {
  hold: HoldRecord;
  mock: boolean;
  onDismiss: () => void;
}) {
  const t = useT();
  const id = useId();
  const { title, detail } = holdResult(hold, t);
  const tx = [...hold.events].reverse().find((e) => e.txHash)?.txHash ?? null;
  return (
    <article className="gw-result" aria-labelledby={`${id}-t`} data-testid="hold-result">
      <div className="gw-result-head">
        <Arri state={hold.status === "expired" ? "timekeeping" : "releasing"} size={48} />
        <p className="gw-eyebrow">
          {hold.merchantName}
          {hold.reference ? `, ${hold.reference}` : ""}
        </p>
        <button type="button" className="gw-icon-btn" onClick={onDismiss} aria-label={t("Dismiss")}>
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
            <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </button>
      </div>
      <h2 className="gw-headline" id={`${id}-t`}>
        {title}
      </h2>
      <Reassure icon={hold.status === "expired" ? "clock" : "bolt"}>{detail}</Reassure>
      <div className="gw-panel">
        <Timeline
          steps={holdTimeline(hold, t)}
          label={t("Hold for {merchant}", { merchant: hold.merchantName })}
        />
      </div>
      {!mock && tx && (
        <div className="gw-proof">
          <ProofLink hash={tx} />
        </div>
      )}
    </article>
  );
}

/** The wallet: total, the held and free bar, and who holds what in plain words. */
export function WalletBalance({
  balances,
  active,
  loading,
}: {
  balances: Balances | null;
  active: readonly HoldRecord[];
  loading: ReactNode;
}) {
  const t = useT();
  const id = useId();
  const legend = balances ? walletLegend(balances.available, active, t) : null;
  return (
    <section
      className="gw-balance"
      aria-labelledby={`${id}-t`}
      data-testid="balances"
      aria-busy={balances === null}
    >
      <h2 id={`${id}-t`} className="gw-balance-label">
        {t("Balance")}
      </h2>
      <p className="gw-amount gw-amount-xl" data-testid="balance-total">
        {balances ? t.money(formatMoney(balances.total)) : loading}
        <TestUsdcNote className="gw-unit" />
      </p>
      {balances && legend ? (
        <>
          <HoldBar free={balances.available} held={balances.held} />
          <ul className="gw-legend">
            {legend.held && (
              <li>
                <i className="gw-sw gw-sw-held" aria-hidden="true" />
                {legend.held}
              </li>
            )}
            <li>
              <i className="gw-sw gw-sw-free" aria-hidden="true" />
              {legend.free}
            </li>
          </ul>
        </>
      ) : (
        <p className="muted small">{t("Loading balances…")}</p>
      )}
    </section>
  );
}
