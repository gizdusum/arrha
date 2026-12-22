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
} from "../../../components/ui/time.ts";
import type { ChainStep } from "../../../components/ui/chain-progress-model.ts";
import { formatMoney, parseUsdc } from "../../../lib/arrha/amount.ts";
import { errorText } from "../../../lib/arrha/action.ts";
import { STALE_WALLET_LINE, isStaleWalletError } from "../../../lib/passkey/stale-wallet.ts";
import {
  HoldError,
  type Amount,
  type HoldRecord,
  type TransferRecord,
} from "../../../lib/arrha/types.ts";

/** "21 Dec, 10:00", with the year when it is not this year: the app's one format (time.ts). */
export function when(iso: string, opts?: TimeOptions): string {
  return formatDateTime(iso, opts);
}

/** A hold's end, where the deadline is the point: "21 Dec, 10:00 GMT+3" (audit G-07). */
export function until(iso: string, opts?: Omit<TimeOptions, "zone">): string {
  return formatDeadline(iso, opts);
}

/** "$200": the main flow's money words (beta UX phase 1); exact USDC stays in "Details". */
const usdc = (a: Amount) => formatMoney(a);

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
      ? "The money stays in your wallet until the merchant takes some of it. Whatever they do not take is free again when they release it or the hold ends. The network keeps its own clock, so the hold can end a few seconds early."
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
  if (isStaleWalletError(e)) {
    return action === "connect"
      ? "The wallet of this passkey is from an older version of Arrha, so it can no longer be opened. Create a new wallet to keep testing. Test money only, nothing real is lost."
      : STALE_WALLET_LINE;
  }
  const raw = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  const text = raw.trim() !== "" && e instanceof Error ? errorText(e) : raw;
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
  if (isStaleWalletError(e))
    return { error: STALE_WALLET_LINE, moved: "Nothing moved.", cancelled: false };
  if (e instanceof HoldError) {
    switch (e.code) {
      case "INSUFFICIENT_FUNDS":
        return {
          error:
            ctx.free !== undefined && ctx.free !== null && ctx.amount !== undefined
              ? `You have ${usdc(ctx.free)} free, less than the ${usdc(ctx.amount)} needed. Add test USDC and try again.`
              : `${e.message}. Add test USDC and try again.`,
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
  // Judged by the relay's reason and code, never by words in a message: the fee refusal of
  // 22 Dec read "Network fees are high…" and was shown as "did not answer" (sealed-fixes.md).
  const refusal = relayRefusalOf(e);
  if (
    refusal
      ? UNANSWERED_RELAY.has(refusal.reason) || refusal.code === "UNAVAILABLE"
      : isTransportFailure(e)
  ) {
    return { error: UNANSWERED, moved: "Nothing moved.", cancelled: false };
  }
  if (refusal)
    return { error: withStop(errorText(refusal)), moved: "Nothing moved.", cancelled: false };
  const text = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  const shown = e instanceof Error ? errorText(e) : text;
  return {
    error:
      text.trim() !== "" && !RAW_BROWSER.test(text) ? withStop(shown) : "That did not go through.",
    moved: "Nothing moved.",
    cancelled: false,
  };
}

const UNANSWERED = "The test network did not answer. Try again in a moment.";

/** Relay reasons that mean the sponsor or the chain did not answer (relay-client, relay errors). */
const UNANSWERED_RELAY = new Set(["NETWORK", "BAD_RESPONSE", "CHAIN_STATE_UNAVAILABLE"]);

/** A relay refusal (`RelayRefusal`: an Error with a string `reason` and `code`), or one it caused. */
function relayRefusalOf(e: unknown): (Error & { reason: string; code: string }) | null {
  for (let cur = e, depth = 0; cur instanceof Error && depth < 5; depth++) {
    const r = cur as Error & { reason?: unknown; code?: unknown };
    if (typeof r.reason === "string" && typeof r.code === "string")
      return r as Error & { reason: string; code: string };
    cur = cur.cause;
  }
  return null;
}

/**
 * Nothing answered, told by the error's kind: `fetch` rejects with a TypeError, the payment
 * calls with RpcTimeout, a server in trouble with a 502, 503 or 504 status.
 */
function isTransportFailure(e: unknown): boolean {
  for (let cur = e, depth = 0; cur instanceof Error && depth < 5; depth++) {
    if (cur instanceof TypeError || cur.name === "RpcTimeout") return true;
    const status =
      (cur as { status?: unknown; response?: { status?: unknown } }).status ??
      (cur as { response?: { status?: unknown } }).response?.status;
    if (status === 502 || status === 503 || status === 504) return true;
    cur = cur.cause;
  }
  return false;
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
      "Nothing moved. Your wallet keeps held money in place until the merchant charges or releases it, or the hold ends.",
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
  return `${h.merchantName} took ${usdc(h.captured)}; ${usdc(back)} is free again in your wallet.`;
}

/** One history row: what happened and the signed amount (W-10). */
export interface HistoryRow {
  id: string;
  at: string;
  text: string;
  /** "−$140", "+$60 free", or "" when nothing moved. */
  amount: string;
  tone: "out" | "held" | "back" | "none";
  txHash: string | null;
}

/**
 * History entries, newest first (W-10). A hold's events stay together under one heading (the
 * merchant and the reference), oldest first, so approve, capture and release read as one story.
 * A send is its own entry without a heading.
 */
export interface HistoryGroup {
  id: string;
  /** The merchant, for a hold; null for a send. */
  title: string | null;
  /** "Room 204 · $200", for a hold. */
  detail: string | null;
  /** The newest event in the group, for ordering. */
  at: string;
  rows: HistoryRow[];
}

function holdEventRow(h: HoldRecord, e: HoldRecord["events"][number], i: number): HistoryRow {
  const amt = e.amount !== undefined ? usdc(e.amount) : "";
  const base = { id: `${h.id}-${String(i)}`, at: e.at, txHash: e.txHash ?? null };
  switch (e.kind) {
    case "approved":
      return { ...base, text: "You approved", amount: amt ? `${amt} held` : "", tone: "held" };
    case "declined":
      return { ...base, text: "You declined", amount: "", tone: "none" };
    case "cancelled":
      return { ...base, text: "Merchant withdrew the request", amount: "", tone: "none" };
    case "captured":
      return { ...base, text: "Merchant charged", amount: amt ? `−${amt}` : "", tone: "out" };
    case "released":
      return {
        ...base,
        text: "Merchant released the rest",
        amount: amt ? `+${amt} free` : "",
        tone: "back",
      };
    case "expired":
      return { ...base, text: "Hold expired", amount: amt ? `+${amt} free` : "", tone: "back" };
    case "requested":
      return { ...base, text: "", amount: "", tone: "none" };
  }
}

/** The guest's history: holds grouped with their events, and sends, newest first. */
export function historyGroups(
  holds: readonly HoldRecord[],
  transfers: readonly TransferRecord[] = [],
): HistoryGroup[] {
  const sends = transfers.map((t): HistoryGroup => ({
    id: `send-${t.txHash}-${t.to}`,
    title: null,
    detail: null,
    at: t.at,
    rows: [
      {
        id: `send-${t.txHash}-${t.to}`,
        at: t.at,
        text: `You sent to ${shortAddress(t.to)}`,
        amount: `−${usdc(t.amount)}`,
        tone: "out",
        txHash: t.txHash.startsWith("mock-") ? null : t.txHash,
      },
    ],
  }));
  const groups = holds.flatMap((h): HistoryGroup[] => {
    const rows = h.events
      .map((e, i) => ({ e, i }))
      .filter(({ e }) => e.kind !== "requested")
      .map(({ e, i }) => holdEventRow(h, e, i))
      .sort((a, b) => a.at.localeCompare(b.at));
    const last = rows.at(-1);
    if (!last) return [];
    return [
      {
        id: h.id,
        title: h.merchantName,
        detail: [h.reference, usdc(h.authorized)].filter((x) => x !== "").join(" · "),
        at: last.at,
        rows,
      },
    ];
  });
  return groups.concat(sends).sort((a, b) => b.at.localeCompare(a.at));
}

/** A2-26: a link to a request that is no longer open. Neutral: the reader may not be the payer. */
const CLOSED_WORDS: Record<HoldRecord["status"], string> = {
  requested: "it is still open",
  declined: "it was declined",
  cancelled: "the merchant withdrew it",
  active: "it was approved",
  captured: "the merchant charged it",
  released: "the merchant released it",
  expired: "it expired",
};

export function closedRequestText(
  h: Pick<HoldRecord, "merchantName" | "authorized" | "reference" | "status">,
): string {
  const ref = h.reference ? ` (${h.reference})` : "";
  return `The ${usdc(h.authorized)} request from ${h.merchantName}${ref} is closed: ${CLOSED_WORDS[h.status]}.`;
}

/** A2-27: the hold limit, said only when it is close (10 or more of 14 used). */
export function slotsNote(used: number, max: number): string | null {
  if (used < max - 4) return null;
  return used >= max
    ? `Your wallet is full: ${String(max)} holds at once. Remove closed ones to make room.`
    : `You can have ${String(max)} holds at once. Remove closed ones to make room.`;
}

/**
 * A2-23: free funds below the amount, said before the guest tries, with the way out. The
 * testnet faucet is offered only while it can still help (once per wallet); otherwise the
 * honest next step is to decline or ask for less.
 */
export type ShortfallWay = "faucet" | "topup" | "arriving" | "stuck" | "demo";

/**
 * The relay tops a wallet back up to 250 while it holds less than this, once per
 * {@link TOP_UP_EVERY_MS} (packages/relay faucet `topUpRules`), so a judge can run the demo
 * again after one run left $110 (Android QA, 22 Dec).
 */
export const TOP_UP_BELOW = parseUsdc("200");
export const TOP_UP_EVERY_MS = 6 * 60 * 60 * 1000;

/** May this wallet ask for a top-up? Below the line, and none from this browser lately. */
export function canTopUp(total: Amount | null, lastTopUp: number | null, now: number): boolean {
  return (
    total !== null &&
    total < TOP_UP_BELOW &&
    (lastTopUp === null || now - lastTopUp >= TOP_UP_EVERY_MS)
  );
}

/**
 * Is there a shortfall to show for this request? Only before the guest answers: once the
 * approval is on its way or done, the free balance already leaves out this very hold, and a
 * "shortfall" put the faucet button under the finger that had just approved (22 Dec,
 * docs/sealed-fixes.md).
 */
export function hasShortfall(step: ChainStep, free: Amount | null, amount: Amount): boolean {
  const answered = step !== "idle" && step !== "failed";
  return !answered && free !== null && free < amount;
}

export function shortfallWay(s: {
  onChain: boolean;
  passkey: boolean;
  dripped: boolean;
  faucetFailed: boolean;
  /**
   * The wallet holds test USDC (free or on hold). The faucet serves a wallet once, so a funded
   * wallet was served already: offering it again could only fail (22 Dec, sealed-fixes.md).
   */
  funded: boolean;
  /** A funded wallet the relay may top up ({@link canTopUp}). */
  canTopUp?: boolean;
  /** The faucet sent from this sheet: the money is on its way, not missing. */
  arriving?: boolean;
}): ShortfallWay {
  if (!s.onChain) return "demo";
  if (s.arriving === true) return "arriving";
  if (!s.passkey || s.dripped || s.faucetFailed) return "stuck";
  if (!s.funded) return "faucet";
  return s.canTopUp === true ? "topup" : "stuck";
}

/**
 * The Test USDC row under More, for a funded wallet. The faucet no longer serves a wallet only
 * once (Android QA round 2, 22 Dec): it tops a wallet back up to $250 below $200, every 6 h.
 * `nextAt` is when this browser may ask again, already formatted; null when it may ask now or
 * never asked. The relay keeps the real rule.
 */
export function faucetRowText(
  total: Amount,
  nextAt: string | null,
): { line: string; offer: boolean } {
  const rule = "Tops up to $250 when you drop below $200, every 6 hours.";
  if (total >= TOP_UP_BELOW) return { line: rule, offer: false };
  if (nextAt !== null) return { line: `Next top-up to $250 from ${nextAt}.`, offer: false };
  return { line: "You are below $200: top up to $250 now.", offer: true };
}

/**
 * Is the faucet's note ("Wallet created. Test USDC is on its way.") still news? Only until the
 * money arrives: once the balance is above what it was when the note appeared, the balance says
 * it (Android QA, 22 Dec: the note stayed after funding, approve and charge).
 */
export function noticeStillNews(
  dripped: boolean,
  totalWhenSaid: Amount | null,
  total: Amount | null,
): boolean {
  if (!dripped || total === null) return true;
  return total <= (totalWhenSaid ?? 0n);
}

export function shortfallText(
  free: Amount,
  amount: Amount,
  merchantName: string,
  way: ShortfallWay,
): string {
  const base = `You have ${usdc(free)} free; this hold needs ${usdc(amount)}.`;
  const out = `Decline it, or ask ${merchantName} for a smaller amount.`;
  switch (way) {
    case "faucet":
      return `${base} Get test USDC first, then approve.`;
    case "topup":
      return `${base} Top up your test dollars back to $250, then approve.`;
    case "arriving":
      return `${base} Your test dollars are on their way. Approve once they arrive.`;
    case "stuck":
      return `${base} This wallet cannot cover it now. ${out}`;
    case "demo":
      return `${base} The demo wallet starts with $250 and cannot be topped up. ${out}`;
  }
}

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** The address as sent: trimmed and upper-case. */
export function normalAddress(input: string): string {
  return input.trim().toUpperCase();
}

/**
 * A2-32: a Stellar account (G…) or contract (C…) address, checked like StrKey: 56 base32
 * characters, the right version byte and a CRC16-XModem checksum. Null when it is fine.
 */
export function addressProblem(input: string): string | null {
  // StrKey is upper-case base32; a pasted lower-case address is the same address.
  const s = normalAddress(input);
  if (s === "") return "Enter the address to send to.";
  if (!/^[GC]/.test(s)) return "A Stellar address starts with G or C.";
  if (s.length !== 56 || !/^[A-Z2-7]+$/.test(s)) {
    return "That is not a full Stellar address: it has 56 letters and digits.";
  }
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;
  for (const ch of s) {
    value = (value << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >> bits) & 0xff);
    }
  }
  const body = bytes.slice(0, -2);
  const sum = (bytes.at(-2) ?? 0) | ((bytes.at(-1) ?? 0) << 8);
  let crc = 0;
  for (const byte of body) {
    crc ^= byte << 8;
    for (let k = 0; k < 8; k++)
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  const version = s.startsWith("G") ? 6 << 3 : 2 << 3;
  if (body[0] !== version || crc !== sum) {
    return "That address has a typo: its checksum does not match. Copy it again.";
  }
  return null;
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
/**
 * Under the Send amount, in the words the rest of the wallet uses (Android QA, 22 Dec: it said
 * "100.00 USDC free to send. Held USDC stays put.").
 */
export function sendFreeNote(free: Amount): string {
  return `Up to ${usdc(free)} free to send. Money on hold stays put.`;
}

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

/* ---------- Beta UX phase 2: the guest's hold story in plain words ---------- */

/**
 * The time left on a hold, for "Hold ends by itself in 2d 23h 59m". Minutes are the finest
 * step a guest needs; under a minute it says "less than a minute". Null once it has passed.
 */
export function countdownText(ms: number): string | null {
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "less than a minute";
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  if (d > 0) return `${String(d)}d ${String(h)}h ${String(m)}m`;
  if (h > 0) return `${String(h)}h ${String(m)}m`;
  return `${String(m)}m`;
}

export type StepState = "done" | "now" | "todo" | "skip";

export interface TimelineStep {
  key: "approved" | "charged" | "released";
  title: string;
  state: StepState;
  /** One short line under the title: "$200 set aside", "$140 paid". */
  note: string;
}

/** The released amount a hold's events record, or what the end state implies. */
function releasedOf(h: Pick<HoldRecord, "authorized" | "captured" | "status">): Amount {
  return h.status === "active" ? 0n : h.authorized - h.captured;
}

/**
 * Approved, Charged, Released: where a hold is, for the 3-step timeline. A hold that ends with
 * nothing charged skips "Charged"; an active hold is waiting on the charge.
 */
export function holdTimeline(
  h: Pick<HoldRecord, "authorized" | "captured" | "status">,
): TimelineStep[] {
  const approved: TimelineStep = {
    key: "approved",
    title: "Approved",
    state: "done",
    note: `${usdc(h.authorized)} set aside`,
  };
  if (h.status === "active") {
    return [
      approved,
      h.captured > 0n
        ? {
            key: "charged",
            title: "Charged",
            state: "done",
            note: `${usdc(h.captured)} paid so far`,
          }
        : { key: "charged", title: "Charged", state: "now", note: "Only the final amount" },
      { key: "released", title: "Released", state: "todo", note: "The rest comes back" },
    ];
  }
  const back = releasedOf(h);
  const charged: TimelineStep =
    h.captured > 0n
      ? { key: "charged", title: "Charged", state: "done", note: `${usdc(h.captured)} paid` }
      : { key: "charged", title: "Charged", state: "skip", note: "Nothing charged" };
  const released: TimelineStep = {
    key: "released",
    title: h.status === "expired" ? "Ended" : "Released",
    state: "done",
    note:
      back > 0n
        ? h.status === "expired"
          ? `${usdc(back)} back on its own`
          : `${usdc(back)} back, instantly`
        : "Nothing left to return",
  };
  return [approved, charged, released];
}

/** The plain result of a closed hold, as the guest's headline and the line under it. */
export function holdResult(
  h: Pick<HoldRecord, "merchantName" | "authorized" | "captured" | "status">,
): { title: string; detail: string } {
  const back = releasedOf(h);
  if (h.status === "expired") {
    return {
      title: `The hold ended. All ${usdc(h.authorized - h.captured)} is back in your balance`,
      detail: "Nobody had to press anything. Once the time was up, nobody could charge it.",
    };
  }
  if (h.captured === 0n) {
    return {
      title: `Nothing charged, ${usdc(back)} back in your balance`,
      detail: `${h.merchantName} released the whole hold. It never left your wallet.`,
    };
  }
  if (back <= 0n) {
    return {
      title: `${usdc(h.captured)} charged`,
      detail: `${h.merchantName} charged the full hold. Nothing else moved.`,
    };
  }
  return {
    title: `${usdc(h.captured)} charged, ${usdc(back)} back in your balance`,
    detail: `Released the moment ${h.merchantName} charged. No waiting days for a refund.`,
  };
}

/** "If nothing is charged by 24 Dec, 12:00, all $200 comes back on its own." */
export function expiryLine(
  h: Pick<HoldRecord, "authorized" | "captured" | "expiresAt">,
  time?: Omit<TimeOptions, "zone">,
): string {
  const left = h.authorized - h.captured;
  return h.captured > 0n
    ? `If nothing more is charged by ${when(h.expiresAt, time)}, the ${usdc(left)} left comes back on its own.`
    : `If nothing is charged by ${when(h.expiresAt, time)}, all ${usdc(left)} comes back on its own.`;
}

/** The legend under the wallet bar: who holds what, and what is free to use. */
export function walletLegend(
  free: Amount,
  active: readonly Pick<HoldRecord, "merchantName" | "authorized" | "captured">[],
): { held: string | null; free: string } {
  const left = active.map((h) => h.authorized - h.captured).filter((a) => a > 0n);
  const total = left.reduce((a, b) => a + b, 0n);
  const names = [...new Set(active.map((h) => h.merchantName))];
  const held =
    total === 0n
      ? null
      : names.length === 1
        ? `${usdc(total)} on hold for ${names[0] ?? ""}`
        : `${usdc(total)} on hold for ${String(names.length)} merchants`;
  return { held, free: `${usdc(free)} free to use` };
}
