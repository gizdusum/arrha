/**
 * What an action did, in two sentences: what moved, then what did not. Pure TypeScript for unit
 * tests; `Receipt` (receipt.tsx) renders it. docs/brand.md, "Receipt", is the contract.
 */
import { formatMoney } from "../../lib/arrha/amount.ts";
import type { Amount } from "../../lib/arrha/types.ts";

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

export function receiptText(r: ReceiptInput): ReceiptText {
  const guest = r.perspective === "guest";
  const other = r.counterparty ?? (guest ? "the merchant" : "the guest");
  switch (r.kind) {
    case "approve":
      return guest
        ? {
            title: `Held ${usdc(r.amount)} for ${other}.`,
            detail: "The money is still in your wallet. Nothing was sent.",
          }
        : {
            title: `The guest approved a hold of ${usdc(r.amount)}.`,
            detail: "The money stays in the guest's wallet until you charge it.",
          };
    case "decline":
      return {
        title: guest ? "You declined the request." : "The guest declined the request.",
        // A decline stays on the guest's device (docs/LIMITATIONS.md): the desk is not told.
        detail: guest
          ? `Nothing was held and nothing moved. ${other}'s screen is not told: it shows the request as waiting until it ends, so let them know.`
          : "Nothing was held and nothing moved.",
      };
    case "cancel":
      return {
        title: guest ? `${other} cancelled the request.` : "Request cancelled.",
        detail: "Nothing was held and nothing moved.",
      };
    case "capture": {
      const title = guest ? `${other} charged ${usdc(r.amount)}.` : `Charged ${usdc(r.amount)}.`;
      if (r.released !== undefined && r.released > 0n) {
        return {
          title,
          detail: guest
            ? `${usdc(r.released)} is free again in your wallet. Nothing is held now.`
            : `${usdc(r.released)} released to ${other}. The hold is closed.`,
        };
      }
      if (r.remaining !== undefined && r.remaining > 0n) {
        return { title, detail: `${usdc(r.remaining)} is still held.` };
      }
      return { title, detail: "Nothing is held now." };
    }
    case "release":
      return guest
        ? {
            title: `${other} released ${usdc(r.amount)}.`,
            detail: "It never left your wallet and is free to use again.",
          }
        : {
            title: `Released ${usdc(r.amount)} to ${other}.`,
            detail: "Nothing was charged in this step. The hold is closed.",
          };
    case "expire":
      return {
        title: `The hold expired. ${usdc(r.amount)} is free again.`,
        detail: guest ? "Nobody can charge it any more." : "It can no longer be charged.",
      };
    case "send":
      return {
        title: `Sent ${usdc(r.amount)} to ${other}.`,
        detail: "Held funds were not touched.",
      };
    case "remove": {
      const n = r.count ?? 1;
      return {
        title: `Removed ${String(n)} closed ${n === 1 ? "hold" : "holds"}.`,
        detail: "No funds moved. The merchant keeps its record.",
      };
    }
  }
}
