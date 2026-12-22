"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { useT } from "@/lib/i18n/client";
import { confirmText, type ConfirmInput } from "./confirm-model";

export interface ConfirmActionProps extends ConfirmInput {
  /** Runs the action. The panel stays open; show progress through `children` (ChainProgress). */
  onConfirm: () => void;
  /** Closes the panel. Escape does the same. Return focus to the trigger here. */
  onBack: () => void;
  /** While the action runs: both buttons disabled, the confirm button shows this label. */
  busyLabel?: string | null;
  /** Progress or a receipt, shown under the buttons. */
  children?: ReactNode;
}

/**
 * Asks before money moves (audit M-04): "Capture 140.00 USDC and release 60.00 to the guest?"
 * Render it in place of the action row when the user presses the action. Focus moves to the
 * question, never to the confirm button, so a repeated Enter cannot confirm by accident.
 */
export function ConfirmAction({
  onConfirm,
  onBack,
  busyLabel = null,
  children,
  ...input
}: ConfirmActionProps) {
  const t = useT();
  const id = useId();
  const questionRef = useRef<HTMLParagraphElement>(null);
  const text = confirmText(input, t);
  const busy = busyLabel !== null;

  useEffect(() => {
    questionRef.current?.focus();
  }, []);

  return (
    <div
      className="confirm-action"
      role="group"
      aria-labelledby={`${id}-q`}
      data-testid="confirm-action"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !busy) {
          e.stopPropagation();
          onBack();
        }
      }}
    >
      <p id={`${id}-q`} className="confirm-action-question" ref={questionRef} tabIndex={-1}>
        {text.question}
      </p>
      {text.note && <p className="confirm-action-note">{text.note}</p>}
      <div className="confirm-action-buttons">
        <button type="button" className="btn btn-primary" onClick={onConfirm} disabled={busy}>
          {busyLabel ?? text.confirm}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onBack} disabled={busy}>
          {text.back}
        </button>
      </div>
      {children}
    </div>
  );
}
