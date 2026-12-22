/**
 * Every error a person can meet, sent through the Turkish translator the way the screens do it
 * (`t.message(errorText(e))`). The relay's refusals come from its own catalogue and the app's from
 * its source, so a new one without Turkish fails here.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { DENY_REASONS } from "../../../../../packages/relay/src/errors.ts";
import { codeProblem } from "../../components/beta/code-input.ts";
import {
  chainButtonLabel,
  chainStages,
  chainStatus,
  type ChainStep,
} from "../../components/ui/chain-progress-model.ts";
import { confirmText } from "../../components/ui/confirm-model.ts";
import { holdBarLegend, holdBarSummary } from "../../components/ui/hold-bar-model.ts";
import { receiptText } from "../../components/ui/receipt-model.ts";
import { errorText } from "../arrha/action.ts";
import { parseUsdc } from "../arrha/amount.ts";
import { RpcTimeout } from "../arrha/chain/payment.ts";
import { RelayRefusal } from "../arrha/chain/relay-client.ts";
import { MockHoldBackend } from "../arrha/mock-backend.ts";
import { unlockWords } from "../device/unlock-words.ts";
import { estimateLine } from "../fx/quote.ts";
import { LockBusy, SettlementBlocked, StorageCorrupt } from "../fystack/settlements.ts";
import { passkeyName } from "../passkey/passkey-name.ts";
import { OUTSIDE_MESSAGES } from "./messages.ts";
import { TR } from "./tr/index.ts";
import { makeT } from "./translate.ts";

const t = makeT("tr", TR);
const SRC = fileURLToPath(new URL("../../", import.meta.url));
/** English words no Turkish sentence of ours has. */
const ENGLISH =
  /\b(the|this|that|hold|holds|wallet|is|are|was|not|nothing|try|again|only|must|payer|merchant|guest|charged?|released?|network|with|and|for)\b/i;

function turkish(english: string): string {
  const said = t.message(english);
  assert.notEqual(said, english, `no Turkish: "${english}"`);
  assert.doesNotMatch(said, ENGLISH, `half Turkish: "${said}"`);
  // A brace the English shows too is meant to be read ("Expected {address} …").
  for (const hole of said.match(/\{\w+\}|##/g) ?? []) assert.ok(english.includes(hole), said);
  return said;
}

test("every relay and faucet refusal has a Turkish sentence and is listed", () => {
  for (const { message } of Object.values(DENY_REASONS)) {
    assert.ok(OUTSIDE_MESSAGES.includes(message), message);
    turkish(message);
  }
});

test("a relay refusal reads in Turkish as the screens show it, without its code", () => {
  const { message, code } = DENY_REASONS.NETWORK_BUSY;
  assert.equal(
    t.message(errorText(new RelayRefusal(message, "NETWORK_BUSY", code))),
    "Ağ yoğun. Tekrar deneyin.",
  );
});

test("every outside sentence, with and without the full stop a screen adds", () => {
  for (const m of OUTSIDE_MESSAGES) {
    turkish(m);
    if (!m.endsWith(".")) turkish(`${m}.`);
  }
});

/** Every msg("…") in the folders that throw or answer with errors. */
function thrown(dir: string): string[] {
  return readdirSync(join(SRC, dir), { withFileTypes: true, recursive: true })
    .filter((e) => e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") && e.isFile())
    .flatMap((e) => {
      const file = join(e.parentPath, e.name);
      const source = ts.createSourceFile(
        file,
        readFileSync(file, "utf8"),
        ts.ScriptTarget.Latest,
        true,
      );
      const out: string[] = [];
      const visit = (n: ts.Node) => {
        const arg = ts.isCallExpression(n) ? n.arguments[0] : undefined;
        if (
          ts.isCallExpression(n) &&
          n.expression.getText(source) === "msg" &&
          arg &&
          ts.isStringLiteralLike(arg)
        )
          out.push(arg.text);
        ts.forEachChild(n, visit);
      };
      visit(source);
      return out;
    });
}

test("every error in the app's own libraries and API, filled in with values", () => {
  const all = ["lib/arrha", "lib/passkey", "lib/beta", "lib/fystack", "app/api"].flatMap(thrown);
  assert.ok(all.length > 100, String(all.length));
  for (const m of all) {
    const filled = m.replace(/\{(\w+)\}/g, (_, name: string) =>
      name === "reason" ? "This hold has expired." : name === "error" ? "Hold not found" : "7",
    );
    turkish(filled);
  }
});

test("errors thrown through a state's name or a code are found too", async () => {
  const states = ["requested", "declined", "cancelled", "active", "captured", "released"];
  for (const s of [...states, "expired"]) turkish(`Hold is ${s}`);
  for (const s of ["requested", "approved", "declined", "cancelled"]) turkish(`Request is ${s}`);
  for (const s of ["captured", "released"])
    turkish(`The network refused the capture: the hold is ${s}`);
  for (const e of [
    new RpcTimeout(15_000),
    new LockBusy(),
    new StorageCorrupt("x"),
    new SettlementBlocked("ab12"),
    new SettlementBlocked("ab12", "unknown"),
    {},
  ])
    turkish(errorText(e));
  await assert.rejects(new MockHoldBackend(null).cancelRequest("none"), (e) =>
    Boolean(turkish(errorText(e))),
  );
  assert.throws(
    () => parseUsdc("1,200"),
    (e) => Boolean(turkish(errorText(e))),
  );
  assert.throws(
    () => parseUsdc("1.12345678"),
    (e) => Boolean(turkish(errorText(e))),
  );
  assert.equal(
    t.message("Not captured: This hold has expired."),
    "Tahsil edilemedi: Bu ön provizyonun süresi doldu.",
  );
});

test("receipts, questions, stages and the hold bar speak Turkish", () => {
  const amount = parseUsdc("140");
  const rest = parseUsdc("60");
  const said: string[] = [];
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
  for (const kind of kinds)
    for (const perspective of ["merchant", "guest"] as const)
      for (const counterparty of [undefined, "the guest", "Hotel Galata"])
        for (const extra of [{}, { released: rest }, { remaining: rest }]) {
          const r = receiptText({ kind, perspective, amount, counterparty, ...extra }, t);
          said.push(r.title, r.detail);
        }
  for (const kind of ["capture", "release", "cancel", "remove", "send"] as const)
    for (const counterparty of [undefined, "Hotel Galata"])
      for (const extra of [{}, { releaseRest: rest }, { keepHeld: rest }, { count: 2 }])
        said.push(
          ...Object.values<string>({ ...confirmText({ kind, amount, counterparty, ...extra }, t) }),
        );
  const steps: ChainStep[] = ["signing", "submitted", "confirming", "confirmed", "failed"];
  for (const step of steps)
    for (const signer of ["passkey", "merchant-key", "mock"] as const) {
      said.push(
        ...chainStages(step, signer, undefined, undefined, undefined, t).map((s) => s.label),
      );
      said.push(chainButtonLabel(step, "", signer, undefined, undefined, t));
      said.push(chainStatus({ step, signer }, t));
    }
  said.push(chainStatus({ step: "failed", signer: "passkey", error: "Hold not found." }, t));
  said.push(holdBarSummary({ free: rest, held: amount, captured: 0n, released: 0n }, undefined, t));
  said.push(holdBarSummary({}, undefined, t));
  said.push(
    ...holdBarLegend({ free: 0n, held: 0n, captured: 0n, released: 0n }, undefined, t).map(
      (e) => e.label,
    ),
  );
  for (const s of said) assert.doesNotMatch(s, ENGLISH, s);
  assert.equal(
    receiptText(
      {
        kind: "capture",
        perspective: "guest",
        amount,
        released: rest,
        counterparty: "Hotel Galata",
      },
      t,
    ).title,
    "Hotel Galata 140\u00a0$ tahsil etti.",
  );
});

test("the beta door, the unlock words, the passkey's name and the estimate", () => {
  assert.match(codeProblem("ARRHA-1", t) ?? "", /^Kodlar ARRHA-XXXXXX biçimindedir/);
  assert.equal(codeProblem("", t), "Beta kodunuzu girin.");
  assert.equal(unlockWords("ios", t).short, "Face ID");
  assert.equal(unlockWords("android", t).long, "parmak izi veya ekran kilidi");
  assert.equal(passkeyName(new Date(2026, 11, 22, 2, 14), t), "Arrha test cüzdanı, 22 Ara 02:14");
  const quote = {
    currency: "EUR",
    price: "1",
    decimals: 0,
    timestampS: 0,
    source: "demo",
  } as const;
  assert.deepEqual(estimateLine(parseUsdc("1200.5"), quote, t), {
    value: "≈ 1.200,50\u00a0€",
    label: "demo kuru, güncel değil",
  });
});

test("a bare amount before USDC inside an error is written the Turkish way", () => {
  assert.equal(
    t.message("Available balance (1,250.50 USDC) is lower than the hold amount"),
    "Kullanılabilir bakiye (1.250,50 USDC) ön provizyon tutarından düşük",
  );
});

test("the guest's buttons speak the reader's language while the action runs", () => {
  for (const file of ["approval-sheet.tsx", "send-panel.tsx"]) {
    const source = readFileSync(join(SRC, "app/(app)/wallet", file), "utf8");
    assert.match(source, /chainButtonLabel\([^\n]*, t\)\}/, file);
  }
  assert.equal(
    chainButtonLabel("signing", "", "passkey", false, unlockWords("android").short, t),
    "Bekleniyor: parmak izi…",
  );
});
