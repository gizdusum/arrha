/**
 * The question a money action asks before it runs, and its two buttons. Pure TypeScript for unit
 * tests; `ConfirmAction` (confirm-action.tsx) renders it. docs/brand.md, "ConfirmAction".
 */
import { formatUsdc } from "../../lib/arrha/amount.ts";
import type { Amount } from "../../lib/arrha/types.ts";

export type ConfirmKind = "capture" | "release" | "cancel" | "remove" | "send";

export interface ConfirmInput {
  kind: ConfirmKind;
  /** capture: amount to capture. release: amount to release. send: amount to send. */
  amount?: Amount | undefined;
  /** capture: what the same step releases ("release the rest"). */
  releaseRest?: Amount | undefined;
  /** capture: what stays held after a partial capture. */
  keepHeld?: Amount | undefined;
  /** remove: how many closed holds. */
  count?: number | undefined;
  /** Who receives or is affected: "the guest", a merchant name or a short address. */
  counterparty?: string | undefined;
}

export interface ConfirmText {
  question: string;
  /** The primary button: names the action and the amount, never just "OK". */
  confirm: string;
  /** The way back: never "Cancel" (which would read as cancelling the hold). */
  back: string;
  /** A short line on what cannot be undone, or an empty string. */
  note: string;
}

export function confirmText(c: ConfirmInput): ConfirmText {
  const amt = formatUsdc(c.amount ?? 0n);
  const who = c.counterparty ?? "the guest";
  switch (c.kind) {
    case "capture": {
      if (c.releaseRest !== undefined && c.releaseRest > 0n) {
        return {
          question: `Capture ${amt} USDC and release ${formatUsdc(c.releaseRest)} to ${who}?`,
          confirm: `Capture ${amt}`,
          back: "Back",
          note: "This closes the hold. It cannot be undone.",
        };
      }
      const keep =
        c.keepHeld !== undefined && c.keepHeld > 0n ? ` ${formatUsdc(c.keepHeld)} stays held.` : "";
      return {
        question: `Capture ${amt} USDC from ${who}?${keep}`,
        confirm: `Capture ${amt}`,
        back: "Back",
        note: "Captured funds cannot be returned from here.",
      };
    }
    case "release":
      return {
        question: `Release ${amt} USDC to ${who} and close the hold?`,
        confirm: `Release ${amt}`,
        back: "Back",
        note: "Nothing more can be captured from this hold.",
      };
    case "cancel":
      return {
        question: "Cancel this hold request?",
        confirm: "Cancel request",
        back: "Keep it",
        note: "The link stops working. Nothing was held.",
      };
    case "remove": {
      const n = c.count ?? 1;
      const noun = n === 1 ? "hold" : "holds";
      return {
        question: `Remove ${String(n)} closed ${noun} from your wallet?`,
        confirm: `Remove ${String(n)} ${noun}`,
        back: "Keep them",
        note: "No funds move. The merchant keeps its record.",
      };
    }
    case "send":
      return {
        question: `Send ${amt} USDC to ${who}?`,
        confirm: `Send ${amt}`,
        back: "Back",
        note: "A transfer cannot be undone.",
      };
  }
}
