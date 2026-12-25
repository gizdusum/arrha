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
import { en, msg, type T } from "../../../lib/i18n/translate.ts";
import { formatMoney, parseUsdc } from "../../../lib/arrha/amount.ts";
import { UNANSWERED, errorText } from "../../../lib/arrha/action.ts";
import { EARLIER_TRY, LOST_ANSWER, WAIT_LINE } from "../../../lib/arrha/sent.ts";
import { isNetworkTrouble } from "../../../lib/passkey/network-trouble.ts";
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
  t: T = en,
) {
  return t("{merchant} asks to hold {amount} until {until}.", {
    merchant: h.merchantName,
    amount: usdc(h.authorized),
    until: until(h.expiresAt, { ...time, t }),
  });
}

/** The limits of a hold, in plain words, for the approval sheet. */
export function holdLimits(
  h: Pick<HoldRecord, "authorized" | "expiresAt">,
  onChain: boolean,
  time?: Omit<TimeOptions, "zone">,
  t: T = en,
): { cap: string; until: string; note: string } {
  const end = until(h.expiresAt, { ...time, t });
  return {
    cap: t("Up to {amount}", { amount: usdc(h.authorized) }),
    until: onChain ? t("{end}, or a little earlier", { end }) : end,
    note: onChain
      ? t(
          "The money stays in your wallet until the merchant takes some of it. Whatever they do not take is free again when they release it or the hold ends. The network keeps its own clock, so the hold can end a few seconds early.",
        )
      : t(
          "The money stays in your wallet until the merchant takes some of it. Whatever they do not take is free again when they release it or the hold ends.",
        ),
  };
}

/** W-03: why "Create wallet with passkey" is unavailable here. */
export function cannotCreateText(backend: "mock" | "smart-account", t: T = en): string {
  return t(
    backend === "mock"
      ? "Passkey wallets need the testnet build. This offline demo uses a demo wallet."
      : "This build has no fee sponsor set up, so it cannot create wallets. Use the offline demo instead.",
  );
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
export function walletErrorText(e: unknown, action: "connect" | "create", t: T = en): string {
  if (isPasskeyCancel(e)) {
    return t(
      action === "connect"
        ? "No passkey was used. If you have an Arrha wallet on this device, try again; otherwise create one."
        : "No passkey was made, so no wallet was created. Try again when you are ready.",
    );
  }
  if (isStaleWalletError(e)) {
    return action === "connect"
      ? t(
          "The wallet of this passkey is from an older version of Arrha, or from before the test network was reset, so it can no longer be opened. Create a new wallet to keep testing. Test money only, nothing real is lost.",
        )
      : t.message(STALE_WALLET_LINE);
  }
  if (isNetworkTrouble(e)) return t("The test network did not answer. Try again in a moment.");
  const raw = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  const text = raw.trim() !== "" && e instanceof Error ? errorText(e) : raw;
  if (text.trim() === "" || RAW_BROWSER.test(text)) {
    return t(
      action === "connect"
        ? "Your passkey could not be used here. Nothing was opened. Try again, or create a wallet."
        : "The passkey could not be made on this device. Nothing was created. Try again.",
    );
  }
  return t.message(text);
}

/** What failed and whether money moved, for `ChainProgress` in its `failed` state. */
export interface Failure {
  error: string;
  moved: string;
  cancelled: boolean;
  /** It was sent, or may have been: no second try until the chain settles it (lib/arrha/sent.ts). */
  pending?: true;
  /** Refused because of an earlier try, so this one was never sent. */
  earlier?: true;
}

/**
 * What to say of `f` once the chain, read late enough, settled it without showing it: nothing
 * for a try that was never sent (the earlier one is settled), otherwise that it did not land.
 */
export function settledFailure(f: Failure, t: T = en): Failure | null {
  if (f.earlier) return null;
  return {
    error: t("It did not go through: the test network has no trace of it."),
    moved: t("Nothing moved."),
    cancelled: false,
  };
}

/**
 * Why a decline did not close the request. It never says that nothing was held: only the chain
 * knows, and it was not read, or it shows the hold (Android retest, 24 Dec).
 */
export function declineFailure(e: unknown, t: T = en): string {
  const said = t.message(errorText(e));
  if (e instanceof HoldError && (e.code === "PENDING" || e.code === "BAD_STATE")) return said;
  return `${withStop(said)} ${t("The request is still open.")}`;
}

/** C-04: an approve, send or removal that did not go through. */
export function actionFailure(
  e: unknown,
  ctx: { free?: Amount | null; amount?: Amount },
  t: T = en,
): Failure {
  if (isPasskeyCancel(e)) return { error: "", moved: t("Nothing was signed."), cancelled: true };
  if (isStaleWalletError(e))
    return { error: t.message(STALE_WALLET_LINE), moved: t("Nothing moved."), cancelled: false };
  if (e instanceof HoldError) {
    switch (e.code) {
      case "INSUFFICIENT_FUNDS":
        return {
          error:
            ctx.free !== undefined && ctx.free !== null && ctx.amount !== undefined
              ? t(
                  "You have {free} free, less than the {amount} needed. Add test USDC and try again.",
                  {
                    free: usdc(ctx.free),
                    amount: usdc(ctx.amount),
                  },
                )
              : `${withStop(t.message(e.message))} ${t("Add test USDC and try again.")}`,
          moved: t("Nothing moved."),
          cancelled: false,
        };
      case "PENDING":
        return {
          error:
            e.message === LOST_ANSWER || e.message === EARLIER_TRY
              ? t(e.message)
              : t("Sent, but not confirmed yet. It may still land within a minute."),
          moved: t(WAIT_LINE),
          cancelled: false,
          pending: true,
          ...(e.message === EARLIER_TRY ? { earlier: true as const } : {}),
        };
      case "EXPIRED":
        return {
          error: t("This request has expired."),
          moved: t("Nothing moved."),
          cancelled: false,
        };
      case "BAD_STATE":
      case "INVALID_AMOUNT":
      case "NOT_FOUND":
      case "OVER_CAPTURE":
      case "WRONG_SIGNER":
      case "CHANGED":
      case "RELEASE_AGAIN":
        return {
          error: withStop(t.message(e.message)),
          moved: t("Nothing moved."),
          cancelled: false,
        };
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
    return { error: t(UNANSWERED), moved: t("Nothing moved."), cancelled: false };
  }
  if (refusal)
    return {
      error: withStop(t.message(errorText(refusal))),
      moved: t("Nothing moved."),
      cancelled: false,
    };
  const text = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  const shown = e instanceof Error ? errorText(e) : text;
  return {
    error:
      text.trim() !== "" && !RAW_BROWSER.test(text)
        ? withStop(t.message(shown))
        : t("That did not go through."),
    moved: t("Nothing moved."),
    cancelled: false,
  };
}

/** A send the guest just tried, with the hashes of the sends known before it. */
export interface TriedSend {
  to: string;
  amount: Amount;
  /** When it was tried (ms, this device's clock). */
  at: number;
  known: ReadonlySet<string>;
}

/** The device's clock and the network's can differ by this much. */
const CLOCK_SKEW_MS = 5 * 60_000;

/** The try as the chain shows it, if it went through although its answer was lost. */
export function landedSend(
  tried: TriedSend,
  transfers: readonly TransferRecord[],
): TransferRecord | null {
  return (
    transfers.find(
      (s) =>
        s.to === tried.to &&
        s.amount === tried.amount &&
        !tried.known.has(s.txHash) &&
        Date.parse(s.at) >= tried.at - CLOCK_SKEW_MS,
    ) ?? null
  );
}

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
  if (isNetworkTrouble(e)) return true;
  for (let cur = e, depth = 0; cur instanceof Error && depth < 5; depth++) {
    if (cur instanceof TypeError || cur.name === "RpcTimeout" || isNetworkTrouble(cur)) return true;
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
  t: T = en,
): { title: string; detail: string; moved: string } {
  const holds = active
    .map((h) => ({ name: h.merchantName, left: h.authorized - h.captured, until: h.expiresAt }))
    .filter((h) => h.left > 0n);
  const parts = holds.map((h) =>
    t("{amount} for {merchant} until {until}", {
      amount: usdc(h.left),
      merchant: h.name,
      until: when(h.until, { ...time, t }),
    }),
  );
  return {
    title: t("You can send up to {amount}.", { amount: usdc(free) }),
    detail:
      parts.length === 0
        ? t("The rest is held for a merchant.")
        : t("The rest is held: {holds}.", { holds: joinAnd(parts, t) }),
    moved: t(
      "Nothing moved. Your wallet keeps held money in place until the merchant charges or releases it, or the hold ends.",
    ),
  };
}

function joinAnd(parts: string[], t: T): string {
  if (parts.length <= 1) return parts.join("");
  return t("{list} and {last}", { list: parts.slice(0, -1).join("; "), last: parts.at(-1) ?? "" });
}

/** W-11: how a closed hold ended, from the guest's side. */
export function closedOutcome(
  h: Pick<HoldRecord, "merchantName" | "authorized" | "captured" | "status">,
  t: T = en,
): string {
  const back = h.authorized - h.captured;
  if (h.captured === 0n) {
    return h.status === "expired"
      ? t("Expired. Nothing was taken; {amount} is free again.", { amount: usdc(h.authorized) })
      : t("Released in full. Nothing was taken.");
  }
  if (back <= 0n) {
    return t("{merchant} took {amount}.", {
      merchant: h.merchantName,
      amount: usdc(h.captured),
    });
  }
  return t("{merchant} took {amount}; {back} is free again in your wallet.", {
    merchant: h.merchantName,
    amount: usdc(h.captured),
    back: usdc(back),
  });
}

/** One history row: what happened and the signed amount (W-10). */
export interface HistoryRow {
  id: string;
  /** When it happened, or null when nobody knows: then no time is shown. */
  at: string | null;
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
  /** The newest event in the group whose time is known, for ordering. */
  at: string;
  rows: HistoryRow[];
}

function holdEventRow(h: HoldRecord, e: HoldRecord["events"][number], i: number, t: T): HistoryRow {
  const amt = e.amount !== undefined ? usdc(e.amount) : "";
  const base = { id: `${h.id}-${String(i)}`, at: e.at, txHash: e.txHash ?? null };
  switch (e.kind) {
    case "approved":
      return {
        ...base,
        text: t("You approved"),
        amount: amt ? t("{amount} held", { amount: amt }) : "",
        tone: "held",
      };
    case "declined":
      return { ...base, text: t("You declined"), amount: "", tone: "none" };
    case "cancelled":
      return { ...base, text: t("Merchant withdrew the request"), amount: "", tone: "none" };
    case "captured":
      return {
        ...base,
        text: t("Merchant charged"),
        amount: amt ? t.money(`−${amt}`) : "",
        tone: "out",
      };
    case "released":
      return {
        ...base,
        text: t("Merchant released the rest"),
        amount: amt ? t("+{amount} free", { amount: amt }) : "",
        tone: "back",
      };
    case "expired":
      return {
        ...base,
        text: t("Hold expired"),
        amount: amt ? t("+{amount} free", { amount: amt }) : "",
        tone: "back",
      };
    case "requested":
      return { ...base, text: "", amount: "", tone: "none" };
  }
}

/** The guest's history: holds grouped with their events, and sends, newest first. */
export function historyGroups(
  holds: readonly HoldRecord[],
  transfers: readonly TransferRecord[] = [],
  t: T = en,
): HistoryGroup[] {
  const sends = transfers.map((s): HistoryGroup => ({
    id: `send-${s.txHash}-${s.to}`,
    title: null,
    detail: null,
    at: s.at,
    rows: [
      {
        id: `send-${s.txHash}-${s.to}`,
        at: s.at,
        text: t("You sent to {address}", { address: shortAddress(s.to) }),
        amount: t.money(`−${usdc(s.amount)}`),
        tone: "out",
        txHash: s.txHash.startsWith("mock-") ? null : s.txHash,
      },
    ],
  }));
  const groups = holds.flatMap((h): HistoryGroup[] => {
    const rows = h.events
      .map((e, i) => ({ e, i }))
      .filter(({ e }) => e.kind !== "requested")
      .map(({ e, i }) => holdEventRow(h, e, i, t));
    if (rows.length === 0) return [];
    return [
      {
        id: h.id,
        title: h.merchantName,
        detail: [h.reference, t.money(usdc(h.authorized))].filter((x) => x !== "").join(" · "),
        at: rows.flatMap((r) => r.at ?? []).at(-1) ?? h.createdAt,
        rows,
      },
    ];
  });
  return groups.concat(sends).sort((a, b) => b.at.localeCompare(a.at));
}

/** A2-26: a link to a request that is no longer open. Neutral: the reader may not be the payer. */
const CLOSED_WORDS: Record<HoldRecord["status"], string> = {
  requested: msg("it is still open"),
  declined: msg("it was declined"),
  cancelled: msg("the merchant withdrew it"),
  active: msg("it was approved"),
  captured: msg("the merchant charged it"),
  released: msg("the merchant released it"),
  expired: msg("it expired"),
};

export function closedRequestText(
  h: Pick<HoldRecord, "merchantName" | "authorized" | "reference" | "status">,
  t: T = en,
): string {
  return t("The {amount} request from {merchant}{ref} is closed: {how}.", {
    amount: usdc(h.authorized),
    merchant: h.merchantName,
    ref: h.reference ? ` (${h.reference})` : "",
    how: t(CLOSED_WORDS[h.status]),
  });
}

/** A2-27: the hold limit, said only when it is close (10 or more of 14 used). */
export function slotsNote(used: number, max: number, t: T = en): string | null {
  if (used < max - 4) return null;
  return t(
    used >= max
      ? "Your wallet is full: {max} holds at once. Remove closed ones to make room."
      : "You can have {max} holds at once. Remove closed ones to make room.",
    { max },
  );
}

/**
 * A2-23: free funds below the amount, said before the guest tries, with the way out. The
 * testnet faucet is offered only while it can still help (once per wallet); otherwise the
 * honest next step is to decline or ask for less.
 */
export type ShortfallWay = "faucet" | "topup" | "arriving" | "held" | "stuck" | "demo";

/**
 * The relay tops a wallet back up to 250 while it holds less than this, once per
 * {@link TOP_UP_EVERY_MS} (packages/relay faucet `topUpRules`), so a judge can run the demo
 * again after one run left $110 (Android QA, 22 Dec).
 */
export const TOP_UP_BELOW = parseUsdc("200");
/** What a top-up brings the whole wallet back to, money on hold included. */
export const TOP_UP_TO = parseUsdc("250");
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

/**
 * When enough of the money on hold is free again for `amount`: the holds end one after another,
 * the soonest first. ISO time, or null when even all of them together do not reach it.
 */
export function freeAgainAt(
  holds: readonly { authorized: Amount; captured: Amount; expiresAt: string }[],
  free: Amount,
  amount: Amount,
): string | null {
  let sum = free;
  for (const h of [...holds].sort((a, b) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt))) {
    sum += h.authorized - h.captured;
    if (sum >= amount) return h.expiresAt;
  }
  return null;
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
  /**
   * The wallet has the money, but other holds occupy it: they have to end first, or a top-up (to
   * $250 with the money on hold counted) has to be enough on its own (iPhone test, 24 Dec).
   */
  onHold?: { covers: boolean; topUpCovers: boolean };
  /** The faucet sent from this sheet: the money is on its way, not missing. */
  arriving?: boolean;
  /** The faucet was asked from this sheet and has not answered yet (seconds): keep its offer. */
  asking?: boolean;
}): ShortfallWay {
  if (!s.onChain) return s.onHold?.covers === true ? "held" : "demo";
  if (s.arriving === true) return "arriving";
  if (s.asking === true) return s.funded ? "topup" : "faucet";
  const none = s.onHold?.covers === true ? "held" : "stuck";
  if (!s.passkey || s.dripped || s.faucetFailed) return none;
  if (!s.funded) return "faucet";
  return s.canTopUp === true && s.onHold?.topUpCovers !== false ? "topup" : none;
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
  t: T = en,
): { line: string; offer: boolean } {
  const rule = t("Tops up to $250 when you drop below $200, every 6 hours.");
  if (total >= TOP_UP_BELOW) return { line: rule, offer: false };
  if (nextAt !== null) {
    return { line: t("Next top-up to $250 from {time}.", { time: nextAt }), offer: false };
  }
  return { line: t("You are below $200: top up to $250 now."), offer: true };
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
  t: T = en,
  /** For "held": what other holds keep, when enough of it is free again (formatted; null when
   * only after this request has ended), and whether a new wallet comes with test money. */
  held: { amount: Amount; until: string | null; newWallet: boolean } | null = null,
): string {
  const base = t("You have {free} free; this hold needs {amount}.", {
    free: usdc(free),
    amount: usdc(amount),
  });
  const out = t("Decline it, or ask {merchant} for a smaller amount.", { merchant: merchantName });
  switch (way) {
    case "faucet":
      return `${base} ${t("Get test USDC first, then approve.")}`;
    case "topup":
      return `${base} ${t("Top up your test dollars back to $250, then approve.")}`;
    case "arriving":
      return `${base} ${t("Your test dollars are on their way. Approve once they arrive.")}`;
    case "held": {
      const why = t("Other holds keep {amount} of your money.", {
        amount: usdc(held?.amount ?? 0n),
      });
      const next = held?.until
        ? t("Enough of it is free again by {time}, or sooner if they are charged or released.", {
            time: held.until,
          })
        : t("It may not be free again before this request ends.");
      const fresh = held?.newWallet ? ` ${t("A new wallet starts with $250.")}` : "";
      return `${base} ${why} ${next} ${out}${fresh}`;
    }
    case "stuck":
      return `${base} ${t("This wallet cannot cover it now.")} ${out}`;
    case "demo":
      return `${base} ${t("The demo wallet starts with $250 and cannot be topped up.")} ${out}`;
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
export function addressProblem(input: string, t: T = en): string | null {
  // StrKey is upper-case base32; a pasted lower-case address is the same address.
  const s = normalAddress(input);
  if (s === "") return t("Enter the address to send to.");
  if (!/^[GC]/.test(s)) return t("A Stellar address starts with G or C.");
  if (s.length !== 56 || !/^[A-Z2-7]+$/.test(s)) {
    return t("That is not a full Stellar address: it has 56 letters and digits.");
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
    return t("That address has a typo: its checksum does not match. Copy it again.");
  }
  return null;
}

/**
 * How fresh the figures are (C-06): "Updated just now", "Updated 8 s ago", "Updated 3 min ago",
 * then the clock time.
 */
export function updatedAgo(updatedAt: number, now: number, t: T = en): string {
  const s = Math.max(0, Math.floor((now - updatedAt) / 1000));
  if (s < 5) return t("Updated just now");
  if (s < 60) return t("Updated {n} s ago", { n: s });
  if (s < 3600) return t("Updated {n} min ago", { n: Math.floor(s / 60) });
  return t("Updated at {time}", { time: formatTime(updatedAt, { t }) });
}

/** What the history says about the sends read (W-10); null when there is nothing to say. */
/**
 * Under the Send amount, in the words the rest of the wallet uses (Android QA, 22 Dec: it said
 * "100.00 USDC free to send. Held USDC stays put.").
 */
export function sendFreeNote(free: Amount, t: T = en): string {
  return t("Up to {amount} free to send. Money on hold stays put.", { amount: usdc(free) });
}

export function sendsNote(
  transfers: { value: readonly TransferRecord[] | null; error: string | null; loaded: boolean },
  onChain: boolean,
  t: T = en,
): { text: string; problem: boolean } | null {
  if (transfers.value === null) {
    if (transfers.error) {
      return {
        text: t(
          "Couldn't load your sends from the test network, so they are missing here. Arrha tries again every 15 s.",
        ),
        problem: true,
      };
    }
    return { text: t("Loading your sends…"), problem: false };
  }
  if (transfers.error) {
    return {
      text: t(
        "Couldn't refresh your sends; the newest ones may be missing. Arrha tries again every 15 s.",
      ),
      problem: true,
    };
  }
  return onChain
    ? { text: t("Sends from the last 7 days, read from the test network."), problem: false }
    : null;
}

/* ---------- Beta UX phase 2: the guest's hold story in plain words ---------- */

/**
 * The time left on a hold, for "Hold ends by itself in 2d 23h 59m". Minutes are the finest
 * step a guest needs; under a minute it says "less than a minute". Null once it has passed.
 */
export function countdownText(ms: number, t: T = en): string | null {
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const min = Math.floor(ms / 60_000);
  if (min < 1) return t("less than a minute");
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  if (d > 0) return t("{d}d {h}h {m}m", { d, h, m });
  if (h > 0) return t("{h}h {m}m", { h, m });
  return t("{m}m", { m });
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
  t: T = en,
): TimelineStep[] {
  const approved: TimelineStep = {
    key: "approved",
    title: t("Approved##step"),
    state: "done",
    note: t("{amount} set aside", { amount: usdc(h.authorized) }),
  };
  if (h.status === "active") {
    return [
      approved,
      h.captured > 0n
        ? {
            key: "charged",
            title: t("Charged##step"),
            state: "done",
            note: t("{amount} paid so far", { amount: usdc(h.captured) }),
          }
        : {
            key: "charged",
            title: t("Charged##step"),
            state: "now",
            note: t("The merchant sets the amount"),
          },
      {
        key: "released",
        title: t("Released##step"),
        state: "todo",
        note: t("The rest comes back"),
      },
    ];
  }
  const back = releasedOf(h);
  const charged: TimelineStep =
    h.captured > 0n
      ? {
          key: "charged",
          title: t("Charged##step"),
          state: "done",
          note: t("{amount} paid", { amount: usdc(h.captured) }),
        }
      : { key: "charged", title: t("Charged##step"), state: "skip", note: t("Nothing charged") };
  const released: TimelineStep = {
    key: "released",
    title: h.status === "expired" ? t("Ended##step") : t("Released##step"),
    state: "done",
    note:
      back > 0n
        ? h.status === "expired"
          ? t("{amount} back on its own", { amount: usdc(back) })
          : t("{amount} back, instantly", { amount: usdc(back) })
        : t("Nothing left to return"),
  };
  return [approved, charged, released];
}

/** The plain result of a closed hold, as the guest's headline and the line under it. */
export function holdResult(
  h: Pick<HoldRecord, "merchantName" | "authorized" | "captured" | "status">,
  t: T = en,
): { title: string; detail: string } {
  const back = releasedOf(h);
  if (h.status === "expired" && h.captured === 0n) {
    return {
      title: t("The hold ended. All {amount} is back in your balance", { amount: usdc(back) }),
      detail: t("Nobody had to press anything. Once the time was up, nobody could charge it."),
    };
  }
  if (h.captured === 0n) {
    return {
      title: t("Nothing charged, {amount} back in your balance", { amount: usdc(back) }),
      detail: t("{merchant} released the whole hold. It never left your wallet.", {
        merchant: h.merchantName,
      }),
    };
  }
  if (back <= 0n) {
    return {
      title: t("{amount} charged", { amount: usdc(h.captured) }),
      detail: t("{merchant} charged the full hold. Nothing else moved.", {
        merchant: h.merchantName,
      }),
    };
  }
  return {
    title: t("{amount} charged, {back} back in your balance", {
      amount: usdc(h.captured),
      back: usdc(back),
    }),
    detail:
      h.status === "expired"
        ? t("The rest came back by itself when the hold ended.")
        : t("Released the moment {merchant} charged. No waiting days for a refund.", {
            merchant: h.merchantName,
          }),
  };
}

/** "If nothing is charged by 24 Dec, 12:00, all $200 comes back on its own." */
export function expiryLine(
  h: Pick<HoldRecord, "authorized" | "captured" | "expiresAt">,
  time?: Omit<TimeOptions, "zone">,
  t: T = en,
): string {
  const amount = usdc(h.authorized - h.captured);
  const at = when(h.expiresAt, { ...time, t });
  return h.captured > 0n
    ? t("If nothing more is charged by {until}, the {amount} left comes back on its own.", {
        until: at,
        amount,
      })
    : t("If nothing is charged by {until}, all {amount} comes back on its own.", {
        until: at,
        amount,
      });
}

/** Whether another merchant with this very name holds money too: names are not verified. */
export function hasNamesake(
  h: Pick<HoldRecord, "merchant" | "merchantName">,
  active: readonly Pick<HoldRecord, "merchant" | "merchantName">[],
): boolean {
  return active.some((o) => o.merchantName === h.merchantName && o.merchant !== h.merchant);
}

/**
 * The legend under the wallet bar: who holds what, and what is free to use. Merchants are told
 * apart by address: anyone can type a name (Android test, 24 Dec: two of them read as one).
 */
export function walletLegend(
  free: Amount,
  active: readonly Pick<HoldRecord, "merchant" | "merchantName" | "authorized" | "captured">[],
  t: T = en,
): { held: string | null; free: string } {
  const left = active.map((h) => h.authorized - h.captured).filter((a) => a > 0n);
  const total = left.reduce((a, b) => a + b, 0n);
  const merchants = new Set(active.map((h) => h.merchant));
  const held =
    total === 0n
      ? null
      : merchants.size === 1
        ? t("{amount} on hold for {merchant}", {
            amount: usdc(total),
            merchant: active[0]?.merchantName ?? "",
          })
        : t("{amount} on hold for {count} merchants", {
            amount: usdc(total),
            count: merchants.size,
          });
  return { held, free: t("{amount} free to use", { amount: usdc(free) }) };
}
