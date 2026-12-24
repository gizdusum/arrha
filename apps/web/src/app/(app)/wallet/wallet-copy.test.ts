import assert from "node:assert/strict";
import { test } from "node:test";
import { parseUsdc } from "../../../lib/arrha/amount.ts";
import { errorText } from "../../../lib/arrha/action.ts";
import { EARLIER_TRY, LOST_ANSWER, SETTLE_MS, settledBy } from "../../../lib/arrha/sent.ts";
import { HoldError, type HoldRecord } from "../../../lib/arrha/types.ts";
import {
  actionFailure,
  declineFailure,
  hasNamesake,
  landedSend,
  settledFailure,
  cannotCreateText,
  closedOutcome,
  heldRefusal,
  addressProblem,
  closedRequestText,
  historyGroups,
  normalAddress,
  shortfallText,
  hasShortfall,
  shortfallWay,
  freeAgainAt,
  faucetRowText,
  sendFreeNote,
  noticeStillNews,
  canTopUp,
  TOP_UP_EVERY_MS,
  slotsNote,
  holdLimits,
  isPasskeyCancel,
  sendsNote,
  updatedAgo,
  requestSentence,
  walletErrorText,
  countdownText,
  expiryLine,
  holdResult,
  holdTimeline,
  walletLegend,
} from "./wallet-copy.ts";

const u = parseUsdc;
const EXPIRES = "2026-12-21T10:00:00.000Z";
/** Dates are pinned: the result must not depend on the machine's zone or on the year it runs. */
const TIME = { now: new Date("2026-12-18T12:00:00Z"), timeZone: "Europe/Istanbul" };

function hold(over: Partial<HoldRecord> = {}): HoldRecord {
  return {
    id: "h1",
    merchant: "GDHRT6EXAMPLEEXAMPLEEXAMPLEEXAMPLEEXAMPLEEXAMPLEEEE3I4",
    merchantName: "Hotel Galata",
    reference: "Room 204",
    token: "CTOKEN",
    payer: null,
    ruleId: null,
    authorized: u("200"),
    captured: 0n,
    expiresAt: EXPIRES,
    validUntilLedger: null,
    createdAt: EXPIRES,
    updatedAt: EXPIRES,
    status: "requested",
    verification: { state: "unchecked" },
    events: [],
    ...over,
  };
}

const notAllowed = () => {
  const e = new Error(
    "The operation either timed out or was not allowed. See: https://www.w3.org/TR/webauthn-2/#sctn-privacy-considerations-client.",
  );
  e.name = "NotAllowedError";
  return e;
};

test("the request reads as one sentence with merchant, amount and end", () => {
  assert.equal(
    requestSentence(hold(), TIME),
    "Hotel Galata asks to hold $200 until 21 Dec, 13:00 GMT+3.",
  );
  const l = holdLimits(hold(), true, TIME);
  assert.equal(l.until, "21 Dec, 13:00 GMT+3, or a little earlier");
  assert.equal(l.cap, "Up to $200");
  assert.match(l.until, /or a little earlier$/);
  assert.doesNotMatch(holdLimits(hold(), false).note, /ledger/);
});

test("mock and testnet say why a wallet cannot be created, without stale reasons", () => {
  assert.match(cannotCreateText("mock"), /testnet build/);
  assert.doesNotMatch(cannotCreateText("mock"), /waiting/);
  assert.match(cannotCreateText("smart-account"), /fee sponsor/);
});

test("a dismissed passkey is a cancel, and no browser error text reaches the screen", () => {
  assert.ok(isPasskeyCancel(notAllowed()));
  assert.ok(isPasskeyCancel("NotAllowedError: whatever"));
  assert.ok(!isPasskeyCancel(new Error("boom")));
  const connect = walletErrorText(notAllowed(), "connect");
  assert.match(connect, /^No passkey was used/);
  assert.doesNotMatch(connect, /w3\.org/);
  const odd = Object.assign(new Error("SecurityError: see https://www.w3.org/x"), {
    name: "Error",
  });
  assert.doesNotMatch(walletErrorText(odd, "create"), /w3\.org|SecurityError/);
  assert.equal(
    walletErrorText(new Error("No Arrha wallet was made with this passkey."), "connect"),
    "No Arrha wallet was made with this passkey.",
  );
});

test("every failure says whether money moved", () => {
  const cancel = actionFailure(notAllowed(), {});
  assert.equal(cancel.cancelled, true);
  assert.equal(cancel.moved, "Nothing was signed.");
  const short = actionFailure(
    new HoldError("INSUFFICIENT_FUNDS", "Available balance is lower than the hold amount"),
    { free: u("500"), amount: u("600") },
  );
  assert.equal(
    short.error,
    "You have $500 free, less than the $600 needed. Add test USDC and try again.",
  );
  assert.equal(short.moved, "Nothing moved.");
  // fetch rejects with a TypeError when nothing answers.
  assert.match(actionFailure(new TypeError("fetch failed"), {}).error, /did not answer/);
  assert.equal(actionFailure(new Error("Odd thing"), {}).error, "Odd thing.");
  assert.match(actionFailure(new HoldError("PENDING", "x"), {}).error, /may still land/);
});

test("the refused over-held send names the limit, the holds and that nothing moved", () => {
  const r = heldRefusal(u("300"), [hold({ status: "active", authorized: u("200") })], TIME);
  assert.equal(r.title, "You can send up to $300.");
  assert.match(r.detail, /^The rest is held: \$200 for Hotel Galata until 21 Dec, 13:00\.$/);
  assert.match(r.moved, /^Nothing moved\./);
  const two = heldRefusal(u("1"), [
    hold({ authorized: u("20"), captured: u("5") }),
    hold({ merchantName: "Café Kuzguncuk", authorized: u("10") }),
  ]);
  assert.match(
    two.detail,
    /\$15 for Hotel Galata until .*; |\$15 for Hotel Galata until .* and \$10 for Café Kuzguncuk/,
  );
});

test("closed holds say what was taken and what came back", () => {
  assert.equal(
    closedOutcome(hold({ status: "captured", captured: u("200") })),
    "Hotel Galata took $200.",
  );
  assert.equal(
    closedOutcome(hold({ status: "captured", captured: u("140") })),
    "Hotel Galata took $140; $60 is free again in your wallet.",
  );
  assert.equal(closedOutcome(hold({ status: "released" })), "Released in full. Nothing was taken.");
  assert.match(closedOutcome(hold({ status: "expired" })), /^Expired\. Nothing was taken/);
});

test("history groups a hold's events under it, oldest first, and keeps tx hashes", () => {
  const groups = historyGroups([
    hold({
      events: [
        { kind: "requested", at: "2026-12-18T10:00:00Z" },
        { kind: "approved", at: "2026-12-18T10:01:00Z", amount: u("200"), txHash: "a".repeat(64) },
        { kind: "captured", at: "2026-12-18T11:00:00Z", amount: u("140") },
        { kind: "released", at: "2026-12-18T11:00:01Z", amount: u("60") },
      ],
    }),
  ]);
  assert.equal(groups.length, 1);
  const [g] = groups;
  assert.ok(g);
  assert.equal(g.title, "Hotel Galata");
  assert.equal(g.detail, "Room 204 · $200");
  assert.deepEqual(
    g.rows.map((r) => [r.text, r.amount, r.tone]),
    [
      ["You approved", "$200 held", "held"],
      ["Merchant charged", "−$140", "out"],
      ["Merchant released the rest", "+$60 free", "back"],
    ],
  );
  assert.equal(g.rows[0]?.txHash, "a".repeat(64));
  // A request nobody answered has no history yet.
  assert.deepEqual(historyGroups([hold({ events: [{ kind: "requested", at: EXPIRES }] })]), []);
});

test("history puts the payer's own sends between the holds by time, with their transactions", () => {
  const groups = historyGroups(
    [
      hold({
        events: [{ kind: "approved", at: "2026-12-18T10:01:00Z", amount: u("200") }],
      }),
    ],
    [
      {
        to: "GFRIENDAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
        amount: u("1"),
        at: "2026-12-18T10:05:00Z",
        txHash: "b".repeat(64),
      },
      { to: "GFRIEND2", amount: u("2.5"), at: "2026-12-18T09:00:00Z", txHash: "mock-1" },
    ],
  );
  assert.deepEqual(
    groups.map((g) => [g.title, g.rows.map((r) => [r.text, r.amount, r.txHash])]),
    [
      [null, [["You sent to GFRIEN…AAAAA", "−$1", "b".repeat(64)]]],
      ["Hotel Galata", [["You approved", "$200 held", null]]],
      [null, [["You sent to GFRIEND2", "−$2.50", null]]],
    ],
  );
});

test("a closed request link reads plainly and does not assume the reader approved it", () => {
  assert.equal(
    closedRequestText(hold({ merchantName: "Hotel Galata, front desk", status: "captured" })),
    "The $200 request from Hotel Galata, front desk (Room 204) is closed: the merchant charged it.",
  );
  assert.equal(
    closedRequestText(hold({ reference: "", status: "active" })),
    "The $200 request from Hotel Galata is closed: it was approved.",
  );
});

test("the hold limit is said only near it", () => {
  assert.equal(slotsNote(1, 14), null);
  assert.equal(slotsNote(9, 14), null);
  assert.equal(
    slotsNote(10, 14),
    "You can have 14 holds at once. Remove closed ones to make room.",
  );
  assert.match(slotsNote(14, 14) ?? "", /^Your wallet is full/);
});

test("a known shortfall says the way out, and offers the faucet only while it can help", () => {
  const way = (o: Partial<Parameters<typeof shortfallWay>[0]>) =>
    shortfallWay({
      onChain: true,
      passkey: true,
      dripped: false,
      faucetFailed: false,
      funded: false,
      ...o,
    });
  assert.equal(way({}), "faucet");
  // 22 Dec: a funded wallet ($250, $200 just held) was offered the faucet again.
  assert.equal(way({ funded: true }), "stuck");
  assert.equal(way({ dripped: true }), "stuck");
  assert.equal(way({ faucetFailed: true }), "stuck");
  assert.equal(way({ onChain: false }), "demo");
  assert.equal(
    shortfallText(u("310"), u("900"), "Hotel Galata", "faucet"),
    "You have $310 free; this hold needs $900. Get test USDC first, then approve.",
  );
  assert.equal(
    shortfallText(u("310"), u("900"), "Hotel Galata", "stuck"),
    "You have $310 free; this hold needs $900. This wallet cannot cover it now. Decline it, or ask Hotel Galata for a smaller amount.",
  );
  assert.match(
    shortfallText(u("500"), u("600"), "Hotel Galata", "demo"),
    /cannot be topped up\. Decline it, or ask Hotel Galata for a smaller amount\.$/,
  );
});

test("send addresses are checked like StrKey before the passkey prompt", () => {
  assert.equal(addressProblem("GB6JZEEI2ANVXSO3FOBG7FOC5AVUCFL7X6TXHFFGIJQ5NO52JNNHZLCH"), null);
  assert.equal(addressProblem(" CADQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQP5KR "), null);
  // Pasted in lower case: the same address.
  assert.equal(addressProblem("gb6jzeei2anvxso3fobg7foc5avucfl7x6txhffgijq5no52jnnhzlch"), null);
  assert.equal(
    normalAddress(" gb6jzeei2anvxso3fobg7foc5avucfl7x6txhffgijq5no52jnnhzlch "),
    "GB6JZEEI2ANVXSO3FOBG7FOC5AVUCFL7X6TXHFFGIJQ5NO52JNNHZLCH",
  );
  assert.equal(addressProblem(""), "Enter the address to send to.");
  assert.equal(addressProblem("SB6JZ"), "A Stellar address starts with G or C.");
  assert.match(addressProblem("GB6JZEEI") ?? "", /56 letters/);
  // One character changed: the checksum catches it.
  assert.match(
    addressProblem("GB6JZEEI2ANVXSO3FOBG7FOC5AVUCFL7X6TXHFFGIJQ5NO52JNNHZLCA") ?? "",
    /checksum/,
  );
  // A contract address with a G in front is not an account.
  assert.match(
    addressProblem("GADQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQP5KR") ?? "",
    /checksum/,
  );
});

test("freshness and the sends note say what is known, never an empty list as if nothing happened", () => {
  const t = Date.parse("2026-12-18T10:00:00Z");
  assert.equal(updatedAgo(t, t + 2_000), "Updated just now");
  assert.equal(updatedAgo(t, t + 8_000), "Updated 8 s ago");
  assert.equal(updatedAgo(t, t + 180_000), "Updated 3 min ago");
  assert.match(
    sendsNote({ value: null, error: "x", loaded: true }, true)?.text ?? "",
    /^Couldn't load/,
  );
  assert.equal(sendsNote({ value: null, error: "x", loaded: true }, true)?.problem, true);
  assert.match(
    sendsNote({ value: [], error: "x", loaded: true }, true)?.text ?? "",
    /^Couldn't refresh/,
  );
  assert.equal(sendsNote({ value: [], error: null, loaded: true }, false), null);
});

test("countdown: days, hours and minutes, then less than a minute, then nothing", () => {
  const MIN = 60_000;
  assert.equal(countdownText((2 * 1440 + 23 * 60 + 59) * MIN + 30_000), "2d 23h 59m");
  assert.equal(countdownText(61 * MIN), "1h 1m");
  assert.equal(countdownText(5 * MIN), "5m");
  assert.equal(countdownText(20_000), "less than a minute");
  assert.equal(countdownText(0), null);
  assert.equal(countdownText(-5), null);
});

test("timeline: an active hold waits on the charge; a charged one is done", () => {
  const active = holdTimeline(hold({ status: "active" }));
  assert.deepEqual(
    active.map((s) => [s.title, s.state, s.note]),
    [
      ["Approved", "done", "$200 set aside"],
      ["Charged", "now", "The merchant sets the amount"],
      ["Released", "todo", "The rest comes back"],
    ],
  );
  const done = holdTimeline(hold({ status: "captured", captured: u("140") }));
  assert.deepEqual(
    done.map((s) => [s.state, s.note]),
    [
      ["done", "$200 set aside"],
      ["done", "$140 paid"],
      ["done", "$60 back, instantly"],
    ],
  );
  const expired = holdTimeline(hold({ status: "expired" }));
  assert.deepEqual(
    expired.map((s) => [s.title, s.state, s.note]),
    [
      ["Approved", "done", "$200 set aside"],
      ["Charged", "skip", "Nothing charged"],
      ["Ended", "done", "$200 back on its own"],
    ],
  );
});

test("result lines: charged and back, expired, released in full", () => {
  assert.deepEqual(holdResult(hold({ status: "captured", captured: u("140") })), {
    title: "$140 charged, $60 back in your balance",
    detail: "Released the moment Hotel Galata charged. No waiting days for a refund.",
  });
  assert.equal(
    holdResult(hold({ status: "expired" })).title,
    "The hold ended. All $200 is back in your balance",
  );
  assert.equal(
    holdResult(hold({ status: "released" })).title,
    "Nothing charged, $200 back in your balance",
  );
  assert.equal(holdResult(hold({ status: "captured", captured: u("200") })).title, "$200 charged");
  // Part charged, then run out: the charge is said, and "all of it is back" never is.
  assert.deepEqual(holdResult(hold({ status: "expired", captured: u("140") })), {
    title: "$140 charged, $60 back in your balance",
    detail: "The rest came back by itself when the hold ended.",
  });
});

test("expiry line and wallet legend", () => {
  assert.equal(
    expiryLine(hold(), TIME),
    "If nothing is charged by 21 Dec, 13:00, all $200 comes back on its own.",
  );
  assert.deepEqual(walletLegend(u("50"), [hold()]), {
    held: "$200 on hold for Hotel Galata",
    free: "$50 free to use",
  });
  assert.equal(
    walletLegend(u("0"), [
      hold(),
      hold({ merchant: "GCAFE", merchantName: "Cafe", authorized: u("10") }),
    ]).held,
    "$210 on hold for 2 merchants",
  );
  assert.equal(walletLegend(u("250"), []).held, null);
});

test("a failure is judged by the relay's reason, never by a word in its message", () => {
  class Refusal extends Error {
    readonly reason: string;
    readonly code: string;
    constructor(message: string, reason: string, code: string) {
      super(`${message} (${reason})`);
      this.reason = reason;
      this.code = code;
    }
  }
  // 22 Dec: the fee refusal said "Network fees are high" and read as "did not answer".
  const fee = new Refusal(
    "Network fees are high right now, above what the fee sponsor pays. Try again later.",
    "FEE_OVER_CEILING",
    "FEE_LIMIT_EXCEEDED",
  );
  const shown = actionFailure(fee, {});
  assert.doesNotMatch(shown.error, /did not answer/);
  assert.equal(
    shown.error,
    "Network fees are high right now, above what the fee sponsor pays. Try again later.",
  );
  assert.equal(shown.moved, "Nothing moved.");
  // A refusal wrapped by the chain layer is still read by its reason.
  const wrapped = new Error("send failed", { cause: fee });
  assert.doesNotMatch(actionFailure(wrapped, {}).error, /did not answer/);
  // The words alone, without a relay reason, are not a network failure either.
  assert.equal(actionFailure(new Error("The network is fine"), {}).error, "The network is fine.");
  assert.equal(actionFailure(new Error("unavailable 503"), {}).error, "unavailable 503.");
  // What does mean nothing answered: the relay's own reasons and codes, and transport errors.
  for (const [reason, code] of [
    ["NETWORK", "NETWORK"],
    ["BAD_RESPONSE", "INTERNAL"],
    ["CHAIN_STATE_UNAVAILABLE", "UNAVAILABLE"],
    ["SOMETHING_NEW", "UNAVAILABLE"],
  ] as const) {
    assert.match(actionFailure(new Refusal("x", reason, code), {}).error, /did not answer/, reason);
  }
  const timeout = new Error("The network did not answer within 15 s.");
  timeout.name = "RpcTimeout";
  assert.match(actionFailure(timeout, {}).error, /did not answer/);
  assert.match(
    actionFailure(Object.assign(new Error("Service Unavailable"), { status: 503 }), {}).error,
    /did not answer/,
  );
});

test("22 Dec: after approving, the hold's own amount is no shortfall and no faucet is offered", () => {
  // $250 total; the $200 hold was just approved, so $50 is free.
  assert.equal(hasShortfall("idle", u("250"), u("200")), false);
  for (const step of ["signing", "submitted", "confirming", "confirmed"] as const) {
    assert.equal(hasShortfall(step, u("50"), u("200")), false, step);
  }
  // Before answering, or after a failed try, a real shortfall is still said.
  assert.equal(hasShortfall("idle", u("50"), u("200")), true);
  assert.equal(hasShortfall("failed", u("50"), u("200")), true);
  assert.equal(hasShortfall("idle", null, u("200")), false);
  // And a funded wallet is never sent to the faucet it already used.
  assert.equal(
    shortfallWay({
      onChain: true,
      passkey: true,
      dripped: false,
      faucetFailed: false,
      funded: true,
    }),
    "stuck",
  );
});

test("Android QA, 22 Dec: the faucet's note goes once the money arrives", () => {
  const u = parseUsdc;
  // Said at creation, before any balance: shown while the balance is still 0 or unknown.
  assert.equal(noticeStillNews(true, null, null), true);
  assert.equal(noticeStillNews(true, null, 0n), true);
  assert.equal(noticeStillNews(true, null, u("250")), false);
  // A top-up from $110: shown until the balance goes up.
  assert.equal(noticeStillNews(true, u("110"), u("110")), true);
  assert.equal(noticeStillNews(true, u("110"), u("250")), false);
  // A failure note (nothing sent) stays.
  assert.equal(noticeStillNews(false, null, u("250")), true);
});

test("Android QA, 22 Dec: a funded wallet below $200 is offered a top-up, at most every 6 h", () => {
  const u = parseUsdc;
  const t = Date.parse("2026-12-22T02:00:00Z");
  assert.equal(canTopUp(u("110"), null, t), true);
  assert.equal(canTopUp(u("200"), null, t), false);
  assert.equal(canTopUp(null, null, t), false);
  assert.equal(canTopUp(u("110"), t - 5 * 3_600_000, t), false);
  assert.equal(canTopUp(u("110"), t - TOP_UP_EVERY_MS, t), true);
  const way = (o: Partial<Parameters<typeof shortfallWay>[0]>) =>
    shortfallWay({
      onChain: true,
      passkey: true,
      dripped: false,
      faucetFailed: false,
      funded: true,
      ...o,
    });
  assert.equal(way({ canTopUp: true }), "topup");
  assert.equal(way({ canTopUp: false }), "stuck");
  assert.equal(way({ canTopUp: true, dripped: true }), "stuck");
  assert.match(
    shortfallText(u("100"), u("200"), "Hotel Galata", "topup"),
    /Top up your test dollars/,
  );
});

test("Android QA, 22 Dec: Send speaks in $ like the rest of the wallet", () => {
  assert.equal(sendFreeNote(parseUsdc("100")), "Up to $100 free to send. Money on hold stays put.");
  assert.doesNotMatch(sendFreeNote(parseUsdc("12.5")), /USDC/);
});

test("after a top-up from the sheet, the money is on its way, not 'cannot cover'", () => {
  const w = shortfallWay({
    onChain: true,
    passkey: true,
    dripped: true,
    faucetFailed: false,
    funded: true,
    arriving: true,
  });
  assert.equal(w, "arriving");
  assert.match(
    shortfallText(parseUsdc("110"), parseUsdc("200"), "Hotel Galata", w),
    /on their way/,
  );
});

test("Android QA round 2: the Test USDC row tells the top-up rule, never 'once per wallet'", () => {
  const u = parseUsdc;
  assert.deepEqual(faucetRowText(u("250"), null), {
    line: "Tops up to $250 when you drop below $200, every 6 hours.",
    offer: false,
  });
  assert.deepEqual(faucetRowText(u("110"), null), {
    line: "You are below $200: top up to $250 now.",
    offer: true,
  });
  assert.deepEqual(faucetRowText(u("110"), "22 Dec, 09:21"), {
    line: "Next top-up to $250 from 22 Dec, 09:21.",
    offer: false,
  });
  for (const t of ["0.5", "110", "199.99", "200", "250"])
    for (const next of [null, "22 Dec, 09:21"])
      assert.doesNotMatch(faucetRowText(u(t), next).line, /once/);
});

test("Android test, 24 Dec: a step nobody dated has no time in the history, and keeps its place", () => {
  const [g] = historyGroups([
    hold({
      status: "released",
      captured: u("140"),
      events: [
        { kind: "approved", at: EXPIRES },
        { kind: "captured", at: null, amount: u("140") },
        { kind: "released", at: null, amount: u("60") },
      ],
    }),
  ]);
  assert.deepEqual(
    g?.rows.map((r) => [r.text, r.at]),
    [
      ["You approved", EXPIRES],
      ["Merchant charged", null],
      ["Merchant released the rest", null],
    ],
  );
  assert.equal(g.at, EXPIRES);
});

test("Android test, 24 Dec: a lost answer may have been sent; only a late read of the chain says it was not", () => {
  const lost = actionFailure(new HoldError("PENDING", LOST_ANSWER), {});
  assert.match(lost.error, /may have been sent/);
  assert.doesNotMatch(`${lost.error} ${lost.moved}`, /Nothing (else )?moved/);
  assert.match(lost.moved, /checks again by itself/);
  assert.equal(lost.pending, true);
  assert.equal(settledBy(1_000, null), false);
  assert.equal(settledBy(1_000, 1_000 + SETTLE_MS - 1), false);
  assert.equal(settledBy(1_000, 1_000 + SETTLE_MS), true);
  const f = actionFailure(new HoldError("PENDING", LOST_ANSWER), {});
  assert.equal(settledFailure(f)?.moved, "Nothing moved.");
  // A try that was never sent, because of an earlier one: nothing is left to say about it.
  assert.equal(settledFailure(actionFailure(new HoldError("PENDING", EARLIER_TRY), {})), null);
});

test("a decline that did not go through never says that nothing was held", () => {
  const say = (e: unknown) => declineFailure(e);
  assert.equal(say(new HoldError("PENDING", EARLIER_TRY)), EARLIER_TRY);
  assert.match(say(new Error("fetch failed")), /The request is still open\.$/);
  assert.match(say(new HoldError("BAD_STATE", "This hold is already approved")), /approved$/);
});

test("a lost send is found among the wallet's sends, never an earlier one like it", () => {
  const at = Date.parse(EXPIRES);
  const sent = (txHash: string, over = {}) => ({
    to: "GTO",
    amount: u("5"),
    at: EXPIRES,
    txHash,
    ...over,
  });
  const tried = { to: "GTO", amount: u("5"), at, known: new Set(["old"]) };
  assert.equal(landedSend(tried, [sent("old")]), null);
  assert.equal(landedSend(tried, [sent("x", { amount: u("6") }), sent("y", { to: "G2" })]), null);
  // Not known because the sends had not loaded, but far older than this try.
  assert.equal(landedSend(tried, [sent("z", { at: "2026-12-20T10:00:00Z" })]), null);
  assert.equal(landedSend(tried, [sent("new"), sent("old")])?.txHash, "new");
});

test("Android test, 24 Dec: the browser's own words for a dead line never reach the screen", () => {
  // Wrapped by a library: no longer a TypeError, still the browser's English.
  const wrapped = new Error("Failed to fetch");
  const nested = new Error("Signing failed", { cause: wrapped });
  for (const e of [wrapped, new Error("Load failed"), new TypeError("Failed to fetch"), nested])
    assert.match(actionFailure(e, {}).error, /The test network did not answer/);
  assert.match(errorText(wrapped), /The test network did not answer/);
});

test("Android test, 24 Dec: two merchants with the same unverified name are told apart", () => {
  const galata = hold({ authorized: u("25") });
  const other = hold({ id: "h2", merchant: "GOTHER", authorized: u("15") });
  assert.equal(walletLegend(u("0"), [galata, other]).held, "$40 on hold for 2 merchants");
  assert.equal(hasNamesake(galata, [galata, other]), true);
  // Two holds of one merchant, even under two names, are one merchant's.
  const renamed = hold({ id: "h3", merchantName: "Galata bar", authorized: u("15") });
  assert.equal(walletLegend(u("0"), [galata, renamed]).held, "$40 on hold for Hotel Galata");
  assert.equal(hasNamesake(galata, [galata, renamed]), false);
});

test("Android test, 24 Dec: while the faucet is asked the sheet keeps its offer, never 'cannot cover'", () => {
  const s = {
    onChain: true,
    passkey: true,
    dripped: false,
    faucetFailed: false,
    // The top-up was just noted in this browser, so it may not be offered a second time.
    canTopUp: false,
    asking: true,
  };
  assert.equal(shortfallWay({ ...s, funded: true }), "topup");
  assert.equal(shortfallWay({ ...s, funded: false }), "faucet");
});

test("24 Dec: money kept by other holds is said, with the time it is free again and a way out", () => {
  const s = {
    onChain: true,
    passkey: true,
    dripped: false,
    faucetFailed: false,
    funded: true,
  };
  const covered = { covers: true, topUpCovers: false };
  // The report's wallet: $242.50, $70 of it on hold, $200 asked. The relay would refuse a top-up.
  assert.equal(shortfallWay({ ...s, canTopUp: false, onHold: covered }), "held");
  assert.equal(shortfallWay({ ...s, onChain: false, onHold: covered }), "held");
  // A top-up counts the money on hold: offered only when it is enough by itself.
  const topUp = { ...s, canTopUp: true };
  assert.equal(shortfallWay({ ...topUp, onHold: { covers: true, topUpCovers: true } }), "topup");
  assert.equal(shortfallWay({ ...topUp, onHold: { covers: false, topUpCovers: false } }), "stuck");

  const holds = [
    { authorized: u("50"), captured: 0n, expiresAt: "2026-12-24T21:00:00Z" },
    { authorized: u("20"), captured: 0n, expiresAt: "2026-12-24T19:00:00Z" },
  ];
  assert.equal(freeAgainAt(holds, u("172.5"), u("190")), "2026-12-24T19:00:00Z");
  assert.equal(freeAgainAt(holds, u("172.5"), u("200")), "2026-12-24T21:00:00Z");
  assert.equal(freeAgainAt(holds, u("100"), u("200")), null);

  const text = (until: string | null) =>
    shortfallText(u("172.5"), u("200"), "Hotel Galata", "held", undefined, {
      amount: u("70"),
      until,
      newWallet: true,
    });
  assert.equal(
    text("24 Dec at 21:00"),
    "You have $172.50 free; this hold needs $200. Other holds keep $70 of your money. Enough of it is free again by 24 Dec at 21:00, or sooner if they are charged or released. Decline it, or ask Hotel Galata for a smaller amount. A new wallet starts with $250.",
  );
  assert.match(text(null), /may not be free again before this request ends\. Decline it/);
});
