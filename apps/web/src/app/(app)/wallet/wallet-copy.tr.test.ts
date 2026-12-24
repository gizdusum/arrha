/** The guest wallet in Turkish: amount, merchant, end time and "it stays in your wallet". */
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseUsdc as u } from "../../../lib/arrha/amount.ts";
import { HoldError } from "../../../lib/arrha/types.ts";
import { TR } from "../../../lib/i18n/tr/index.ts";
import { makeT } from "../../../lib/i18n/translate.ts";
import { DEMO_RECIPIENT_COPY, MOCK_DEMO_RECIPIENT, recipientName } from "./demo-recipient.ts";
import {
  actionFailure,
  addressProblem,
  closedOutcome,
  closedRequestText,
  countdownText,
  expiryLine,
  faucetRowText,
  heldRefusal,
  historyGroups,
  holdLimits,
  holdResult,
  holdTimeline,
  requestSentence,
  sendFreeNote,
  shortfallText,
  updatedAgo,
  walletErrorText,
  walletLegend,
} from "./wallet-copy.ts";

const t = makeT("tr", TR);
const TIME = { now: new Date("2026-12-18T12:00:00Z"), timeZone: "Europe/Istanbul" };
/** Money in Turkish has a no-break space before the sign; plain spaces read better here. */
const plain = (s: string) => s.replace(/\u00a0/g, " ");
const hold = {
  merchant: "GHOTEL",
  merchantName: "Hotel Galata",
  reference: "Oda 204",
  authorized: u("200"),
  captured: 0n,
  expiresAt: "2026-12-21T10:00:00.000Z",
  status: "active" as const,
};

test("the request names the merchant, the amount and the end", () => {
  assert.equal(
    plain(requestSentence(hold, TIME, t)),
    "Hotel Galata, 200 $ tutarında ön provizyon istiyor. Bitiş: 21 Ara 13:00 GMT+3.",
  );
});

test("the terms: a cap, an end, and money that stays in the wallet", () => {
  const l = holdLimits(hold, true, TIME, t);
  assert.equal(plain(l.cap), "En fazla 200 $");
  assert.match(l.until, /^21 Ara 13:00 GMT\+3 \(biraz daha erken/);
  assert.match(l.note, /paranız cüzdanınızda kalır/);
});

test("the hold story: timeline, countdown, expiry line, result and legend", () => {
  assert.deepEqual(
    holdTimeline(hold, t).map((s) => s.title),
    ["Onay", "Tahsilat", "Serbest"],
  );
  assert.equal(countdownText(((2 * 24 + 23) * 60 + 59) * 60_000, t), "2 gün 23 sa 59 dk");
  assert.equal(
    plain(expiryLine(hold, TIME, t)),
    "21 Ara 13:00 tarihine kadar tahsilat yapılmazsa tüm tutar (200 $) kendiliğinden serbest kalır.",
  );
  const charged = { ...hold, captured: u("140"), status: "captured" as const };
  assert.equal(
    plain(holdResult(charged, t).title),
    "140 $ tahsil edildi, 60 $ yeniden kullanılabilir",
  );
  assert.match(plain(closedOutcome(charged, t)), /^Hotel Galata 140 \$ tahsil etti; 60 \$/);
  const legend = walletLegend(u("50"), [hold], t);
  assert.equal(plain(legend.held ?? ""), "Hotel Galata için 200 $ bloke");
  assert.equal(plain(legend.free), "50 $ kullanılabilir");
});

test("a refused send says the limit, who holds the rest and until when", () => {
  const r = heldRefusal(u("50"), [hold, { ...hold, merchantName: "Bosphorus Cars" }], TIME, t);
  assert.equal(plain(r.title), "En fazla 50 $ gönderebilirsiniz.");
  assert.equal(
    plain(r.detail),
    "Kalanı bloke: Hotel Galata için 200 $ (21 Ara 13:00 tarihine kadar) ve " +
      "Bosphorus Cars için 200 $ (21 Ara 13:00 tarihine kadar).",
  );
  assert.match(r.moved, /^Para hareketi olmadı\./);
});

test("failures say what to do, in Turkish, also for errors thrown from below", () => {
  const short = actionFailure(
    new HoldError("INSUFFICIENT_FUNDS", "x"),
    { free: u("50"), amount: u("200") },
    t,
  );
  assert.equal(
    plain(short.error),
    "Kullanılabilir bakiyeniz 50 $, gereken tutar ise 200 $. Test USDC ekleyip tekrar deneyin.",
  );
  assert.equal(short.moved, "Para hareketi olmadı.");
  assert.match(actionFailure(new TypeError("fetch failed"), {}, t).error, /tekrar deneyin/);
  assert.equal(
    actionFailure(new Error("Open your wallet first"), {}, t).error,
    "Önce cüzdanınızı açın.",
  );
  const dismissed = Object.assign(new Error("x"), { name: "NotAllowedError" });
  assert.equal(actionFailure(dismissed, {}, t).moved, "Hiçbir şey imzalanmadı.");
  assert.match(walletErrorText(dismissed, "connect", t), /tekrar deneyin/);
  assert.match(walletErrorText(dismissed, "create", t), /tekrar deneyin/);
  // A caller without a translator keeps the English; the screen turns it into Turkish.
  assert.equal(
    t.message(walletErrorText(dismissed, "create")),
    walletErrorText(dismissed, "create", t),
  );
});

test("short of money: the balance, the need and the way out", () => {
  const s = plain(shortfallText(u("50"), u("200"), "Hotel Galata", "stuck", t));
  assert.match(s, /bakiyeniz 50 \$; bu ön provizyon için 200 \$ gerekiyor/);
  assert.match(s, /reddedin ya da işletmeden \(Hotel Galata\) daha düşük bir tutar isteyin\.$/);
  assert.match(faucetRowText(u("100"), null, t).line, /250 dolara tamamlayın/);
  assert.match(plain(sendFreeNote(u("50"), t)), /^En fazla 50 \$ gönderebilirsiniz/);
});

test("history, links, addresses and freshness", () => {
  const [group] = historyGroups(
    [
      {
        ...hold,
        id: "h1",
        merchant: "G",
        token: "C",
        payer: null,
        ruleId: 1,
        validUntilLedger: null,
        createdAt: hold.expiresAt,
        updatedAt: hold.expiresAt,
        verification: { state: "unchecked" },
        events: [
          { kind: "approved", at: "2026-12-18T10:00:00Z", amount: u("200") },
          { kind: "captured", at: "2026-12-18T11:00:00Z", amount: u("140") },
        ],
      },
    ],
    [],
    t,
  );
  assert.equal(plain(group?.detail ?? ""), "Oda 204 · 200 $");
  assert.deepEqual(
    group?.rows.map((r) => [r.text, plain(r.amount)]),
    [
      ["Onayladınız", "200 $ bloke"],
      ["İşletme tahsil etti", "−140 $"],
    ],
  );
  assert.equal(
    plain(closedRequestText({ ...hold, status: "expired" }, t)),
    "Hotel Galata, 200 $ ön provizyon istemişti (Oda 204). İstek kapandı: süresi doldu.",
  );
  assert.match(addressProblem("X", t) ?? "", /G ya da C ile başlar/);
  assert.equal(updatedAgo(0, 8_000, t), "8 sn önce güncellendi");
  assert.equal(
    recipientName(MOCK_DEMO_RECIPIENT, MOCK_DEMO_RECIPIENT, t),
    t(DEMO_RECIPIENT_COPY.name),
  );
});
