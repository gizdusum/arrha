/**
 * Pure helpers for the merchant front desk (`/merchant`). No React, no chain, so they can be
 * unit tested with the node test runner.
 */
import { formatMoney } from "../arrha/amount.ts";
import type { Amount, HoldEvent, HoldRecord } from "../arrha/types.ts";
import {
  EARLIER_TRY,
  LOST_ANSWER,
  RELEASE_AGAIN,
  RELEASE_AGAIN_NEXT,
  settledBy,
} from "../arrha/sent.ts";
import { en, msg, type T } from "../i18n/translate.ts";

/**
 * The merchant's holds: the chain-backed list plus the requests kept in this browser.
 *
 * On testnet the merchant list waits for a chain scan, so a request made a moment ago is not in
 * it yet (audit M-01). Requests read from local storage are merged in by id, so a request shows
 * in "Open holds" with "Show QR" and "Cancel" the moment it is created. When both lists know a
 * hold, the newer record wins (a cancel made here is newer than a stale scan); on a tie the chain
 * list wins, because it carries the verification.
 */
export function mergeDeskHolds(
  chain: readonly HoldRecord[],
  local: readonly HoldRecord[],
  merchant: string,
): HoldRecord[] {
  const byId = new Map<string, HoldRecord>();
  for (const h of chain) byId.set(h.id, h);
  for (const h of local) {
    if (h.merchant !== merchant) continue;
    const known = byId.get(h.id);
    if (!known || h.updatedAt > known.updatedAt) byId.set(h.id, h);
  }
  return [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Requests waiting for the guest and holds that can still be captured. */
export function isOpen(h: HoldRecord): boolean {
  return h.status === "requested" || h.status === "active";
}

/** What is left to capture on a hold. Never negative. */
export function remainingOf(h: HoldRecord): Amount {
  const left = h.authorized - h.captured;
  return left > 0n ? left : 0n;
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/**
 * Time left in front-desk terms: "2 days 23 h left", "58 min left", "Expired". For a request
 * still waiting for the guest: "3 days left to approve" (audit A2-33, A2-35).
 */
export function timeLeft(
  expiresAt: string,
  now: Date,
  of: "hold" | "request" = "hold",
  t: T = en,
): string {
  const ms = new Date(expiresAt).getTime() - now.getTime();
  if (ms <= 0) return t("Expired");
  const left = (time: string) =>
    of === "request" ? t("{time} left to approve", { time }) : t("{time} left", { time });
  if (ms < MIN) return left(t("Less than a minute"));
  if (ms < HOUR) return left(t("{m} min", { m: Math.floor(ms / MIN) }));
  if (ms < DAY) {
    const h = Math.floor(ms / HOUR);
    const m = Math.floor((ms % HOUR) / MIN);
    return left(m > 0 ? t("{h} h {m} min", { h, m }) : t("{h} h", { h }));
  }
  const d = Math.floor(ms / DAY);
  const h = Math.floor((ms % DAY) / HOUR);
  const days = d === 1 ? t("1 day") : t("{d} days", { d });
  return left(h > 0 ? `${days} ${t("{h} h", { h })}` : days);
}

/** True in the last hour of a hold, when the desk should capture or release soon. */
export function endsSoon(expiresAt: string, now: Date): boolean {
  const ms = new Date(expiresAt).getTime() - now.getTime();
  return ms > 0 && ms <= HOUR;
}

/** The amount given back to the guest when a hold closed: what was not captured. */
export function releasedOf(h: HoldRecord): Amount {
  return h.status === "captured" || h.status === "released" || h.status === "expired"
    ? remainingOf(h)
    : 0n;
}

/** "$140": the desk's money words (beta UX phase 1); the exact USDC stays in "Details". */
const usdc = (a: Amount) => formatMoney(a);

/** One line that says how a closed hold ended, money first (audit M-06). */
export function outcomeLine(h: HoldRecord, t: T = en): string {
  const released = releasedOf(h);
  const charged = usdc(h.captured);
  switch (h.status) {
    case "captured":
      return released > 0n
        ? t("Charged {charged} · released {released}", { charged, released: usdc(released) })
        : t("Charged {amount}", { amount: charged });
    case "released":
      return h.captured > 0n
        ? t("Charged {charged} · released {released}", { charged, released: usdc(released) })
        : t("Released {amount} to the guest", { amount: usdc(released) });
    case "expired":
      return h.captured > 0n
        ? t("Expired · charged {charged}, {released} back to the guest", {
            charged,
            released: usdc(released),
          })
        : t("Expired · {amount} back to the guest", { amount: usdc(released) });
    case "declined":
      return t("Declined by the guest · nothing was held");
    case "cancelled":
      return t("Cancelled before the guest approved · nothing was held");
    case "requested":
      return t("Waiting for the guest to approve {amount}", { amount: usdc(h.authorized) });
    case "active":
      return h.captured > 0n
        ? t("Charged {charged} · {held} still held", { charged, held: usdc(remainingOf(h)) })
        : t("{amount} held", { amount: usdc(h.authorized) });
  }
}

/** The hold as `HoldBar` amounts: captured, still held, released back to the guest. */
export function barAmounts(h: HoldRecord): { held: Amount; captured: Amount; released: Amount } {
  if (h.status === "active") return { held: remainingOf(h), captured: h.captured, released: 0n };
  return { held: 0n, captured: h.captured, released: releasedOf(h) };
}

/** What the desk is about to do, worded for the confirmation step (audit M-04). */
export type MoneyAction = { kind: "capture"; amount: Amount; final: boolean } | { kind: "release" };

/**
 * Set when a capture asks for more than is left. The desk still lets it go to the chain, so the
 * demo can show the hold contract refusing it; the confirmation says so first.
 */
export function overCaptureWarning(h: HoldRecord, amount: Amount, t: T = en): string | null {
  const left = remainingOf(h);
  return amount > left
    ? t("That is more than the {left} left. The network will refuse it and nothing will move.", {
        left: usdc(left),
      })
    : null;
}

/** What `ConfirmAction` needs for a money action on this hold. */
export function confirmInput(
  h: HoldRecord,
  action: MoneyAction,
): { kind: "capture" | "release"; amount: Amount; releaseRest?: Amount; keepHeld?: Amount } {
  const left = remainingOf(h);
  if (action.kind === "release") return { kind: "release", amount: left };
  const rest = action.amount >= left ? 0n : left - action.amount;
  return action.final
    ? { kind: "capture", amount: action.amount, releaseRest: rest }
    : { kind: "capture", amount: action.amount, keepHeld: rest };
}

/** What `Receipt` needs after a money action, from the hold before and after it. */
export function receiptInput(
  before: HoldRecord,
  after: HoldRecord,
  action: MoneyAction,
  since: string,
): {
  kind: "capture" | "release";
  amount: Amount;
  released?: Amount;
  remaining?: Amount;
  txHash: string | null;
} {
  const hashOf = (kind: HoldEvent["kind"]) =>
    [...after.events].reverse().find((e) => e.kind === kind && e.at !== null && e.at >= since)
      ?.txHash ?? null;
  if (action.kind === "release") {
    return { kind: "release", amount: remainingOf(before), txHash: hashOf("released") };
  }
  const captured = after.captured - before.captured;
  const amount = captured > 0n ? captured : action.amount;
  return isOpen(after)
    ? { kind: "capture", amount, remaining: remainingOf(after), txHash: hashOf("captured") }
    : { kind: "capture", amount, released: releasedOf(after), txHash: hashOf("captured") };
}

/** One transaction of a hold, for the closed row's list. */
export interface TxLine {
  text: string;
  txHash: string | null;
}

/** Transaction links for a closed row: every event that carries a hash. */
export function txEvents(h: HoldRecord, t: T = en): TxLine[] {
  const out: TxLine[] = [];
  for (const e of h.events) {
    const text = eventText(e, t);
    if (text && e.txHash) out.push({ text, txHash: e.txHash });
  }
  return out;
}

function eventText(e: HoldEvent, t: T): string | null {
  const amount = e.amount !== undefined ? usdc(e.amount) : null;
  switch (e.kind) {
    case "captured":
      return amount ? t("Charged {amount}", { amount }) : t("Charged");
    case "released":
      return amount ? t("Released {amount} to the guest", { amount }) : t("Released to the guest");
    case "approved":
      return amount ? t("Guest approved {amount}", { amount }) : t("Guest approved");
    case "requested":
    case "declined":
    case "cancelled":
    case "expired":
      return null;
  }
}

/**
 * A failed money action in front-desk words: what happened, whether money moved, what to do
 * next (audit C-04). `moved` is what the chain shows moved during the attempt, if anything.
 */
export interface FailureCopy {
  title: string;
  moved: string;
  next: string;
}

/** A charge or release of unknown fate that the chain, read late enough, does not show. */
export const SETTLED_NO = msg("It did not go through: the test network has no trace of it.");

/** Whether an open question about `hold` is out of date: the hold is no longer what it asks about. */
export function questionOver(
  action: MoneyAction | { kind: "cancel" },
  seen: Amount,
  hold: HoldRecord,
): boolean {
  if (action.kind === "cancel") return hold.status !== "requested";
  return hold.status !== "active" || hold.captured !== seen;
}

/** The states of a hold in the order it goes through them. */
const STAGE: Record<HoldRecord["status"], number> = {
  requested: 0,
  cancelled: 1,
  declined: 1,
  active: 2,
  captured: 3,
  released: 3,
  expired: 3,
};

/**
 * Whether `hold` moved past the state a row's receipt was written for. A row read before that
 * state is only late, so its receipt stays.
 */
export function movedPast(
  of: Pick<HoldRecord, "status" | "captured">,
  hold: Pick<HoldRecord, "status" | "captured">,
): boolean {
  return STAGE[hold.status] > STAGE[of.status] || hold.captured > of.captured;
}

/**
 * What became of an action that failed on this screen, by the hold as read now:
 * - `landed`: its answer was lost, and the hold shows it. Not a proof that it is ours: another
 *   tab may have charged as much (`HoldBackend.landed` proves it by its transaction).
 * - `checking`: it may still land.
 * - `not-sent`: read late enough, the chain does not have it.
 * - `gone`: it was never sent, because an earlier one was on its way, and that is settled now.
 * - `failed`: it was refused, and that is final.
 */
export type Fate = "landed" | "checking" | "not-sent" | "gone" | "failed";

export function tryFate(
  tried: {
    action: MoneyAction | { kind: "cancel" };
    seen: Amount;
    lostAt: number | null;
    error: string;
  },
  hold: HoldRecord,
  readAt: number | null,
): Fate {
  // A release that was not confirmed in time may still have ended the hold.
  if (tried.lostAt === null)
    return tried.error === RELEASE_AGAIN && hold.status !== "active" ? "landed" : "failed";
  const kind = tried.action.kind;
  // Never sent: whatever the hold shows now is somebody else's (another tab's charge).
  const never = tried.error === EARLIER_TRY;
  if (kind === "capture" ? hold.captured > tried.seen : hold.status === "released")
    return never ? "gone" : "landed";
  // Approved meanwhile: there is no request left to withdraw.
  if (kind === "cancel" && hold.status !== "requested") return "gone";
  if (hold.pending || !settledBy(tried.lostAt, readAt)) return "checking";
  // A withdrawal is never sent; it only waits for the guest's approval.
  return kind === "cancel" || tried.error === EARLIER_TRY ? "gone" : "not-sent";
}

/**
 * The release a final charge still owes: the charge is on chain exactly as agreed ("Charge $140
 * and release $60") and the rest is still held. Null when the hold shows anything else. Only for
 * a charge known to be this one: an equal charge from another tab looks the same.
 */
export function owedRelease(
  action: MoneyAction | { kind: "cancel" },
  seen: Amount,
  hold: Pick<HoldRecord, "status" | "captured"> | null,
): { kind: "release" } | null {
  if (action.kind !== "capture" || !action.final) return null;
  return hold?.status === "active" && hold.captured === seen + action.amount
    ? { kind: "release" }
    : null;
}

/**
 * What a final charge of ours left when its release did not go through: the charge is on chain,
 * so its receipt always shows, whatever the release met (review, 25 Dec: another tab's charge on
 * its way, or landed first). `before` and `after` are for that receipt, with our amount alone;
 * `rest` is the release to offer now, null when it has to wait, nothing is left or the hold has
 * moved on. The charge's event is found by its transaction alone, never by a time: `since` lets
 * the receipt take it whatever this browser's clock says.
 */
export function afterOwnCharge(
  action: { amount: Amount } & MoneyAction,
  seen: Amount,
  before: HoldRecord,
  /** The hold as read after the failure; null when it could not be. */
  fresh: HoldRecord | null,
  /** The charge's own transaction; null when it is not known. */
  txHash: string | null,
  mayRelease: boolean,
): {
  before: HoldRecord;
  after: HoldRecord;
  since: string;
  rest: { kind: "release" } | null;
} {
  const captured = seen + action.amount;
  // A read from before our charge is behind: the backend saw the charge already.
  const read: HoldRecord =
    fresh && fresh.captured >= captured
      ? fresh
      : // Fully charged is closed: there is no rest to release.
        { ...before, captured, status: captured < before.authorized ? before.status : "captured" };
  const after: HoldRecord = {
    ...read,
    // No match: the receipt has no link rather than another desk's.
    events: read.events.filter(
      (e) => e.kind !== "captured" || (txHash !== null && e.txHash === txHash),
    ),
  };
  return {
    before: { ...before, captured: after.captured - action.amount },
    after,
    since: "",
    rest: mayRelease ? owedRelease(action, seen, after) : null,
  };
}

/**
 * Whether the release a proven charge owes may go now: the charge is ours, and the screen is free
 * and still shows that very hold.
 */
export async function mayReleaseNow(
  landed: Promise<boolean>,
  charged: Pick<HoldRecord, "id" | "payer">,
  screen: () => { free: boolean; hold: Pick<HoldRecord, "id" | "payer"> } | null,
): Promise<boolean> {
  if (!(await landed)) return false;
  const now = screen();
  return now?.free === true && now.hold.id === charged.id && now.hold.payer === charged.payer;
}

/** `message` is the English one: it is matched on here, and shown in the reader's language. */
export function failureCopy(
  action: MoneyAction | { kind: "cancel" } | { kind: "create" },
  message: string,
  /** What the chain shows moved during the attempt; null when it could not be read. */
  moved: Amount | null,
  t: T = en,
): FailureCopy {
  const m = message.toLowerCase();
  const said = t.message(message);
  const nothing = t("Nothing moved.");
  const movedText =
    moved === null
      ? t("The desk could not check whether anything moved; this row updates within 15 s.")
      : moved > 0n
        ? t("{amount} was charged before it stopped.", { amount: usdc(moved) })
        : nothing;

  if (action.kind === "create") {
    return {
      title: said,
      moved: t("Nothing was sent to the guest."),
      next: t("Fix it and try again."),
    };
  }
  if (action.kind === "cancel") {
    if (m.includes("already approved")) {
      return {
        title: t("The guest approved this request on their device a moment ago."),
        moved: t("The hold is now live; nothing has been charged."),
        next: t("Find it in Open holds and release it if it is not needed."),
      };
    }
    if (m.includes("may still land")) {
      return {
        title: said,
        moved: t("The request was not cancelled."),
        next: t("Wait for this row to update before you try again."),
      };
    }
    return {
      title: said,
      moved: t("The request was not cancelled."),
      next: t("Try again in a moment."),
    };
  }
  if (message === RELEASE_AGAIN) {
    return {
      title: said,
      moved: t("A release never charges the guest."),
      next: t(RELEASE_AGAIN_NEXT),
    };
  }
  if (message === SETTLED_NO) {
    return { title: said, moved: nothing, next: t("Try again in a moment.") };
  }
  if (m.includes("larger than") || m.includes("more than") || m.includes("over")) {
    return {
      title: m.includes("refus") ? said : t("The network refused it: {error}", { error: said }),
      moved: movedText,
      next: t("Enter an amount up to what is left on the hold."),
    };
  }
  if (m.includes("expired") || m.includes("valid_until")) {
    return {
      title: t("This hold has expired, so it can no longer be charged."),
      moved: movedText,
      next: t("The guest's funds are free again. Ask for a new hold if you still need one."),
    };
  }
  if (m.includes("pending") || m.includes("not confirmed") || m.includes("may still land")) {
    // A final charge can land and only the release after it get lost.
    const landing = t("It may still land within a minute.");
    return {
      title:
        message === LOST_ANSWER || message === EARLIER_TRY
          ? t("The answer was lost on the way, so it may have been sent.")
          : t("Sent, but not confirmed yet."),
      moved: moved !== null && moved > 0n ? `${movedText} ${landing}` : landing,
      next: t("Wait for this row to update before you try again."),
    };
  }
  if (
    m.includes("fetch") ||
    m.includes("network") ||
    m.includes("unavailable") ||
    m.includes("timeout") ||
    m.includes("503")
  ) {
    return {
      title: t("The test network did not answer."),
      moved: movedText,
      next: t("Try again in a few seconds."),
    };
  }
  if (m.includes("verified") || m.includes("verify")) {
    return {
      title: said,
      moved: nothing,
      next: t("Do not hand over goods against this hold. Ask the guest for a new one."),
    };
  }
  return {
    title: said,
    moved: movedText,
    next: t("Try again. If it keeps failing, reload the page."),
  };
}

/**
 * What the desk says through the page's live region when a hold's chain check settles as
 * verified (audit C-05), and a key for that exact hold state, so a poll or a remount of the
 * row does not say it again. Null when there is nothing to announce: a failed check is shown
 * as an alert on the row itself, and an unchecked one is still on its way.
 */
export function verificationNotice(h: HoldRecord, t: T = en): { key: string; text: string } | null {
  if (h.status !== "active" || h.verification.state !== "verified") return null;
  return {
    key: [h.merchant, h.authorized, h.captured, h.validUntilLedger ?? "-", "verified"].join("|"),
    text: t("{name} is approved by the guest. You can charge it now.", {
      name: h.reference || t("The hold"),
    }),
  };
}

/**
 * Which verified state was last announced for each hold, for this page load. One entry per
 * hold, and at most {@link AnnouncedOnce.LIMIT} holds (the oldest is dropped first).
 */
export class AnnouncedOnce {
  static readonly LIMIT = 200;
  private readonly said = new Map<string, string>();

  /** True when this state of the hold was not the last one announced. */
  first(holdId: string, key: string): boolean {
    if (this.said.get(holdId) === key) return false;
    this.said.delete(holdId);
    this.said.set(holdId, key);
    if (this.said.size > AnnouncedOnce.LIMIT) {
      const oldest = this.said.keys().next();
      if (!oldest.done) this.said.delete(oldest.value);
    }
    return true;
  }

  /** After a failed check: the next pass of the hold is announced again. */
  forget(holdId: string): void {
    this.said.delete(holdId);
  }

  get size(): number {
    return this.said.size;
  }
}
