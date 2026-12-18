import assert from "node:assert/strict";
import { test } from "node:test";
import { parseUsdc } from "../../lib/arrha/amount.ts";
import { HoldError, type HoldRecord } from "../../lib/arrha/types.ts";
import {
  actionFailure,
  cannotCreateText,
  closedOutcome,
  heldRefusal,
  historyRows,
  holdLimits,
  isPasskeyCancel,
  sendsNote,
  updatedAgo,
  requestSentence,
  walletErrorText,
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
    "Hotel Galata asks to hold 200.00 USDC until 21 Dec, 13:00 GMT+3.",
  );
  const l = holdLimits(hold(), true, TIME);
  assert.equal(l.until, "21 Dec, 13:00 GMT+3, or a little earlier");
  assert.equal(l.cap, "Up to 200.00 USDC");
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
    "You have 500.00 USDC free, less than the 600.00 USDC needed. Add USDC and try again.",
  );
  assert.equal(short.moved, "Nothing moved.");
  assert.match(actionFailure(new Error("fetch failed"), {}).error, /did not answer/);
  assert.equal(actionFailure(new Error("Odd thing"), {}).error, "Odd thing.");
  assert.match(actionFailure(new HoldError("PENDING", "x"), {}).error, /may still land/);
});

test("the refused over-held send names the limit, the holds and that nothing moved", () => {
  const r = heldRefusal(u("300"), [hold({ status: "active", authorized: u("200") })], TIME);
  assert.equal(r.title, "You can send up to 300.00 USDC.");
  assert.match(r.detail, /^The rest is held: 200\.00 USDC for Hotel Galata until 21 Dec, 13:00\.$/);
  assert.match(r.moved, /^Nothing moved\./);
  const two = heldRefusal(u("1"), [
    hold({ authorized: u("20"), captured: u("5") }),
    hold({ merchantName: "Café Kuzguncuk", authorized: u("10") }),
  ]);
  assert.match(
    two.detail,
    /15\.00 USDC for Hotel Galata until .*; |15\.00 USDC for Hotel Galata until .* and 10\.00 USDC for Café Kuzguncuk/,
  );
});

test("closed holds say what was taken and what came back", () => {
  assert.equal(
    closedOutcome(hold({ status: "captured", captured: u("200") })),
    "Hotel Galata took 200.00 USDC.",
  );
  assert.equal(
    closedOutcome(hold({ status: "captured", captured: u("140") })),
    "Hotel Galata took 140.00 USDC; 60.00 came back to you.",
  );
  assert.equal(closedOutcome(hold({ status: "released" })), "Released in full. Nothing was taken.");
  assert.match(closedOutcome(hold({ status: "expired" })), /^Expired\. Nothing was taken/);
});

test("history is signed, newest first, and keeps tx hashes", () => {
  const rows = historyRows([
    hold({
      events: [
        { kind: "requested", at: "2026-12-18T10:00:00Z" },
        { kind: "approved", at: "2026-12-18T10:01:00Z", amount: u("200"), txHash: "a".repeat(64) },
        { kind: "captured", at: "2026-12-18T11:00:00Z", amount: u("140") },
        { kind: "released", at: "2026-12-18T11:00:01Z", amount: u("60") },
      ],
    }),
  ]);
  assert.deepEqual(
    rows.map((r) => [r.amount, r.tone]),
    [
      ["+60.00 free", "back"],
      ["−140.00", "out"],
      ["200.00 held", "held"],
    ],
  );
  assert.equal(rows[2]?.txHash, "a".repeat(64));
});

test("history merges the payer's own sends as signed rows with their transactions", () => {
  const rows = historyRows(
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
    rows.map((r) => [r.text, r.amount, r.tone, r.txHash]),
    [
      ["You sent to GFRIEN…AAAAA", "−1.00", "out", "b".repeat(64)],
      ["You approved a hold for Hotel Galata", "200.00 held", "held", null],
      ["You sent to GFRIEND2", "−2.50", "out", null],
    ],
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
