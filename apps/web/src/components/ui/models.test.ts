import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { parseUsdc } from "../../lib/arrha/amount.ts";
import {
  chainBusy,
  chainButtonLabel,
  chainStages,
  chainStatus,
  type ChainStep,
} from "./chain-progress-model.ts";
import { confirmText } from "./confirm-model.ts";
import { holdBarLegend, holdBarSegments, holdBarSummary, MIN_PERCENT } from "./hold-bar-model.ts";
import { receiptText } from "./receipt-model.ts";
import { formatDateTime, formatDeadline, formatEnds, formatTime } from "./time.ts";

const u = parseUsdc;
// "earn", "yield", "interest" and the em dash (built from its code point so no dash sits here).
const FORBIDDEN = new RegExp(`earn|yield|interest|${String.fromCharCode(0x2014)}`, "i");
const STEPS: ChainStep[] = ["idle", "signing", "submitted", "confirming", "confirmed", "failed"];

describe("chain progress", () => {
  it("walks the three stages in order", () => {
    const states = (step: ChainStep) => chainStages(step, "passkey").map((s) => s.state);
    assert.deepEqual(states("idle"), ["pending", "pending", "pending"]);
    assert.deepEqual(states("signing"), ["active", "pending", "pending"]);
    assert.deepEqual(states("submitted"), ["done", "active", "pending"]);
    assert.deepEqual(states("confirming"), ["done", "done", "active"]);
    assert.deepEqual(states("confirmed"), ["done", "done", "done"]);
  });

  it("marks the failed stage and keeps the earlier ones done", () => {
    const states = chainStages("failed", "merchant-key", 2).map((s) => s.state);
    assert.deepEqual(states, ["done", "done", "failed"]);
    assert.deepEqual(
      chainStages("failed", "passkey").map((s) => s.state),
      ["failed", "pending", "pending"],
    );
  });

  it("names the signer in the first stage", () => {
    assert.equal(
      chainStages("signing", "passkey")[0]?.label,
      "Approve with Face ID or fingerprint",
    );
    assert.equal(chainStages("signing", "merchant-key")[0]?.label, "Sign");
    assert.equal(chainStages("signing", "mock")[0]?.label, "Prepare");
  });

  it("Android test, 24 Dec: every wallet button that waits for a passkey names this device's unlock", () => {
    // Without it the button said "Waiting for Face ID or fingerprint" on Android.
    for (const file of ["send-panel.tsx", "approval-sheet.tsx"]) {
      const code = readFileSync(new URL(`../../app/(app)/wallet/${file}`, import.meta.url), "utf8");
      const calls = [...code.matchAll(/chainButtonLabel\(([^;]*?), t\)/g)].map((m) => m[1] ?? "");
      assert.ok(calls.length > 0, file);
      for (const c of calls) assert.match(c, /, unlock(\.short)?$/, `${file}: ${c}`);
    }
  });

  it("labels the button for every step", () => {
    assert.equal(
      chainButtonLabel("signing", "Approve hold", "passkey"),
      "Waiting for Face ID or fingerprint…",
    );
    // The device's own words: Face ID on an iPhone, fingerprint on Android.
    assert.equal(
      chainButtonLabel("signing", "Approve hold", "passkey", false, "fingerprint"),
      "Waiting for fingerprint…",
    );
    assert.equal(
      chainStages("signing", "passkey", undefined, false, "Face ID")[0]?.label,
      "Approve with Face ID",
    );
    assert.equal(chainButtonLabel("signing", "Charge", "merchant-key"), "Signing…");
    assert.equal(chainButtonLabel("submitted", "Charge", "merchant-key"), "Sending…");
    assert.equal(chainButtonLabel("confirming", "Charge", "merchant-key"), "Confirming…");
    assert.equal(chainButtonLabel("failed", "Charge", "merchant-key"), "Try again");
    assert.equal(chainButtonLabel("idle", "Charge", "merchant-key"), "Charge");
    assert.equal(chainButtonLabel("confirmed", "Charge", "merchant-key"), "Charge");
  });

  it("never claims Stellar or the chain on the mock backend", () => {
    const words = (signer: "passkey" | "mock", mock: boolean) =>
      STEPS.flatMap((step) => [
        ...chainStages(step, signer, undefined, mock).map((s) => s.label),
        chainButtonLabel(step, "Approve hold", signer, mock),
        chainStatus({ step, signer, mock }),
      ]).join(" ");
    for (const signer of ["passkey", "mock"] as const) {
      assert.doesNotMatch(words(signer, true), /Stellar|testnet|on chain|ledger|Submit/i);
    }
    // The signer "mock" implies the mock backend.
    assert.equal(chainStages("submitted", "mock")[1]?.label, "Save in this browser");
    assert.equal(chainButtonLabel("submitted", "Send", "mock"), "Saving…");
    // A demo passkey wallet on the mock backend still approves with its passkey.
    assert.equal(
      chainStages("signing", "passkey", undefined, true)[0]?.label,
      "Approve with Face ID or fingerprint",
    );
    // The real backend says it in everyday words too (beta UX phase 1): the chain and the
    // ledger live behind the "Proof" fold, never in the stage names.
    assert.match(words("passkey", false), /Sending/);
    assert.doesNotMatch(words("passkey", false), /Stellar|testnet|on chain|ledger|Submit/i);
  });

  it("is busy only while the action runs", () => {
    assert.deepEqual(
      STEPS.filter((s) => chainBusy(s)),
      ["signing", "submitted", "confirming"],
    );
  });

  it("always says whether money moved when it fails", () => {
    const s = chainStatus({
      step: "failed",
      signer: "merchant-key",
      error: "The network refused the capture: 16.00 is more than the 15.00 left.",
    });
    assert.match(s, /Nothing moved\.$/);
    assert.equal(
      chainStatus({ step: "failed", signer: "passkey", cancelled: true }),
      "Approval cancelled. Nothing was signed.",
    );
  });

  it("has a sentence for every step but idle", () => {
    for (const step of STEPS) {
      const s = chainStatus({ step, signer: "passkey" });
      if (step === "idle") assert.equal(s, "");
      else assert.ok(s.length > 0, step);
    }
    assert.equal(
      chainStatus({ step: "confirmed", signer: "passkey", outcome: "Held 20.00 USDC." }),
      "Held 20.00 USDC.",
    );
  });
});

describe("receipt", () => {
  it("states what moved and what did not on a capture with release", () => {
    const r = receiptText({
      kind: "capture",
      perspective: "merchant",
      amount: u("140"),
      released: u("60"),
    });
    assert.equal(r.title, "Charged $140.");
    assert.equal(r.detail, "$60 released to the guest. The hold is closed.");
  });

  it("keeps the rest held on a partial capture", () => {
    const r = receiptText({
      kind: "capture",
      perspective: "merchant",
      amount: u("5"),
      remaining: u("15"),
    });
    assert.equal(r.detail, "$15 is still held.");
  });

  it("speaks to the guest from the guest's side", () => {
    const r = receiptText({
      kind: "capture",
      perspective: "guest",
      amount: u("140"),
      released: u("60"),
      counterparty: "Hotel Galata",
    });
    assert.equal(r.title, "Hotel Galata charged $140.");
    assert.equal(r.detail, "$60 is free again in your wallet. Nothing is held now.");
    const a = receiptText({
      kind: "approve",
      perspective: "guest",
      amount: u("20"),
      counterparty: "Hotel Galata",
    });
    assert.equal(a.title, "Held $20 for Hotel Galata.");
    assert.match(a.detail, /still in your wallet/);
  });

  it("covers every kind with two non-empty sentences and no forbidden words", () => {
    const kinds = [
      "approve",
      "decline",
      "cancel",
      "capture",
      "release",
      "send",
      "remove",
      "expire",
    ] as const;
    for (const kind of kinds) {
      for (const perspective of ["merchant", "guest"] as const) {
        const r = receiptText({ kind, perspective, amount: u("1"), count: 2 });
        assert.ok(r.title.length > 0 && r.detail.length > 0, `${kind} ${perspective}`);
        assert.doesNotMatch(`${r.title} ${r.detail}`, FORBIDDEN);
      }
    }
    assert.equal(
      receiptText({ kind: "remove", perspective: "guest", count: 1 }).title,
      "Removed 1 closed hold.",
    );
  });
});

describe("hold bar", () => {
  it("sizes segments by share and sums to 100", () => {
    const s = holdBarSegments({ free: u("300"), held: u("200") });
    assert.deepEqual(
      s.map((x) => [x.kind, x.percent]),
      [
        ["free", 60],
        ["held", 40],
      ],
    );
    assert.deepEqual(
      s.map((x) => x.offset),
      [0, 60],
    );
  });

  it("keeps a tiny segment visible and still sums to 100", () => {
    const s = holdBarSegments({ free: u("10000"), held: u("1") });
    const held = s.find((x) => x.kind === "held");
    assert.equal(held?.percent, MIN_PERCENT);
    assert.equal(Math.round(s.reduce((a, x) => a + x.percent, 0)), 100);
  });

  it("orders the hotel example free, held, captured, released and drops zeros", () => {
    const s = holdBarSegments({ held: 0n, captured: u("140"), released: u("60") });
    assert.deepEqual(
      s.map((x) => x.kind),
      ["captured", "released"],
    );
    assert.deepEqual(holdBarSegments({}), []);
  });

  it("has a legend and an accessible summary", () => {
    const input = { free: u("300"), held: u("200") };
    assert.deepEqual(holdBarLegend(input), [
      { kind: "free", label: "Free", value: "$300" },
      { kind: "held", label: "Held", value: "$200" },
    ]);
    assert.equal(holdBarSummary(input), "$300 free, $200 held (test USDC)");
    assert.equal(holdBarSummary({}), "No test USDC");
  });
});

describe("confirm", () => {
  it("states the outcome of a capture before it runs", () => {
    const c = confirmText({ kind: "capture", amount: u("140"), releaseRest: u("60") });
    assert.equal(c.question, "Charge $140 and release $60 to the guest?");
    assert.equal(c.confirm, "Charge $140");
    assert.equal(c.back, "Back");
  });

  it("says what stays held on a partial capture", () => {
    const c = confirmText({ kind: "capture", amount: u("5"), keepHeld: u("15") });
    assert.equal(c.question, "Charge $5 to the guest? $15 stays held.");
  });

  it("never offers a bare Cancel or OK", () => {
    for (const kind of ["capture", "release", "cancel", "remove", "send"] as const) {
      const c = confirmText({ kind, amount: u("1"), count: 2 });
      assert.notEqual(c.back, "Cancel");
      assert.notEqual(c.confirm, "OK");
      assert.ok(c.question.endsWith("?"));
    }
    assert.equal(confirmText({ kind: "remove", count: 2 }).confirm, "Remove 2 holds");
  });
});

it("dates: one 24-hour format, the year only when it differs, the zone for deadlines", () => {
  const now = new Date("2026-12-18T12:00:00Z");
  const tz = { now, timeZone: "Europe/Istanbul" };
  assert.equal(formatDateTime("2026-12-21T07:00:00Z", tz), "21 Dec, 10:00");
  assert.equal(formatDateTime("2027-01-03T07:00:00Z", tz), "3 Jan 2027, 10:00");
  assert.equal(formatDeadline("2026-12-21T07:00:00Z", tz), "21 Dec, 10:00 GMT+3");
  assert.equal(
    formatDeadline("2026-12-21T07:00:00Z", { now, timeZone: "America/New_York" }),
    "21 Dec, 02:00 GMT-5",
  );
  // Always an offset, never an ambiguous abbreviation such as IST or CET.
  assert.equal(
    formatDeadline("2026-12-21T07:00:00Z", { now, timeZone: "Asia/Kolkata" }),
    "21 Dec, 12:30 GMT+5:30",
  );
  assert.equal(
    formatDeadline("2026-12-21T07:00:00Z", { now, timeZone: "Europe/Berlin" }),
    "21 Dec, 08:00 GMT+1",
  );
  assert.match(
    formatDeadline("2026-12-21T07:00:00Z", { now, timeZone: "Europe/London" }),
    /^21 Dec, 07:00 GMT(\+0)?$/,
  );
  assert.equal(formatTime("2026-12-18T19:24:00Z", { timeZone: "Europe/Istanbul" }), "22:24");
  assert.equal(formatDateTime("not a date"), "");
});

describe("formatEnds", () => {
  const timeZone = "Europe/Istanbul";
  const now = new Date("2026-12-20T13:18:00Z"); // 16:18 in Istanbul
  it("says today, tomorrow or the day, in the reader's zone", () => {
    assert.equal(
      formatEnds(new Date(now.getTime() + 3_600_000), { now, timeZone }),
      "Ends today at 17:18",
    );
    assert.equal(formatEnds("2026-12-21T06:00:00Z", { now, timeZone }), "Ends tomorrow at 09:00");
    assert.equal(formatEnds("2026-12-23T11:00:00Z", { now, timeZone }), "Ends Wed 23 Dec at 14:00");
    assert.equal(
      formatEnds("2027-01-02T11:00:00Z", { now, timeZone }),
      "Ends Sat 2 Jan 2027 at 14:00",
    );
  });
  it("says Ended once past, and nothing for a bad date", () => {
    assert.equal(formatEnds("2026-12-20T13:00:00Z", { now, timeZone }), "Ended at 16:00");
    assert.equal(
      formatEnds("2026-12-19T13:00:00Z", { now, timeZone }),
      "Ended Sat 19 Dec at 16:00",
    );
    assert.equal(
      formatEnds("2025-12-20T13:00:00Z", { now, timeZone }),
      "Ended Sat 20 Dec 2025 at 16:00",
    );
    assert.equal(formatEnds("not a date", { now, timeZone }), "");
  });
});
