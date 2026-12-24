/**
 * The question a money action asks before it runs, and its two buttons. Pure TypeScript for unit
 * tests; `ConfirmAction` (confirm-action.tsx) renders it. docs/brand.md, "ConfirmAction".
 */
import { formatMoney } from "../../lib/arrha/amount.ts";
import type { Amount } from "../../lib/arrha/types.ts";
import { en, type T } from "../../lib/i18n/translate.ts";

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

export function confirmText(c: ConfirmInput, t: T = en): ConfirmText {
  const amount = formatMoney(c.amount ?? 0n);
  // "The guest" is worded into the Turkish sentence; a name or an address stands beside it.
  const toGuest = c.counterparty === undefined || c.counterparty === "the guest";
  const who = c.counterparty ?? t("the guest");
  switch (c.kind) {
    case "capture": {
      const confirm = t("Charge {amount}", { amount });
      if (c.releaseRest !== undefined && c.releaseRest > 0n) {
        const rest = formatMoney(c.releaseRest);
        return {
          question: toGuest
            ? t("Charge {amount} and release {rest} to the guest?", { amount, rest })
            : t("Charge {amount} and release {rest} to {who}?", { amount, rest, who }),
          confirm,
          back: t("Back"),
          note: t("This closes the hold. It cannot be undone."),
        };
      }
      const charge = toGuest
        ? t("Charge {amount} to the guest?", { amount })
        : t("Charge {amount} to {who}?", { amount, who });
      const keep =
        c.keepHeld !== undefined && c.keepHeld > 0n
          ? ` ${t("{amount} stays held.", { amount: formatMoney(c.keepHeld) })}`
          : "";
      return {
        question: `${charge}${keep}`,
        confirm,
        back: t("Back"),
        note: t("A charge cannot be returned from here."),
      };
    }
    case "release":
      return {
        question: toGuest
          ? t("Release {amount} to the guest and close the hold?", { amount })
          : t("Release {amount} to {who} and close the hold?", { amount, who }),
        confirm: t("Release {amount}", { amount }),
        back: t("Back"),
        note: t("Nothing more can be charged from this hold."),
      };
    case "cancel":
      return {
        question: t("Cancel this hold request?"),
        confirm: t("Cancel request"),
        back: t("Keep it"),
        note: t(
          "The network is checked first. If the guest approved it already, it stays and you see the hold here.",
        ),
      };
    case "remove": {
      const count = c.count ?? 1;
      return {
        question:
          count === 1
            ? t("Remove {count} closed hold from your wallet?", { count })
            : t("Remove {count} closed holds from your wallet?", { count }),
        confirm:
          count === 1 ? t("Remove {count} hold", { count }) : t("Remove {count} holds", { count }),
        back: t("Keep them"),
        note: t("No funds move. The merchant keeps its record."),
      };
    }
    case "send":
      return {
        question: t("Send {amount} to {who}?", { amount, who }),
        confirm: t("Send {amount}", { amount }),
        back: t("Back"),
        note: t("A transfer cannot be undone."),
      };
  }
}
