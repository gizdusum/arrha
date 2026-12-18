/**
 * The guest wallet's words, without React, so the node test runner can check them
 * (wallet-copy.test.ts). Audit findings: W-01, W-03, W-04, W-09, W-11 and C-04.
 *
 * Voice: say what happened, whether money moved, and what to do next. Never print raw browser
 * error text. Never "earn", "yield" or "interest". No em dash.
 */
import {
  formatDateTime,
  formatDeadline,
  formatTime,
  type TimeOptions,
} from "../../components/ui/time.ts";
import { formatUsdc } from "../../lib/arrha/amount.ts";
import {
  HoldError,
  type Amount,
  type HoldRecord,
  type TransferRecord,
} from "../../lib/arrha/types.ts";

/** "21 Dec, 10:00", with the year when it is not this year: the app's one format (time.ts). */
export function when(iso: string, opts?: TimeOptions): string {
  return formatDateTime(iso, opts);
}

/** A hold's end, where the deadline is the point: "21 Dec, 10:00 GMT+3" (audit G-07). */
export function until(iso: string, opts?: Omit<TimeOptions, "zone">): string {
  return formatDeadline(iso, opts);
}

const usdc = (a: Amount) => `${formatUsdc(a)} USDC`;

/** "GDHRT6…EE3I4". */
export function shortAddress(a: string): string {
  return a.length > 14 ? `${a.slice(0, 6)}…${a.slice(-5)}` : a;
}

/** W-01: the request in one sentence, shown before and after sign-in. */
export function requestSentence(
  h: Pick<HoldRecord, "merchantName" | "authorized" | "expiresAt">,
  time?: Omit<TimeOptions, "zone">,
) {
  return `${h.merchantName} asks to hold ${usdc(h.authorized)} until ${until(h.expiresAt, time)}.`;
}

/** The limits of a hold, in plain words, for the approval sheet. */
export function holdLimits(
  h: Pick<HoldRecord, "authorized" | "expiresAt">,
  onChain: boolean,
  time?: Omit<TimeOptions, "zone">,
): { cap: string; until: string; note: string } {
  const end = until(h.expiresAt, time);
  return {
    cap: `Up to ${usdc(h.authorized)}`,
    until: onChain ? `${end}, or a little earlier` : end,
    note: onChain
      ? "The money stays in your wallet until the merchant takes some of it. Whatever they do not take is free again when they release it or the hold ends. The network counts time in ledgers, so the hold can end a few seconds early."
      : "The money stays in your wallet until the merchant takes some of it. Whatever they do not take is free again when they release it or the hold ends.",
  };
}

/** W-03: why "Create wallet with passkey" is unavailable here. */
export function cannotCreateText(backend: "mock" | "smart-account"): string {
  return backend === "mock"
    ? "Passkey wallets need the testnet build. This offline demo uses a demo wallet."
    : "This build has no fee sponsor set up, so it cannot create wallets. Use the offline demo instead.";
}

/** A passkey prompt the person dismissed or let time out: not an error, nothing was signed. */
export function isPasskeyCancel(e: unknown): boolean {
  const name = e instanceof Error ? e.name : "";
  const text = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  return (
    name === "NotAllowedError" ||
    name === "AbortError" ||
    /NotAllowedError|timed out or was not allowed|operation was aborted/i.test(text)
  );
}

/** Browser error text that must never reach the screen (W-04). */
const RAW_BROWSER = /w3\.org|NotAllowedError|SecurityError|InvalidStateError|DOMException/i;

/** W-04: a failed "I already have a wallet" or "Create wallet with passkey". */
export function walletErrorText(e: unknown, action: "connect" | "create"): string {
  if (isPasskeyCancel(e)) {
    return action === "connect"
      ? "No passkey was used. If you have an Arrha wallet on this device, try again; otherwise create one."
      : "No passkey was made, so no wallet was created. Try again when you are ready.";
  }
  const text = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  if (text.trim() === "" || RAW_BROWSER.test(text)) {
    return action === "connect"
      ? "Your passkey could not be used here. Nothing was opened. Try again, or create a wallet."
      : "The passkey could not be made on this device. Nothing was created. Try again.";
  }
  return text;
}

/** What failed and whether money moved, for `ChainProgress` in its `failed` state. */
export interface Failure {
  error: string;
  moved: string;
  cancelled: boolean;
}

/** C-04: an approve, send or removal that did not go through. */
export function actionFailure(e: unknown, ctx: { free?: Amount | null; amount?: Amount }): Failure {
  if (isPasskeyCancel(e)) return { error: "", moved: "Nothing was signed.", cancelled: true };
  if (e instanceof HoldError) {
    switch (e.code) {
      case "INSUFFICIENT_FUNDS":
        return {
          error:
            ctx.free !== undefined && ctx.free !== null && ctx.amount !== undefined
              ? `You have ${usdc(ctx.free)} free, less than the ${usdc(ctx.amount)} needed. Add USDC and try again.`
              : `${e.message}. Add USDC and try again.`,
          moved: "Nothing moved.",
          cancelled: false,
        };
      case "PENDING":
        return {
          error: "Sent, but not confirmed yet. It may still land; check again in a minute.",
          moved: "Nothing else moved.",
          cancelled: false,
        };
      case "EXPIRED":
        return {
          error: "This request has expired.",
          moved: "Nothing moved.",
          cancelled: false,
        };
      case "BAD_STATE":
      case "INVALID_AMOUNT":
      case "NOT_FOUND":
      case "OVER_CAPTURE":
      case "WRONG_SIGNER":
        return { error: withStop(e.message), moved: "Nothing moved.", cancelled: false };
    }
  }
  const text = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  if (/fetch|network|503|unavailable|CHAIN_STATE_UNAVAILABLE/i.test(text)) {
    return {
      error: "The test network did not answer. Try again in a moment.",
      moved: "Nothing moved.",
      cancelled: false,
    };
  }
  return {
    error:
      text.trim() !== "" && !RAW_BROWSER.test(text) ? withStop(text) : "That did not go through.",
    moved: "Nothing moved.",
    cancelled: false,
  };
}

const withStop = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);

/** True when a send was refused because it would reach into held funds (W-09). */
export function isHeldRefusal(e: unknown): boolean {
  return e instanceof HoldError && e.code === "INSUFFICIENT_FUNDS";
}

/** W-09: the refused over-held send, with the limit, who holds what until when, and the fix. */
export function heldRefusal(
  free: Amount,
  active: readonly Pick<HoldRecord, "merchantName" | "authorized" | "captured" | "expiresAt">[],
  time?: Omit<TimeOptions, "zone">,
): { title: string; detail: string; moved: string } {
  const holds = active
    .map((h) => ({ name: h.merchantName, left: h.authorized - h.captured, until: h.expiresAt }))
    .filter((h) => h.left > 0n);
  const parts = holds.map((h) => `${usdc(h.left)} for ${h.name} until ${when(h.until, time)}`);
  return {
    title: `You can send up to ${usdc(free)}.`,
    detail:
      parts.length === 0
        ? "The rest is held for a merchant."
        : `The rest is held: ${joinAnd(parts)}.`,
    moved:
      "Nothing moved. Your wallet keeps held USDC in place until the merchant captures or releases it, or the hold ends.",
  };
}

function joinAnd(parts: string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join("; ")} and ${parts.at(-1) ?? ""}`;
}

/** W-11: how a closed hold ended, from the guest's side. */
export function closedOutcome(
  h: Pick<HoldRecord, "merchantName" | "authorized" | "captured" | "status">,
): string {
  const back = h.authorized - h.captured;
  if (h.captured === 0n) {
    return h.status === "expired"
      ? `Expired. Nothing was taken; ${usdc(h.authorized)} is free again.`
      : `Released in full. Nothing was taken.`;
  }
  if (back <= 0n) return `${h.merchantName} took ${usdc(h.captured)}.`;
  return `${h.merchantName} took ${usdc(h.captured)}; ${formatUsdc(back)} came back to you.`;
}

/** One history row: what happened and the signed amount (W-10). */
export interface HistoryRow {
  id: string;
  at: string;
  text: string;
  /** "−140.00", "+60.00 free", or "" when nothing moved. */
  amount: string;
  tone: "out" | "held" | "back" | "none";
  txHash: string | null;
}

/** The guest's history from hold events, newest first. */
export function historyRows(
  holds: readonly HoldRecord[],
  transfers: readonly TransferRecord[] = [],
): HistoryRow[] {
  const sends = transfers.map((t): HistoryRow => ({
    id: `send-${t.txHash}-${t.to}`,
    at: t.at,
    text: `You sent to ${shortAddress(t.to)}`,
    amount: `−${formatUsdc(t.amount)}`,
    tone: "out",
    txHash: t.txHash.startsWith("mock-") ? null : t.txHash,
  }));
  return holds
    .flatMap((h) =>
      h.events
        .filter((e) => e.kind !== "requested")
        .map((e, i): HistoryRow => {
          const amt = e.amount !== undefined ? formatUsdc(e.amount) : "";
          const base = { id: `${h.id}-${String(i)}`, at: e.at, txHash: e.txHash ?? null };
          switch (e.kind) {
            case "approved":
              return {
                ...base,
                text: `You approved a hold for ${h.merchantName}`,
                amount: amt ? `${amt} held` : "",
                tone: "held",
              };
            case "declined":
              return {
                ...base,
                text: `You declined ${h.merchantName}'s request (${h.reference})`,
                amount: "",
                tone: "none",
              };
            case "cancelled":
              return {
                ...base,
                text: `${h.merchantName} withdrew the request (${h.reference})`,
                amount: "",
                tone: "none",
              };
            case "captured":
              return {
                ...base,
                text: `${h.merchantName} captured`,
                amount: amt ? `−${amt}` : "",
                tone: "out",
              };
            case "released":
              return {
                ...base,
                text: `${h.merchantName} released the rest`,
                amount: amt ? `+${amt} free` : "",
                tone: "back",
              };
            case "expired":
              return {
                ...base,
                text: `Hold for ${h.merchantName} expired`,
                amount: amt ? `+${amt} free` : "",
                tone: "back",
              };
            case "requested":
              return { ...base, text: "", amount: "", tone: "none" };
          }
        }),
    )
    .concat(sends)
    .sort((a, b) => b.at.localeCompare(a.at));
}

/**
 * How fresh the figures are (C-06): "Updated just now", "Updated 8 s ago", "Updated 3 min ago",
 * then the clock time.
 */
export function updatedAgo(updatedAt: number, now: number): string {
  const s = Math.max(0, Math.floor((now - updatedAt) / 1000));
  if (s < 5) return "Updated just now";
  if (s < 60) return `Updated ${String(s)} s ago`;
  if (s < 3600) return `Updated ${String(Math.floor(s / 60))} min ago`;
  return `Updated at ${formatTime(updatedAt)}`;
}

/** What the history says about the sends read (W-10); null when there is nothing to say. */
export function sendsNote(
  transfers: { value: readonly TransferRecord[] | null; error: string | null; loaded: boolean },
  onChain: boolean,
): { text: string; problem: boolean } | null {
  if (transfers.value === null) {
    if (transfers.error) {
      return {
        text: "Couldn't load your sends from the test network, so they are missing here. Arrha tries again every 15 s.",
        problem: true,
      };
    }
    return { text: "Loading your sends…", problem: false };
  }
  if (transfers.error) {
    return {
      text: "Couldn't refresh your sends; the newest ones may be missing. Arrha tries again every 15 s.",
      problem: true,
    };
  }
  return onChain
    ? { text: "Sends from the last 7 days, read from the test network.", problem: false }
    : null;
}
