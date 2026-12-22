"use client";

import { useEffect, useRef } from "react";
import { chainStages, chainStatus, type ChainSigner, type ChainStep } from "./chain-progress-model";
import { useUnlockWords } from "@/lib/device/use-unlock-words";
import { useT } from "@/lib/i18n/client";
import { useAnnounce, useRetract } from "./live-region";
import { ProofLink } from "./tx-link";

export interface ChainProgressProps {
  step: ChainStep;
  signer: ChainSigner;
  /** Shown as soon as it exists; "pending" until the step is `confirmed`. */
  txHash?: string | null;
  /** For `failed`: which stage failed (0 sign, 1 submit, 2 confirm). */
  failedAt?: 0 | 1 | 2;
  /** For `confirmed`: the outcome sentence (see `receiptText`). */
  outcome?: string;
  /** For `failed`: what happened, in plain words. */
  error?: string;
  /** For `failed`: whether money moved. Default "Nothing moved." */
  moved?: string;
  /** For `failed`: the passkey prompt was dismissed (muted, not an error). */
  cancelled?: boolean;
  /** Mock backend: mock copy (never "Stellar testnet" or "on chain"), a Mock chip, no tx link. */
  mock?: boolean;
}

/**
 * The five states of an on-chain action (audit "Chain-progress UX"): signing, submitted,
 * confirming, confirmed, failed. Renders nothing while idle. Announces each state once through the
 * shared live region; on failure it also moves focus to the message.
 */
export function ChainProgress({
  step,
  signer,
  txHash = null,
  failedAt,
  outcome,
  error,
  moved,
  cancelled = false,
  mock = signer === "mock",
}: ChainProgressProps) {
  const t = useT();
  const announce = useAnnounce();
  const retract = useRetract();
  const unlock = useUnlockWords().short;
  const statusRef = useRef<HTMLParagraphElement>(null);
  const status = chainStatus({ step, signer, outcome, error, moved, cancelled, mock }, t);

  // The step at the previous render. Focus moves only when the action turns into a failure, so a
  // progress that is rendered already failed (a page load, a list of examples) never takes focus.
  const previous = useRef(step);

  useEffect(() => {
    announce(status);
    if (step === "failed" && previous.current !== "failed" && !cancelled) {
      statusRef.current?.focus();
    }
    previous.current = step;
    // Back to idle, or gone from the page: the sentence leaves the live region with it.
    return () => {
      retract(status);
    };
  }, [announce, retract, status, step, cancelled]);

  if (step === "idle") return null;
  const stages = chainStages(step, signer, failedAt ?? (txHash ? 2 : 0), mock, unlock, t);
  const tone = step === "failed" ? (cancelled ? "cancelled" : "failed") : step;

  return (
    <div className={`chain chain-${tone}`} data-testid="chain-progress" data-step={step}>
      <ol className="chain-stages" aria-label={t("Progress")}>
        {stages.map((s) => (
          <li
            key={s.label}
            className={`chain-stage chain-stage-${s.state}`}
            aria-current={s.state === "active" ? "step" : undefined}
          >
            <span className="chain-dot" aria-hidden="true" />
            <span>
              {s.label}
              <span className="sr-only">
                {s.state === "done"
                  ? `, ${t("done")}`
                  : s.state === "failed"
                    ? `, ${t("failed")}`
                    : ""}
              </span>
            </span>
          </li>
        ))}
      </ol>
      {step === "confirming" && <div className="chain-bar" aria-hidden="true" />}
      <p className="chain-status" ref={statusRef} tabIndex={-1}>
        {status}
      </p>
      <div className="chain-foot">
        {mock ? (
          <span className="mock-note">{t("Offline demo")}</span>
        ) : txHash ? (
          <ProofLink hash={txHash} pending={step !== "confirmed"} />
        ) : null}
      </div>
    </div>
  );
}
