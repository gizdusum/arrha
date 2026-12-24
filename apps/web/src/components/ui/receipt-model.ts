/**
 * What an action did, in two sentences: what moved, then what did not. Pure TypeScript for unit
 * tests; `Receipt` (receipt.tsx) renders it. docs/brand.md, "Receipt", is the contract.
 */
import { formatMoney } from "../../lib/arrha/amount.ts";
import type { Amount } from "../../lib/arrha/types.ts";
import { en, type T } from "../../lib/i18n/translate.ts";

export type ReceiptKind =
  "approve" | "decline" | "cancel" | "capture" | "release" | "send" | "remove" | "expire";

/** Whose screen the receipt is on. The same event reads differently to each side. */
export type Perspective = "merchant" | "guest";

export interface ReceiptInput {
  kind: ReceiptKind;
  perspective: Perspective;
  /** approve: amount held. capture: amount captured. release, expire: amount freed. send: amount sent. */
  amount?: Amount | undefined;
  /** capture: what went back to the guest in the same step (release the rest). */
  released?: Amount | undefined;
  /** capture: what is still held after a partial capture. */
  remaining?: Amount | undefined;
  /** remove: how many closed holds were removed. */
  count?: number | undefined;
  /** The other side: merchant name (guest view), "the guest" (merchant view), or an address. */
  counterparty?: string | undefined;
}

export interface ReceiptText {
  /** What happened and what moved. */
  title: string;
  /** What did not move, or what is still true. */
  detail: string;
}

const usdc = (a: Amount | undefined) => formatMoney(a ?? 0n);

export function receiptText(r: ReceiptInput, t: T = en): ReceiptText {
  const guest = r.perspective === "guest";
  const amount = usdc(r.amount);
  // The desk's receipts say "the guest"; Turkish words that sentence differently from a name.
  const toGuest = r.counterparty === undefined ? !guest : r.counterparty === "the guest";
  const who = toGuest ? t("the guest") : (r.counterparty ?? t("the merchant##subject"));
  switch (r.kind) {
    case "approve":
      return guest
        ? {
            title: t("Held {amount} for {who}.", { amount, who }),
            detail: t("The money is still in your wallet. Nothing was sent."),
          }
        : {
            title: t("The guest approved a hold of {amount}.", { amount }),
            detail: t("The money stays in the guest's wallet until you charge it."),
          };
    case "decline":
      return {
        title: guest ? t("You declined the request.") : t("The guest declined the request."),
        // A decline stays on the guest's device (docs/LIMITATIONS.md): the desk is not told.
        detail: guest
          ? t(
              "Nothing was held and nothing moved. {who}'s screen is not told: it shows the request as waiting until it ends, so let them know.",
              { who },
            )
          : t("Nothing was held and nothing moved."),
      };
    case "cancel":
      return {
        title: guest ? t("{who} cancelled the request.", { who }) : t("Request cancelled."),
        // The guest's own device may be approving at this very moment.
        detail: guest
          ? t("Nothing was held and nothing moved.")
          : t(
              "The network shows no hold for it. If the guest approves at this very moment, the hold still shows up here and you can release it.",
            ),
      };
    case "capture": {
      const title = guest
        ? t("{who} charged {amount}.", { who, amount })
        : t("Charged {amount}.", { amount });
      if (r.released !== undefined && r.released > 0n) {
        const released = usdc(r.released);
        return {
          title,
          detail: guest
            ? t("{amount} is free again in your wallet. Nothing is held now.", { amount: released })
            : toGuest
              ? t("{amount} released to the guest. The hold is closed.", { amount: released })
              : t("{amount} released to {who}. The hold is closed.", { amount: released, who }),
        };
      }
      if (r.remaining !== undefined && r.remaining > 0n) {
        return { title, detail: t("{amount} is still held.", { amount: usdc(r.remaining) }) };
      }
      return { title, detail: t("Nothing is held now.") };
    }
    case "release":
      return guest
        ? {
            title: t("{who} released {amount}.", { who, amount }),
            detail: t("It never left your wallet and is free to use again."),
          }
        : {
            title: toGuest
              ? t("Released {amount} to the guest.", { amount })
              : t("Released {amount} to {who}.", { amount, who }),
            detail: t("Nothing was charged in this step. The hold is closed."),
          };
    case "expire":
      return {
        title: t("The hold expired. {amount} is free again.", { amount }),
        detail: guest ? t("Nobody can charge it any more.") : t("It can no longer be charged."),
      };
    case "send":
      return {
        title: t("Sent {amount} to {who}.", { amount, who }),
        detail: t("Held funds were not touched."),
      };
    case "remove": {
      const count = r.count ?? 1;
      return {
        title:
          count === 1
            ? t("Removed {count} closed hold.", { count })
            : t("Removed {count} closed holds.", { count }),
        detail: t("No funds moved. The merchant keeps its record."),
      };
    }
  }
}
